# PMS Communication Root Cause Resolution Report

## 1. Executive Summary
This report documents the root-cause fixes implemented for cross-device messaging delivery, canonical conversation ID resolution, Firestore real-time synchronization, and authorized delivery/read receipts across the PMS backend and frontend.

All code changes, local builds, backend integration tests, Firebase Auth + Firestore Emulator rules tests, and the Firestore conversation migration dry-run have completed. **Production deployment steps (Firestore indexes, `--apply` migration, Firestore rules publish, and Vercel deployment) are intentionally held pending explicit user approval.**

---

## 2. Root Causes Resolved

1. **Canonical Firebase UID `conversationId` & Schema Alignment**
   - Mixed SQLite/Firebase DM conversation IDs and inconsistent `participants` vs. `participantIds` arrays prevented both participants from resolving and querying the same conversation.
   - `backend-node/src/services/commService.ts` (`createAndPersistMessage`) now mirrors `messages/{id}` (with `receiverId: msgObj.receiverId || null`, `recipientId: msgObj.recipientId || null`, `createdAt`, `updatedAt`) and `conversations/{conversationId}` (with both `participantIds` and `participants` synchronized) to Firestore.
   - `frontend/src/pages/Messages.tsx` (`qConversations`, line 953) was updated from `where('participants', 'array-contains', fbUid)` to `where('participantIds', 'array-contains', fbUid)`.

2. **Real-Time Firestore Message Sync & Missing `receiverId`**
   - Backend-persisted messages lacked `receiverId` for `GlobalCommunicationSyncProvider`'s `where('receiverId', '==', fbAuthUid)` listener, and `Messages.tsx` previously gated the Firestore `onSnapshot` active-conversation message listener to `selectedConversationType === 'ai'`.
   - `frontend/src/pages/Messages.tsx` (line 1572) now enables the Firestore `onSnapshot` active-conversation message listener for all conversation types using `where('organizationId', '==', orgId)`, `where('conversationId', '==', selectedConversationId)`, `orderBy('createdAt', 'desc')`, and `limit(50)`.
   - `firestore.indexes.json` now includes the required composite indexes for `messages`:
     - `(organizationId ASC, conversationId ASC, createdAt DESC)`
     - `(organizationId ASC, receiverId ASC, status ASC)`
     - Preserved existing `notifications` index: `(recipientUid ASC, organizationId ASC, createdAt DESC)`

3. **Authorized Delivery & Read Receipts (Vercel Serverless & Firestore Rules Compatible)**
   - `GlobalCommunicationSyncProvider.tsx` previously attempted direct client Firestore `updateDoc` calls that are blocked by hardened `firestore.rules`, while `commService.ts` only updated SQLite for delivery/read receipts.
   - `frontend/src/components/communication/GlobalCommunicationSyncProvider.tsx` (lines 475–508) now calls authorized backend receipt endpoints: `markConversationReadRealtime(convId, docSnap.id)` and `acknowledgeMessageDelivered(docSnap.id)`.
   - `backend-node/src/services/commService.ts` (`markMessageDelivered`, `markConversationMessagesRead`) now mirrors `status`, `deliveredAt`, `readAt`, `isRead`, `deliveredTo`, `readBy`, and `unreadCounts` to Firestore (and handles Vercel serverless cold-start cases where SQLite has no local rows by updating Firestore directly).

4. **Firestore `undefined`-Property Rejection & Serverless Conversation Fallback**
   - `backend-node/src/config/firebaseAdmin.ts` now configures `firebaseFirestore.settings({ ignoreUndefinedProperties: true })`, and `backend-node/src/services/commService.ts` adds `stripUndefinedDeep()` before `batch.set(...)` so `serializeCommMessage()` optional fields (`clientTempId`, `fileUrl`, `sender.profilePhoto`, etc.) never cause silent `batch.commit()` failures.
   - `backend-node/src/controllers/messageController.ts` (`getConversations`) now falls back to Firestore (`conversations` filtered by `organizationId` and `participantIds` `array-contains-any`) when SQLite has no rows (e.g., Vercel serverless cold start).
   - `frontend/src/pages/Messages.tsx` adds a visibility-aware 5-second REST fallback poll (`loadBackendMessages()`) that runs **only** when neither the Firestore `onSnapshot` listener nor a Socket.IO connection is active.

---

## 3. Modified & Added Files

- `backend-node/src/config/firebaseAdmin.ts`
- `backend-node/src/controllers/messageController.ts`
- `backend-node/src/services/commService.ts`
- `backend-node/src/scripts/migrateFirestoreConversations.ts` (new idempotent `--dry-run` / `--apply` migration script)
- `firestore.indexes.json`
- `frontend/src/pages/Messages.tsx`
- `frontend/src/components/communication/GlobalCommunicationSyncProvider.tsx`

---

## 4. Migration Dry-Run Results (`migrateFirestoreConversations.ts`)

Executed in `--dry-run` mode (exit code `0`):
- **Target Project**: `project-m-s-6db6b`
- `conversationsScanned`: `8`
- `canonicalizedConversations`: `5`
- `duplicateConversationsDetected`: `1`
- `messagesScanned`: `52`
- `messagesMigratable`: `48`
- `quarantinedConversations`: `2`
  - `1007_I6emhrfGfqZvGAlxmBDqk5ZtdEq2` — `"Unresolved DM participants (0/2 verified UIDs)"`
  - `I6emhrfGfqZvGAlxmBDqk5ZtdEq2_n2dw5DC8kVbWeYsUW83ojizWvFa2` — `"Unresolved DM participants (0/2 verified UIDs)"`

No production Firestore records were modified during the dry run.

---

## 5. Verification & Test Results

| Check | Command | Status | Details |
|---|---|---|---|
| Backend Build | `cd backend-node; npm run build` | `PASSED` | Clean TypeScript build |
| Communication Runtime Tests | `node test-communication-runtime.mjs` | `PASSED` | `ALL COMMUNICATION RUNTIME TESTS PASSED` (exit code `0`) |
| Unread Sync E2E Tests | `node test-unread-sync-e2e.mjs` | `PASSED` | `ALL UNREAD SYNC E2E TESTS PASSED` (exit code `0`) |
| Multi-Org Security Tests | `node test-multi-org-security.mjs` | `PASSED` | `ALL MULTI-ORG SECURITY TESTS PASSED` (exit code `0`) |
| Frontend Production Build | `cd frontend; npm run build` | `PASSED` | `✓ built in 4.26s` (exit code `0`) |
| Firebase Emulator Rules Suite | `npx --yes firebase-tools emulators:exec --only auth,firestore --project demo-pms "npm --prefix backend-node run test:rules"` | `PASSED` | `SUMMARY: PASSED=17 FAILED=0` (exit code `0`) |
| Migration Dry Run | `migrateFirestoreConversations` `--dry-run` | `PASSED` | Exit code `0`; 48/52 messages migratable, 2 conversations quarantined |
| Physical Laptop ↔ Android Live Test | Live cross-device verification | `NOT VERIFIED` | Pending production index deployment, migration `--apply`, and Vercel deploy |

---

## 6. Pending Production Approval Checklist

Before live cross-device messaging on production (`https://project-system-zjwq.vercel.app/`) can be verified, explicit approval is required for the following production operations:

1. Deploy Firestore composite indexes (`firestore.indexes.json`) to `project-m-s-6db6b`.
2. Deploy updated `firestore.rules` (if not yet published to production).
3. Execute the conversation/message migration with `--apply` against `project-m-s-6db6b` (and review the 2 quarantined legacy conversations).
4. Push changes and deploy updated backend & frontend to Vercel.
5. Perform live Laptop ↔ Android physical device messaging and read-receipt verification.
