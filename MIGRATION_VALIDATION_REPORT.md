# PMS Migration Validation Report

**Date:** 2026-12-19  
**Target Firebase Project:** `project-m-s-6db6b`  
**Execution Mode:** `--dry-run` only (no production writes performed; awaiting explicit approval before `--apply` and `firestore:rules` publish).

---

## 1. Confirmed Membership & Schema Findings

1. **`organizationMembers` Missing Boolean `active` Field**:
   - All `30` existing `organizationMembers` documents in Firestore (`project-m-s-6db6b`) have valid canonical doc IDs (`${organizationId}_${userId}`), valid `roleCode` values (`ROLE_ADMIN`, `ROLE_MANAGER`, `ROLE_EMPLOYEE`), and `status: "active"`, **but all `30` are missing `active: true`**.
   - Publishing `firestore.rules` (which requires `active == true && status == 'active'`) before running `migrateFirestoreSecurityBaseline.js --apply` would deny client Firestore access for all 30 existing members.
2. **Future Membership Creation / Status Services Fixed**:
   - `backend-node/src/config/firebaseAdmin.ts` (`addOrgMemberDoc` & `upsertOrgMemberDoc`): now explicitly writes `active: true` / `active: (status === 'active')`.
   - `backend-node/src/controllers/authController.ts` (`acceptInvitation`): now writes `active: true` alongside `status: 'active'`.
   - `backend-node/src/controllers/teamController.ts` (`updateMemberStatus`): now writes `active: newStatus === 'active'` alongside `status: newStatus`.
3. **Conversations & Messages Compatibility**:
   - `conversations`: `8` documents (`missingOrg: 0`, `missingParticipantIds: 8`). Direct client writes to `conversations`/`messages` remain blocked (`allow write: if false;`), and messaging APIs operate via backend Admin SDK / SQLite+Socket.IO.
   - `messages`: `52` documents (`missingOrg: 0`).

---

## 2. Migration Dry-Run Results (`--dry-run`)

1. **`node backend-node/dist/scripts/migrateFirestoreSecurityBaseline.js --dry-run`** — `PASSED` (exit code `0`)
   - `usersScanned`: `35`
   - `membershipsScanned`: `30`
   - `membershipsBackfilledActive`: `30` (sets `active: true` ONLY on verified `status == 'active'` docs; never reactivates suspended/revoked/deactivated/ambiguous docs)
   - `membershipsConsistent`: `0`
   - `membershipsCreatedOrVerified`: `28`
   - `invalidMembershipDocs`: `[]` (`0`)
   - `plaintextPasswordsFound`: `2` (`plaintextPasswordsRemoved: 0` pending `--apply`)
   - `quarantinedUsers`: `7` (`900000`, `999`, `GD1nYAX7NUVtp00Y7Obq8dwJEpE2`, `Tb6fMVz0weN1UOOR5iA9Q8bSJfu2`, `t7iDKHqfUXUhL5HqY4mwDrS7G142`, `tyqqqrdxXrblo8ECiPbuSaGVLlL2`, `wPbHLgiz5NTkfIK3iCTSrGdMgfx2` — reason: `Missing organizationId`)

---

## 3. Emulator & Backend Test Results

- **Firebase Auth + Firestore Emulator (`npx --yes firebase-tools emulators:exec --only auth,firestore --project demo-pms "npm --prefix backend-node run test:rules"`)**: `PASSED` (`SUMMARY: PASSED=16 FAILED=0`, exit code `0`)
- **Backend TypeScript Build (`cd backend-node; npm run build`)**: `PASSED` (exit code `0`)
- **`node backend-node/test-multi-org-security.mjs`**: `PASSED` (exit code `0`)
- **`node backend-node/test-project-permissions.mjs`**: `PASSED` (exit code `0`)
- **`node backend-node/test-presence-auth.mjs`**: `PASSED` (exit code `0`)

---

## 4. Approval Checkpoint (Do Not Execute Without Explicit Approval)
1. Back up Firestore collections (`users`, `organizationMembers`, `notifications`, `conversations`, `messages`).
2. Run `node backend-node/dist/scripts/migrateFirestoreSecurityBaseline.js --apply`.
3. Run `npx firebase-tools deploy --only firestore:indexes --project project-m-s-6db6b` (wait until ready).
4. Run `npx firebase-tools deploy --only firestore:rules --project project-m-s-6db6b`.
