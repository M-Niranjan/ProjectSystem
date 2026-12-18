# PMS Security Validation Report

**Date:** 2026-12-18  
**Target Firebase Project:** `project-m-s-6db6b`  
**Production URL:** `https://project-system-zjwq.vercel.app/`  
**Status:** Ready for Production Approval Checkpoint (no production rules published, no `--apply` migrations executed, no production deployment performed).

---

## 1. Modified File Paths

- `firestore.rules`
- `frontend/src/services/webrtc.ts`
- `frontend/src/pages/AdminViews.tsx`
- `frontend/src/pages/Teams.tsx`
- `frontend/src/pages/Messages.tsx`
- `backend-node/package.json`
- `backend-node/test-firestore-rules.mjs`
- `SECURITY_VALIDATION_REPORT.md`

---

## 2. Security Hardening Summary (Previous Mistakes -> Corrected Behavior)

| Area | Affected File / Scope | Previous Behavior | Corrected Behavior |
| :--- | :--- | :--- | :--- |
| **Global User Accounts** | `firestore.rules` (`users/{userId}`), `AdminViews.tsx`, `Teams.tsx`, `Messages.tsx` | Client `create`/`delete` was allowed for org admins/platform admins, and `AdminViews.tsx`/`Teams.tsx` performed redundant client-side Firestore user writes/deletes; `Messages.tsx` wrote `status: 'offline'` directly. | Set `allow create, delete: if false;` on `users/{userId}` (provisioning/deletion handled by backend Admin SDK). Restricted `update` to safe self-profile whitelist or org-admin non-sensitive profile fields (blocking `platformAdmin` escalation, cross-org writes, and credential fields). Removed redundant client `upsertFirestoreUserDoc`/`deleteFirestoreUserDoc` calls in `AdminViews.tsx`/`Teams.tsx` and removed `status: 'offline'` from `Messages.tsx` logout presence write. |
| **Organization Memberships** | `firestore.rules` (`organizationMembers`) | `allow create` lacked active/status consistency and field whitelists; `allow update` lacked `affectedKeys()` whitelist and `status`/`active` consistency. | Enforced `status == 'active'`, `active == true`, and strict `keys().hasOnly(...)` on `create`; enforced `affectedKeys().hasOnly(['roleCode', 'status', 'active', 'updatedAt', 'userEmail'])` and `(status == 'active') == active` consistency on `update`; direct client `delete` remains `false`. |
| **Invitation Authorization** | `firestore.rules` (`invitations`, `team_invitations`) | `allow create` lacked field whitelist and defaulted `roleCode`; `allow update` still allowed unvalidated `'role'` field in `affectedKeys()`. | Removed `'role'` from `affectedKeys().hasOnly(['status', 'roleCode', 'resentAt', 'updatedAt', 'expiresAt'])`; required explicit valid `roleCode` and strict `keys().hasOnly(...)` on `create`; enforced `canManageInvitationRole` and `canManageInvitationUpdate` (preventing Team Leads from creating or escalating to `ROLE_ADMIN`, keeping `organizationId`/`email`/`platformAdmin` immutable). |
| **Task & Submission Security** | `firestore.rules` (`tasks/{taskId}`, `taskSubmissions/{subId}`) | Tasks lacked `projectId` cross-org validation and employee creation key whitelists; employees could skip stages or reopen completed tasks; submissions lacked self-approval guard. | Validated `projectId` belongs to the same `organizationId` when present, added employee task creation key whitelist, enforced `validEmployeeTaskTransition(oldStatus, newStatus)` (`assigneeId == request.auth.uid`, no skipping `TODO -> IN_REVIEW`, no reopening `COMPLETED`), and blocked self-approval on `taskSubmissions` `update`. |
| **Typing Indicators** | `firestore.rules` (`typing/{typingId}`) | `create` and `update` lacked strict field whitelists and `isTyping` type validation. | Enforced `keys().hasOnly(['userId', 'organizationId', 'conversationId', 'isTyping', 'updatedAt', 'expiresAt'])` on `create`, `affectedKeys().hasOnly(['isTyping', 'updatedAt', 'expiresAt'])` on `update`, and `isTyping is bool`. |
| **WebRTC Call Participants & ICE** | `firestore.rules` (`calls`, `callerCandidates`, `calleeCandidates`), `frontend/src/services/webrtc.ts` | `calls` `create` only checked `participants.size() <= 2`; `webrtc.ts` omitted `participants`; `calleeCandidates` allowed generic `participants` membership; `calls` allowed client `delete`. | Added `validDirectCallParticipants()` (requiring `caller`, `target`, `caller != target`, `participants.size() == 2`, `hasAll`/`hasOnly([caller, target])`) and updated `webrtc.ts` `startCall()` to include `participants: [params.callerId, params.receiverId]`. Updated `validCallTransition` to cover `connecting`/`active` used by `webrtc.ts`. Restricted `calleeCandidates` `create` strictly to `calleeId`/`receiverId`, added `validIceCandidatePayload()` type/size checks, blocked ICE writes after call termination, and set `calls` `allow delete: if false;`. |

---

## 3. Automated Verification Results

### A. Firebase Auth + Firestore Emulator Security Suite (`npm --prefix backend-node run test:rules`)
Executed via:
```powershell
npx --yes firebase-tools emulators:exec --only auth,firestore --project demo-pms "npm --prefix backend-node run test:rules"
```
**Result:** `PASS` (`SUMMARY: PASSED=16 FAILED=0`, exit code `0`)

All 16 security assertions passed in the Firebase Emulator:
1. Unauthenticated access denied — `PASS`
2. Deactivated user access denied — `PASS`
3. Revoked membership cannot restore access via `user.organizationId` — `PASS`
4. Deleted/missing membership cannot restore access via `user.organizationId` — `PASS`
5. Direct client deletion of `organizationMembers` denied — `PASS`
6. Unauthorized cross-organization access denied — `PASS`
7. Employees cannot bypass task approval, skip stages (`TODO -> IN_REVIEW`), reopen `COMPLETED` tasks, or create pre-completed tasks — `PASS`
8. Employees cannot create fraudulent approved submissions — `PASS`
9. Cross-organization call creation denied — `PASS`
10. Direct call `validDirectCallParticipants`, invalid call state transitions, caller-spoofed `calleeCandidates`, post-ended ICE writes, and client `calls` `delete` denied — `PASS`
11. Private messages & typing restricted to authorized participants and whitelisted update fields — `PASS`
12. Realtime notifications work for recipient & block client C/D — `PASS`
13. Legitimate Admin, Team Lead, Employee & FCM device ops work — `PASS`
14. Invitation `roleCode` & `role` escalation denied & org-scoped invitation update works — `PASS`
15. Global `users` collection blocks client `create`/`delete` & restricts `update` — `PASS`
16. Task-to-project org validation blocks invalid project references — `PASS`

---

### B. Build & Android Compatibility Verification
1. **Backend TypeScript Build** (`cd backend-node; npm run build`): `PASS` (exit code `0`)
2. **Frontend TypeScript + Vite Build** (`cd frontend; npm run build`): `PASS` (exit code `0`, `dist/` generated)
3. **Android Unit Tests** (`cd frontend/android; .\gradlew.bat testDebugUnitTest`): `BLOCKED` (exit code `1` — `SocketTimeoutException: Connect timed out` downloading `https://services.gradle.org/distributions/gradle-8.13-bin.zip`).

---

### C. Backend Regression Test Suites (`backend-node/`)
| Test Script | Result | Exit Code | Key Verified Behaviors |
| :--- | :--- | :--- | :--- |
| `test-communication-runtime.mjs` | `PASS` | `0` | DM REST + `clientTempId` idempotency, Socket.IO connection, `SENT -> DELIVERED -> READ`, edit/react/star/pin/cursor pagination, delete modes, historical messages after sender deletion (`200`), cross-org rejection (`403`). |
| `test-unread-sync-e2e.mjs` | `PASS` | `0` | Unread counts across multiple senders, duplicate retry idempotency, outgoing exclusion, reading one thread without affecting others, cross-org exclusion, independent system notifications, deleted sender history (`200`), 10-message read persistence across re-login. |
| `test-presence-auth.mjs` | `PASS` | `0` | Active admin with `status=offline` & `isOnline=false` authenticated; `active=false` rejected (`403`); `status=deactivated` rejected (`403`). |
| `test-multi-org-security.mjs` | `PASS` | `0` | Cross-org `X-Organization-Id` spoofing rejected (`403`), all 13 cross-org IDOR endpoints rejected (`403`), employee audit log forgery rejected (`403`), file upload signature/signed URL validation & `?token=` rejection, session revocation on role change and deactivation. |
| `test-data-integrity.mjs` | `PASS` | `0` | Empty org returns strict zeros, real task completion productivity ratios (`25%`, `67%`), multi-org isolation, invalid token/API failure returns `401`. |
| `test-notification-sync.mjs` | `PASS` | `0` | Empty initial state, dispatch & `all`/`unread` sync, cross-org notification access/mutation rejected (`403`), `markAsRead`/`markAsUnread`/`markAllAsRead`/`deleteNotification`. |

---

### D. Firestore Migration Dry-Runs (Read-Only)
1. **Security Baseline Migration** (`node dist/scripts/migrateFirestoreSecurityBaseline.js --dry-run`): `PASS` (exit code `0`)
   - `usersScanned`: `33`
   - `membershipsCreatedOrVerified`: `29`
   - `plaintextPasswordsFound`: `2`
   - `plaintextPasswordsRemoved`: `0` (dry-run; will be removed on `--apply`)
   - `quarantinedUsers`: `4` (`900000`, `999`, `Tb6fMVz0weN1UOOR5iA9Q8bSJfu2`, `t7iDKHqfUXUhL5HqY4mwDrS7G142` — missing `organizationId`)

2. **Notifications Migration** (`node dist/scripts/migrateFirestoreNotifications.js --dry-run`): `PASS` (exit code `0`)
   - `scanned`: `46`
   - `alreadyCompliant`: `0`
   - `migratable`: `0`
   - `updated`: `0`
   - `quarantined`: `46` (reason: `Missing or ambiguous Firebase recipientUid`)

---

## 4. Required Firestore Composite Indexes (`firestore.indexes.json`)
- Collection Group: `notifications` (`COLLECTION` scope)
  - `recipientUid` (`ASCENDING`)
  - `organizationId` (`ASCENDING`)
  - `createdAt` (`DESCENDING`)

---

## 5. Production Approval Checkpoint & Deployment Sequence

**Do NOT execute until explicit user approval is given.**

### Pre-Deployment Checklist
- [x] `firebase.json` preserves `auth: 9099` and `firestore: 8085` emulator ports and `firestore.rules` / `firestore.indexes.json` paths.
- [x] `firestore.rules` compiles and passes all 16 Firebase Auth + Firestore Emulator security tests (`FAILED=0`).
- [x] `backend-node` and `frontend` production builds succeed (`exit code 0`).
- [x] All 6 backend regression test suites pass (`exit code 0`).
- [x] Migration `--dry-run` reports reviewed (`2` plaintext passwords identified for remediation; `29` memberships ready; `4` legacy user docs and `46` legacy notification docs safely quarantined without data deletion).

### Approved Production Sequence
1. **Backup Firestore** (export existing `users`, `organizationMembers`, `notifications`, `tasks`, `invitations` collections before applying migrations).
2. **Apply Migrations** (from `backend-node/`):
   ```powershell
   node dist/scripts/migrateFirestoreSecurityBaseline.js --apply
   node dist/scripts/migrateFirestoreNotifications.js --apply
   ```
3. **Publish Firestore Indexes & Rules** (from `n:\PMS`):
   ```powershell
   npx firebase-tools deploy --only firestore:indexes,firestore:rules --project project-m-s-6db6b
   ```
4. **Deploy Application to Vercel** (from `n:\PMS`, Root Directory `.`):
   ```powershell
   npx vercel --prod
   ```
5. **Post-Deploy Smoke Test**: Verify `https://project-system-zjwq.vercel.app/` login, notifications listener, task transitions, calls, and invitations.

### Rollback Plan
- **Firestore Rules:** Re-deploy the previous `firestore.rules` commit via `git checkout <prev-commit> -- firestore.rules` and `npx firebase-tools deploy --only firestore:rules --project project-m-s-6db6b`.
- **Vercel Deployment:** Promote the previous known-good Vercel deployment via `npx vercel rollback`.
- **Data:** Restore from the pre-migration Firestore export if needed.
