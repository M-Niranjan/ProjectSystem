# PMS Security Validation Report

**Date:** 2026-12-18  
**Branch:** `main` (synced with `security/master-hardening`, base `129563e` + latest security/architecture fixes)  
**Confirmed Firebase Project:** `project-m-s-6db6b`  
**Production URL:** `https://project-system-zjwq.vercel.app/`  
**Completion Classification:** `READY FOR PRODUCTION APPROVAL` (pending `--apply` migrations, index/rule deployment, Vercel deploy, and Android Gradle verification).

---

## 1. Security Findings & Corrected Implementations

| Severity | File / Scope | Root Cause | Corrected Implementation |
| :--- | :--- | :--- | :--- |
| **Critical** | `backend-node/src/middleware/orgContext.ts` | Auto-created `org_default` `ROLE_ADMIN` membership or constructed synthetic admin memberships when `memberships.length === 0`. | Removed automatic admin membership creation and synthetic fallback; missing auth returns `401`, invalid/revoked membership returns `403`, and Firestore outage returns `503`. |
| **Critical** | `backend-node/src/config/firebaseAdmin.ts` | Contained outdated `'projectsystem-3ab95'` fallback, lacked `FIREBASE_PROJECT_ID` vs service-account mismatch check, and called `verifyIdToken(idToken)` without revocation checking. | Removed `'projectsystem-3ab95'` fallback; added fail-closed `FIREBASE_PROJECT_ID !== serviceAccountProjectId` validation; enabled `verifyIdToken(idToken, true)` revocation check. |
| **High** | `backend-node/src/config/cors.ts` | Allowed arbitrary `https://[a-z0-9-]+.vercel.app` origins. | Replaced wildcard regex with explicit `https://project-system-zjwq.vercel.app` (and configured `VERCEL_URL` / `ALLOWED_ORIGINS`). |
| **High** | `backend-node/src/middleware/auth.ts` | Treated missing `active` field in Firestore `users/{uid}` as active in production. | Enforced `profile && profile.active !== true` rejection when `NODE_ENV === 'production'`, while preserving `active === false` and blocked status checks in all modes. |
| **High** | `backend-node/src/controllers/notificationController.ts` | Allowed `ROLE_ADMIN` to bypass recipient ownership checks on `markAsRead`, `markAsUnread`, and `deleteNotification`. | Removed all `ROLE_ADMIN` ownership bypasses; enforced `recipientId`/`recipientUid` and `organizationId` ownership checks across SQLite and Firestore. |
| **High** | `firestore.rules` | Previously lacked strict `users` `create/delete: if false`, `invitations` `role` field removal, `validDirectCallParticipants`, `calleeCandidates` receiver-only restriction, and `tasks` `projectId` org check. | Applied fail-closed `isActiveUser()`, `isActiveOrgMemberUid()`, `canManageInvitationRole`/`Update`, `validEmployeeTaskTransition`, `validDirectCallParticipants`, receiver-only `calleeCandidates`, and `allow create, delete: if false` on `users` and `calls` delete. |
| **Medium** | `backend-node/src/scripts/migrateFirestoreSecurityBaseline.ts` | Could recreate memberships for deleted/deactivated users if `organizationMembers` doc was missing. | Quarantines inactive/deleted/revoked accounts instead of recreating memberships. |
| **Medium** | `backend-node/src/scripts/migrateFirestoreNotifications.ts` | Guessed Firebase UIDs via `trimmed.length >= 16 && !/^\d+$/.test(trimmed)`. | Replaced guessing with verified `firebaseAdminAuth.listUsers()` + `users` collection UID/email registry. |

---

## 2. Verification Results

- **Firebase Auth + Firestore Emulator (`npx --yes firebase-tools emulators:exec --only auth,firestore --project demo-pms "npm --prefix backend-node run test:rules"`)**: `PASSED` (`SUMMARY: PASSED=16 FAILED=0`, exit code `0`)
- **Backend TypeScript Build (`cd backend-node; npm run build`)**: `PASSED` (exit code `0`)
- **Frontend Production Build (`cd frontend; npm run build`)**: `PASSED` (exit code `0`)
- **Backend Regression Suites (`backend-node/`)**:
  - `test-communication-runtime.mjs`: `PASSED` (exit code `0`)
  - `test-data-integrity.mjs`: `PASSED` (exit code `0`)
  - `test-delete-member-e2e.mjs`: `PASSED` (exit code `0`)
  - `test-multi-org-security.mjs`: `PASSED` (exit code `0`)
  - `test-notification-sync.mjs`: `PASSED` (exit code `0`)
  - `test-presence-auth.mjs`: `PASSED` (exit code `0`)
  - `test-unread-sync-e2e.mjs`: `PASSED` (exit code `0`)
- **Android Unit Tests (`cd frontend/android; .\gradlew.bat testDebugUnitTest`)**: `BLOCKED` (exit code `1` — `SocketTimeoutException: Connect timed out` downloading `https://services.gradle.org/distributions/gradle-8.13-bin.zip`)
- **Credential Remediation Status**: `2` plaintext passwords identified in Firestore `users` via `--dry-run` (`migrateFirestoreSecurityBaseline.js` & `scrubFirestorePasswords.js`). Pending `--apply` execution after approval. Git history contains historical commits with `frontend/.env`, `backend-node/database.sqlite`, and `apk/ProjectSystem-debug.apk` (all now untracked via `git rm --cached`); credential rotation recommended if repo was ever public.
