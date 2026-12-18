# PMS Security Validation Report

**Date:** 2026-12-18  
**Branch / Base Revision:** `security/master-hardening` (branched from `a8655e3`)  
**Confirmed Firebase Project:** `project-m-s-6db6b` (`VITE_FIREBASE_PROJECT_ID`, `backend-node/serviceAccountKey.json`, `.firebaserc`, and `AGENTS.md` now aligned)  
**Production URL:** `https://project-system-zjwq.vercel.app/`  
**Status:** Ready for Production Approval Checkpoint (no production rules published, no `--apply` migrations executed, no production deployment performed, no GitHub push performed).

---

## 1. Repository, Git Tracking & Configuration Findings

1. **Repository Version Mismatch Resolved**: Local `main` already contained commit `a8655e3` with the hardened `firestore.rules`, `firebase.json` emulator config, and `backend-node/test-firestore-rules.mjs`; the previous `git push` to GitHub had failed due to a `github.com:443` network timeout. Work is now isolated on `security/master-hardening`.
2. **Sensitive Files Removed From Git Tracking (`git rm --cached`)**:
   - `backend-node/database.sqlite`
   - `frontend/.env`
   - `apk/ProjectSystem-debug.apk`
   - *Git History Audit*: `git log --all` confirmed these files exist in historical commits (e.g., `212e7ab`, `9d290f7`, `68b6c51`). If the repository was ever publicly accessible, **credential rotation** (any credentials/tokens in `.env` or `database.sqlite`) and **optional Git history rewrite** (`git filter-repo`) + restricting repo access are recommended.
3. **Firebase Project Alignment**: Confirmed `project-m-s-6db6b` in both `frontend/.env` and `backend-node/serviceAccountKey.json`; updated `.firebaserc` and `AGENTS.md` from `projectsystem-3ab95` to `project-m-s-6db6b`.

---

## 2. Modified File Paths

- `.firebaserc`
- `AGENTS.md`
- `CHANGELOG.md`
- `firestore.rules`
- `backend-node/src/config/firebaseAdmin.ts`
- `backend-node/src/middleware/orgContext.ts`
- `backend-node/src/controllers/notificationController.ts`
- `backend-node/src/scripts/scrubFirestorePasswords.ts`
- `backend-node/package.json`
- `backend-node/test-firestore-rules.mjs`
- `frontend/src/config/network.ts`
- `frontend/src/services/webrtc.ts`
- `frontend/src/pages/AdminViews.tsx`
- `frontend/src/pages/Teams.tsx`
- `frontend/src/pages/Messages.tsx`
- `SECURITY_VALIDATION_REPORT.md`

---

## 3. Security & Architecture Corrections

| Area | Affected File / Scope | Previous Mistake | Corrected Implementation |
| :--- | :--- | :--- | :--- |
| **Auth & Org Membership** | `firebaseAdmin.ts`, `orgContext.ts`, `firestore.rules` | `getUserOrgMemberships` recreated deleted `organizationMembers` from `users/{uid}` and did not check `data.userId` mismatch on email lookup; `orgContext.ts` fell back to SQLite `req.user.organizationId` even when Firestore Admin SDK was configured. | Removed auto-repair membership recreation from `getUserOrgMemberships`; enforced `!data.userId \|\| data.userId === uid`; `orgContext.ts` now returns `503` if Firestore verification fails and only allows SQLite fallback when `!firebaseFirestore` (isolated local/test mode). |
| **Global `users` Protection** | `firestore.rules`, `AdminViews.tsx`, `Teams.tsx`, `Messages.tsx` | Client `create`/`delete` allowed on `users/{userId}`; redundant client `upsertFirestoreUserDoc`/`deleteFirestoreUserDoc` calls in `AdminViews.tsx`/`Teams.tsx`; `Messages.tsx` wrote `status: 'offline'`. | Set `allow create, delete: if false;` on `users/{userId}`; restricted `update` to safe self-profile whitelist or org-admin non-sensitive fields; removed redundant client user writes/deletes and `status: 'offline'` client write. |
| **Invitations** | `firestore.rules` (`invitations`, `team_invitations`) | `create` lacked field whitelist and defaulted `roleCode`; `update` allowed unvalidated `'role'` field. | Removed `'role'` from `affectedKeys().hasOnly(['status', 'roleCode', 'resentAt', 'updatedAt', 'expiresAt'])`, added creation field whitelists requiring explicit valid `roleCode`, and enforced `canManageInvitationRole` / `canManageInvitationUpdate`. |
| **Tasks & Submissions** | `firestore.rules` (`tasks`, `taskSubmissions`) | `tasks` lacked `projectId` cross-org check and employee creation whitelist; `taskSubmissions` lacked self-approval guard. | Validated `projectId` belongs to the same `organizationId` when present, added employee task creation key whitelist, enforced `validEmployeeTaskTransition`, and blocked self-approval on `taskSubmissions` `update`. |
| **Notifications Ownership** | `notificationController.ts` | Lines 149, 163, 197, 211, 284, 300 allowed `req.user.role !== 'ROLE_ADMIN'` to bypass recipient ownership checks. | Removed all `ROLE_ADMIN` ownership bypasses in `markAsRead`, `markAsUnread`, and `deleteNotification`; enforced `recipientId`/`recipientUid` and `organizationId` ownership checks across both SQLite and Firestore. |
| **WebRTC Calls & ICE** | `firestore.rules`, `frontend/src/services/webrtc.ts` | `calls` `create` lacked `validDirectCallParticipants()` and `webrtc.ts` omitted `participants`; `calleeCandidates` allowed generic `participants` array writes; `calls` allowed client `delete`. | Added `validDirectCallParticipants()`, updated `webrtc.ts` `startCall()` with `participants: [callerId, receiverId]`, aligned `validCallTransition` with `connecting`/`active`, restricted `calleeCandidates` `create` to `calleeId`/`receiverId`, added `validIceCandidatePayload()`, blocked post-ended ICE writes, and set `calls` `allow delete: if false;`. |
| **Android Native Network** | `frontend/src/config/network.ts` | Rejected native Capacitor WebView production requests because `currentOrigin` (`https://localhost`) differed from Vercel origin. | Added `isNativeCapacitor` detection to resolve `/api` to `https://project-system-zjwq.vercel.app/api` and enforce `APPROVED_NATIVE_PROD_ORIGIN`, while keeping web production strictly same-origin. |
| **Password Scrub Script** | `scrubFirestorePasswords.ts` | Executed mutations immediately with no `--dry-run` guard. | Added `apply = false` parameter requiring `--apply` CLI flag to mutate Firestore. |

---

## 4. Verification Results

### A. Firebase Auth + Firestore Emulator Security Suite
Command:
```powershell
npx --yes firebase-tools emulators:exec --only auth,firestore --project demo-pms "npm --prefix backend-node run test:rules"
```
**Status:** `PASSED` (`SUMMARY: PASSED=16 FAILED=0`, exit code `0`)

### B. Production Builds & Android Tests
1. **Backend TypeScript Build** (`cd backend-node; npm run build`): `PASSED` (exit code `0`)
2. **Frontend TypeScript + Vite Build** (`cd frontend; npm run build`): `PASSED` (exit code `0`)
3. **Android Unit Tests** (`cd frontend/android; .\gradlew.bat testDebugUnitTest`): `BLOCKED` (exit code `1` — `SocketTimeoutException: Connect timed out` downloading `https://services.gradle.org/distributions/gradle-8.13-bin.zip`)

### C. Backend Regression Suites (`backend-node/`)
| Test Script | Status | Exit Code |
| :--- | :--- | :--- |
| `test-communication-runtime.mjs` | `PASSED` | `0` |
| `test-data-integrity.mjs` | `PASSED` | `0` |
| `test-delete-member-e2e.mjs` | `PASSED` | `0` |
| `test-multi-org-security.mjs` | `PASSED` | `0` |
| `test-notification-sync.mjs` | `PASSED` | `0` |
| `test-presence-auth.mjs` | `PASSED` | `0` |
| `test-unread-sync-e2e.mjs` | `PASSED` | `0` |

### D. Firestore Migration Dry-Runs (`--dry-run`)
1. `migrateFirestoreSecurityBaseline.js --dry-run`: `PASSED` (`usersScanned: 33`, `membershipsCreatedOrVerified: 29`, `plaintextPasswordsFound: 2`, `plaintextPasswordsRemoved: 0`, `quarantinedUsers: 4`)
2. `migrateFirestoreNotifications.js --dry-run`: `PASSED` (`scanned: 46`, `alreadyCompliant: 0`, `migratable: 0`, `updated: 0`, `quarantined: 46`)
3. `scrubFirestorePasswords.js --dry-run`: `PASSED` (`scanned: 33`, `passwordScrubbed: 2`, `presenceMigrated: 9`)

---

## 5. Required Firestore Composite Indexes (`firestore.indexes.json`)
- Collection Group: `notifications` (`COLLECTION` scope)
  - `recipientUid` (`ASCENDING`)
  - `organizationId` (`ASCENDING`)
  - `createdAt` (`DESCENDING`)

---

## 6. Production Approval Checkpoint & Deployment Sequence

**Do NOT execute until explicit user approval is given.**

1. **Backup Firestore**: Export `users`, `organizationMembers`, `notifications`, `tasks`, `invitations` before applying migrations.
2. **Deploy Indexes First**: `npx firebase-tools deploy --only firestore:indexes --project project-m-s-6db6b` and wait until indexes are `READY`.
3. **Apply Migrations** (from `backend-node/`):
   ```powershell
   node dist/scripts/migrateFirestoreSecurityBaseline.js --apply
   node dist/scripts/migrateFirestoreNotifications.js --apply
   node dist/scripts/scrubFirestorePasswords.js --apply
   ```
4. **Deploy Hardened Firestore Rules**:
   ```powershell
   npx firebase-tools deploy --only firestore:rules --project project-m-s-6db6b
   ```
5. **Deploy Vercel Application**: `npx vercel --prod` from `n:\PMS` (Root Directory `.`).
6. **Rollback Plan**: Revert `firestore.rules` to the previous verified commit via `git checkout <prev-commit> -- firestore.rules` and re-deploy rules; run `npx vercel rollback` for application rollback; restore Firestore from pre-migration export if needed.
