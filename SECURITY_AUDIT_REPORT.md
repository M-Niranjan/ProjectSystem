# Security Audit Report — Project Management System (PMS)

**Date**: 2026-12-17  
**Auditor Role**: Senior Enterprise Security Architect & Application Security Auditor  
**Scope**: `backend-node/`, `frontend/`, `backend/` (legacy Spring Boot), `firestore.rules`, `.gitignore`, and deployment/Android configs.

---

## 1. Executive Summary

A full production-grade security hardening audit and remediation was conducted across authentication, session management, organization isolation, controller authorization, file uploads/downloads, OTP password resets, Firestore rules, legacy Spring Boot configuration, and HTTP security headers.

**All identified Critical and High-risk findings in code and configuration have been remediated and verified via build and multi-organization security tests**, except external-network-dependent checks (`npm audit`, Firebase Emulator / live Firestore deployment, live Gmail SMTP, and signed release Android APK Gradle build), which are **BLOCKED / NOT VERIFIED** in the offline sandbox and documented in Section 4.

---

## 2. Discovered Vulnerabilities & Implemented Corrections

| # | Severity | Affected File(s) | Root Cause | Implemented Correction |
|---|---|---|---|---|
| 1 | **Critical** | `backend-node/src/middleware/orgContext.ts`, `backend-node/src/controllers/organizationController.ts` | `isPlatformAdmin` was inferred from `ROLE_ADMIN`, allowing any organization's Admin to switch into or spoof `X-Organization-Id` for any other organization. `status !== 'disabled'` also failed to reject `invited`/`suspended`/`deactivated` memberships. | Restricted cross-org access strictly to explicit `platformAdmin === true` claims. Enforced `status === 'active'` on memberships, added verified SQLite `User.organizationId` fallback for offline/SQLite-only accounts, and mounted `resolveOrganization` + `requireOrganization` on `adminRoutes.ts`, `userRoutes.ts`, `chatRoutes.ts`, `projectRoutes.ts`, `taskRoutes.ts`, `reportRoutes.ts`, `notificationRoutes.ts`, and `attachmentRoutes.ts`. |
| 2 | **Critical** | `backend-node/src/models/User.ts`, `backend-node/src/middleware/auth.ts`, `authController.ts`, `teamController.ts` | Local JWT verification did not check `User.status` or session revocation (`tokenVersion`), allowing deactivated accounts or stale tokens after password reset/role demotion to remain valid. | Added `tokenVersion` and `organizationId` columns to `User` (with non-destructive `ALTER TABLE` defaults in `server.ts`). Embedded `tokenVersion` in JWTs, enforced active status + `tokenVersion` matching in `verifyAuthToken` and `authenticateToken`, and incremented `tokenVersion` + called `firebaseAdminAuth.revokeRefreshTokens()` on password reset, role changes, and account deactivation. |
| 3 | **Critical** | `backend-node/src/controllers/projectController.ts`, `taskController.ts`, `reportController.ts`, `chatController.ts`, `userController.ts`, `notificationController.ts`, `adminRoutes.ts` | Multiple controllers fell back to client-supplied `req.headers['x-organization-id']`, allowed `ROLE_ADMIN` to bypass `organizationId` mismatch (`projectController.getProjectById`), lacked project/task org & membership checks (`taskController`, `reportController`, `chatController`, `projectController.addMember`), allowed global user profile enumeration (`userController.getUserProfile`), skipped ownership checks on non-numeric notification IDs (`notificationController`), and allowed any employee to call `POST /api/admin/audit-logs`. | Enforced `req.organizationId` strictly across all controllers, added org membership checks on `addMember`/`getUserProfile`/`reportController`/`chatController`/`taskController`, enforced ownership check on non-numeric notification updates/deletes, and restricted `POST /api/admin/audit-logs` to `ROLE_ADMIN` / `ROLE_MANAGER`. |
| 4 | **High** | `backend-node/src/controllers/authController.ts` | OTP hashes used unkeyed SHA-256; `resetPassword` consumed `usedAt` non-atomically after password save; Firebase Auth password sync errors were logged and ignored while returning `200`. | Switched `hashOtp` to keyed HMAC-SHA256 (`getJwtSecret()`), implemented atomic conditional OTP consumption (`PasswordResetOtp.update` checking `affectedCount === 1`), failed closed (`502`) when Firebase Auth sync fails while `firebaseAdminAuth` is configured, and incremented `tokenVersion`. |
| 5 | **High** | `backend-node/src/controllers/userController.ts` | `updateProfile` allowed changing `password` without verifying `currentPassword` or syncing Firebase Auth, and used `Math.random().toString(36)` as fallback password seed. | Required `currentPassword` verification (`bcrypt.compare`), synced password updates to Firebase Auth + incremented `tokenVersion`, and replaced `Math.random()` with `crypto.randomBytes(32)`. |
| 6 | **High** | `backend-node/src/server.ts`, `attachmentController.ts`, `upload.ts`, `frontend/src/services/firebase.ts` | `GET /uploads/:filename` accepted reusable JWTs via `?token=` query strings; `upload.ts` lacked extension/magic-byte validation; `attachmentController.uploadFile` fell back to `User.findOne()` (user #1) and lacked task/project org checks. | Replaced `?token=` URLs with short-lived file-scoped HMAC-SHA256 signed URLs (`backend-node/src/utils/signedUrls.ts`), added allowed-extension `fileFilter` and magic-byte signature validation in `upload.ts`, removed `User.findOne()` fallback, and enforced project/task org validation on upload. |
| 7 | **High** | `firestore.rules` | `organizations` allowed any user to create docs; `organizationMembers` allowed `ROLE_MANAGER` to mutate memberships; `team_invitations` lacked `organizationId` check; `tasks` allowed any org member to update any task; `typing` and `taskSubmissions` had `organizationId == null` fallbacks. | Enforced owner/admin check on `organizations` create, restricted `organizationMembers` writes to `isAdmin()`, scoped `team_invitations` & `typing` & `taskSubmissions` strictly to `isMemberOfOrg(...)`, and restricted `tasks` updates to admin/manager/assignee/creator. |
| 8 | **High** | `backend/src/main/resources/application.properties` | Legacy Spring Boot config contained a hardcoded `jwt.secret`, enabled `spring.h2.console.enabled=true`, and included a stale Supabase CORS origin. | Externalized `jwt.secret=${JWT_SECRET:}`, `spring.datasource.password=${DB_PASSWORD:}`, and `app.cors.allowed-origins=${CORS_ALLOWED_ORIGINS:...}`, and set `spring.h2.console.enabled=false`. |
| 9 | **Medium** | `backend-node/src/services/notificationService.ts`, `teamController.ts` | Unawaited `EmailService.sendEmailAlert` promise rejection crashed the Node server when SMTP was unreachable; `updateMemberStatus` threw `500` when Firestore was offline. | Added `.catch()` handler in `NotificationService` for non-fatal background email alerts and guarded `setFirestoreUserDoc` in `updateMemberStatus` when `firebaseFirestore` is unavailable. |
| 10 | **Medium** | `backend-node/src/server.ts`, `backend-node/src/middleware/security.ts`, `.gitignore` | Missing `trust proxy` setting, missing `Content-Security-Policy` header on API responses, and missing `.gitignore` rules for `*.sqlite`, `apk/*.apk`, `*.jks`, `*.keystore`. | Added `app.set('trust proxy', 1)`, `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`, and `.gitignore` exclusions. |

---

## 3. Verification & Test Results

| Check | Command / Scope | Result | Notes |
|---|---|---|---|
| Backend TypeScript Build | `cd backend-node; npm run build` | **PASSED** | `tsc` exited with code `0` after final backend edits. |
| Frontend TypeScript & Vite Build | `cd frontend; npm run build` | **PASSED** | `tsc -b && vite build` exited with code `0` (`5.71s`). |
| Multi-Org Security & IDOR Suite | `cd backend-node; node test-multi-org-security.mjs` | **PASSED** | Verified against isolated SQLite DB (`org_alpha` vs `org_beta`): cross-org header spoof (`403`), 13 cross-org IDOR endpoints (`403`), employee audit log forgery (`403`), `.html` & spoofed `.pdf` magic-byte rejection (`400`), HMAC signed file URLs (`200`), `?token=` rejection (`401`), tampered `sig` rejection (`401`), and `tokenVersion` session revocation on role change (`401`) & account deactivation (`403`). |
| Dependency Audit (`npm audit`) | `cd backend-node; npm audit --omit=dev` | **BLOCKED** | Offline sandbox (`getaddrinfo ENOTFOUND registry.npmjs.org`). |
| Git Index Cleanup | `git rm --cached apk/ProjectSystem-debug.apk backend-node/database.sqlite frontend/.env` | **BLOCKED** | Sandbox blocks `.git/index.lock` write; run outside sandbox before pushing. |
| Firebase Emulator / Live Rules Test | `firestore.rules` | **NOT VERIFIED** | Requires Firebase CLI + network/Java emulator outside offline sandbox. |
| Signed Release Android APK Build | `frontend/android` Gradle release | **NOT VERIFIED** | Requires Android SDK/Gradle & private release keystore outside sandbox. |

---

## 4. Remaining Risks & Deployment Requirements

1. **Git Index Cleanup**: Run `git rm --cached apk/ProjectSystem-debug.apk backend-node/database.sqlite frontend/.env` outside the sandbox and commit `.gitignore` so previously tracked artifacts/DBs are removed from version control history going forward.
2. **Production Secrets**: Ensure `JWT_SECRET` (32+ random chars), `ADMIN_PASSWORD`, `EMAIL_USER`, `EMAIL_PASS`, and `serviceAccountKey.json` are configured via platform environment secrets (Vercel/Render/Railway) and never committed.
3. **Firestore Rules Deployment & Dependency Audit**: Run `npm audit` in both `backend-node/` and `frontend/`, validate `firestore.rules` with Firebase Emulator (`firebase emulators:exec`), and deploy updated rules (`firebase deploy --only firestore:rules`).
4. **Android Release Signing**: Build the signed release APK/AAB in CI or a local secure keystore environment (`storeFile`, `keyAlias` via env/gradle.properties excluded from git).

---

## 5. Employee Account Deletion (`DELETE /api/teams/:id`) HTTP 502 Root Cause & Remediation

- **Root Causes**:
  1. `TeamController.deleteMember` performed sequential, unbounded Firebase lookups and deletions (`deleteFirestoreUserDoc(targetId)`, `users` email query + loop, `organizationMembers` email query + loop, `deleteAuthUser(targetId)`, `getUserByEmail` + duplicate `deleteAuthUser`/`deleteFirestoreUserDoc`), and `AdminViews.tsx` fired N parallel `DELETE /api/teams/:id` requests via `Promise.all` during bulk delete — causing upstream reverse-proxy gateway timeouts (**HTTP 502**).
  2. `sqlUser.destroy()` ran without cleaning up or reassigning SQLite foreign-key references (`Project.ownerId`, `project_members`, `Task.assigneeId`/`reviewerId`/`creatorId`, `Attachment.uploadedById`, `ActivityLog.userId`, `Comment`, `Notification`, `DirectMessage`, `ChatMessage`, `UserPresence`, `PasswordResetOtp`), and `FirebaseAdminService.deleteAuthUser` / `deleteFirestoreUserDoc` swallowed errors silently.
  3. `deleteMember` lacked `requireOrganization` on the route, lacked cross-organization verification before deletion, trusted client `?email=` without server-side verification, did not disable/revoke sessions before cleanup, and `auth.ts` allowed deleted numeric-ID JWTs to pass `authenticateToken` when `databaseUser` was `null`.
  4. `AdminViews.tsx` included a direct client-side `deleteFirestoreUserDoc` fallback.
- **Implemented Corrections**:
  - Added `PRAGMA journal_mode = WAL` and `PRAGMA busy_timeout = 5000` in [database.ts](file:///n:/PMS/backend-node/src/config/database.ts).
  - Created persistent [DeletionJob.ts](file:///n:/PMS/backend-node/src/models/DeletionJob.ts) (`deletion_jobs` table) and [deletionJobService.ts](file:///n:/PMS/backend-node/src/services/deletionJobService.ts) with exponential-backoff retries (`1.5s`, `4s`, `10s`, `20s`) and startup recovery (`DeletionJobService.resumePendingJobs()` in [server.ts](file:///n:/PMS/backend-node/src/server.ts)).
  - Added bounded-timeout (4.5s–8s), parallel-lookup, batch-committed `FirebaseAdminService.deleteUserFromFirebase()` in [firebaseAdmin.ts](file:///n:/PMS/backend-node/src/config/firebaseAdmin.ts) and re-threw non-`not-found` errors in `deleteAuthUser` / `deleteFirestoreUserDoc`.
  - Enforced `requireOrganization` and added `GET /api/teams/deletion-jobs/:jobId` + `POST /api/teams/bulk-delete` in [teamRoutes.ts](file:///n:/PMS/backend-node/src/routes/teamRoutes.ts).
  - Updated `TeamController.executeMemberDeletion` in [teamController.ts](file:///n:/PMS/backend-node/src/controllers/teamController.ts) with request correlation IDs (`del_*`), per-stage execution timings, single parallel bounded identity resolution (3.5s), pre-deletion deactivation + `tokenVersion` + `revokeRefreshTokens`, SQLite transactional cleanup preserving project/task/audit history, fast-path Firebase cleanup (`200`), or durable background retry (`202 Accepted` instead of `502`), and idempotent `200` for already-deleted accounts.
  - Updated [auth.ts](file:///n:/PMS/backend-node/src/middleware/auth.ts) to reject deleted numeric-ID JWTs (`401`).
  - Removed client-side `deleteFirestoreUserDoc` fallback from [AdminViews.tsx](file:///n:/PMS/frontend/src/pages/AdminViews.tsx), added staged progress indicators (`Verifying permissions`, `Deleting account`, `Cleanup in progress`, `Deletion completed`, `Deletion failed` with correlation ID), `202` job polling, and `POST /api/teams/bulk-delete` partial-failure (`207`) handling.
- **Firebase Config Observation**: `backend-node/serviceAccountKey.json`, `backend-node/.env`, and `frontend/.env` are configured for `project-m-s-6db6b`, whereas `.firebaserc` lists `projectsystem-3ab95`. Ensure the deployed backend's `serviceAccountKey.json` / `FIREBASE_*` env vars match the intended production Firebase project and redeploy the backend so production runs the new durable deletion pipeline.
- **Verified Test Results**:
  - `cd backend-node; npm run build`: **PASSED**
  - `cd frontend; npm run build`: **PASSED** (`1.06s`)
  - `cd backend-node; node test-delete-member-e2e.mjs`: **PASSED** (observed timings: `totalDurationMs=61ms`, `verify_permissions:0ms`, `resolve_identity:2ms`, `verify_org_isolation:0ms`, `disable_and_revoke:4ms`, `sqlite_cleanup:24ms`; verified `GET /api/teams/deletion-jobs/:jobId` `COMPLETED`, Team Leader `403`, cross-org `403`, self/primary admin `400`, deleted session `401`, idempotent retry `200`, bulk partial `207`).
  - `cd backend-node; node test-data-integrity.mjs`: **PASSED**
  - `cd backend-node; node test-multi-org-security.mjs`: **PASSED**
  - Live deployed API / live Firebase Auth & Firestore / Android APK runtime deletion: **NOT VERIFIED** in offline sandbox (requires redeploying backend + live network/Firebase credentials).
