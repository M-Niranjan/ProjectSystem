# PMS Production Readiness Report

**Date:** 2026-12-18  
**Firebase Project:** `project-m-s-6db6b` (verified across `.firebaserc`, `AGENTS.md`, `frontend/.env`, `backend-node/serviceAccountKey.json`)  
**Hosting Platform:** Vercel (`https://project-system-zjwq.vercel.app/`, Root Directory `.`)

---

## 1. Authoritative Data-Source Matrix

| Entity / Domain | Production Authoritative Store (Vercel) | Local Dev Store | Notes |
| :--- | :--- | :--- | :--- |
| **Users & Auth Identity** | Firebase Auth + Firestore `users` | Firebase Auth / SQLite | Client `create`/`delete` blocked; Admin SDK authoritative. |
| **Organization Memberships** | Firestore `organizationMembers/{orgId}_{uid}` | Firestore / SQLite (when `!firebaseFirestore`) | Canonical doc ID; `active === true && status === 'active'`. |
| **Organizations & Invitations** | Firestore `organizations`, `invitations`, `team_invitations` | Firestore / SQLite | Backend Admin SDK validates redemption & role codes. |
| **Projects, Tasks, Submissions** | Firestore `projects`, `tasks`, `taskSubmissions` | Firestore / SQLite | Org-scoped RBAC + `validEmployeeTaskTransition`. |
| **Notifications** | Firestore `notifications` | Firestore + SQLite | Scoped `recipientUid` + `organizationId` + `getCountFromServer`. |
| **Messaging & Presence** | Firestore `conversations`, `messages`, `typing` | SQLite + Socket.IO | Vercel serverless cannot rely on `os.tmpdir()` SQLite or persistent Socket.IO. |
| **WebRTC Signaling** | Firestore `calls`, `callerCandidates`, `calleeCandidates` | Firestore | Direct-call participant & receiver-only ICE validation. |

---

## 2. Required Firestore Composite Indexes (`firestore.indexes.json`)
- Collection Group: `notifications` (`COLLECTION`) -> `recipientUid ASC`, `organizationId ASC`, `createdAt DESC`.

---

## 3. Production Deployment & Rollback Sequence (Awaiting Approval)
1. **Backup Firestore**: Export `users`, `organizationMembers`, `notifications`, `tasks`, `invitations`.
2. **Deploy Indexes**: `npx firebase-tools deploy --only firestore:indexes --project project-m-s-6db6b` (wait until `READY`).
3. **Apply Migrations**:
   - `node backend-node/dist/scripts/migrateFirestoreSecurityBaseline.js --apply`
   - `node backend-node/dist/scripts/migrateFirestoreNotifications.js --apply`
   - `node backend-node/dist/scripts/scrubFirestorePasswords.js --apply`
4. **Deploy Rules**: `npx firebase-tools deploy --only firestore:rules --project project-m-s-6db6b`.
5. **Deploy Vercel**: `npx vercel --prod` from `n:\PMS` (Root Directory `.`).
6. **Rollback**: Restore `firestore.rules` from previous commit + `npx vercel rollback` + restore Firestore export if needed. Never restore permissive public rules.

---

## 4. Remaining Production Blockers
- Android Gradle unit tests (`BLOCKED` due to network timeout fetching `gradle-8.13-bin.zip`).
- Production `--apply` migrations and `firebase deploy` awaiting explicit user approval.
