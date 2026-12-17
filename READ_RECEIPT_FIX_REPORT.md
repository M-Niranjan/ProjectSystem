# PMS — Recurring Unread Messages & Read Receipt Synchronization Fix Report

**Date**: 2026-12-17  
**Environment**: Windows local Node.js + SQLite + Socket.IO test environment (offline sandbox).

## 1. Confirmed Root Causes
1. **Stale Firestore Snapshot Re-Subscription on Conversation Switch (`GlobalCommunicationSyncProvider.tsx`)**:
   - The Firestore `conversations` `onSnapshot` listener depended on `currentOpenConversationId`. Every time the user switched away from Vinay's conversation, the listener re-subscribed and received Firestore's stale `unreadCounts` (which still held `10` because SQLite/REST `POST /api/messages/conversations/:id/read` did not update Firestore or carry a revision watermark), overwriting the cleared store count back to `10`.
2. **Missing Backend Revision Watermark & Monotonic Read Position (`CommConversationMeta.ts`, `commService.ts`, `messageController.ts`)**:
   - `CommConversationMeta` lacked `unreadRevision`, `readPositions`, and a canonical `directKey` unique constraint for DM participant pairs.
   - `markConversationRead` did not accept `lastReadMessageId`, did not run inside a database transaction, and did not emit revision-tracked `conversation:unread:update` events.
3. **Optimistic Unread Clearing & Missing `AbortController` (`Messages.tsx`)**:
   - `Messages.tsx` called `useCommunicationStore.getState().clearUnread(selectedConversationId)` without awaiting server confirmation or applying a monotonic `revision`, and `loadBackendMessages` lacked an `AbortController` for rapid conversation switches.

## 2. Modified Files & Implemented Changes
- `backend-node/src/models/CommConversationMeta.ts`: Added `unreadRevision` (`INTEGER NOT NULL DEFAULT 0`), `readPositions` (`TEXT`), and `directKey` (`STRING` with unique index).
- `backend-node/src/services/commService.ts`:
  - Added `getDirectConversationKey(organizationId, firstUid, secondUid)` and `resolveReadPosition(previousPosition, requestedPosition)`.
  - Incremented `unreadRevision` transactionally in `createAndPersistMessage` (also persisting `directKey` for DMs) and in `markConversationMessagesRead` (now wrapped in `sequelize.transaction()` with `lastReadMessageId` cutoff, monotonic `readPositions`, recalculated remaining unread count, and `{ unreadCount, revision, lastReadSequence }` return).
- `backend-node/src/controllers/messageController.ts` & `backend-node/src/services/socketService.ts`:
  - Updated `markConversationRead` and Socket.IO `conversation:read` / `sendCommMessage` to emit `conversation:unread:update` (`{ conversationId, count, revision }`) and return `{ ok, conversationId, unreadCount, revision, lastReadSequence, updatedCount, conversation }`.
- `frontend/src/store/useCommunicationStore.ts`:
  - Added `unreadRevisions: Record<string, number>`, `applyUnreadUpdate({ conversationId, count, revision })` (ignoring stale revisions `<= previousRevision`), `selectTotalUnread`, and reset of both `unreadCounts` and `unreadRevisions` in `resetUnreadCounts` / `resetCommunicationState`.
- `frontend/src/services/socketService.ts`:
  - Added `markConversationAsRead(conversationId, lastReadMessageId?)` returning `ReadAcknowledgement` via `api.post(...)`, wired into `markConversationReadRealtime`.
- `frontend/src/components/communication/GlobalCommunicationSyncProvider.tsx`:
  - Removed `currentOpenConversationId` from the Firestore `conversations` `onSnapshot` dependency array, prevented Firestore snapshots from overwriting any conversation that already has a backend `unreadRevisions` watermark, added `conversation:unread:update` listener + cleanup, and used `applyUnreadUpdate` for versioned backend updates.
- `frontend/src/pages/Messages.tsx`:
  - Added `AbortController` cancellation to `loadBackendMessages` and replaced optimistic `clearUnread` with server-confirmed `acknowledgeConversationRead(selectedConversationId, lastMsgId)` calling `applyUnreadUpdate`.
- `frontend/src/components/Navbar.tsx`, `Sidebar.tsx`, `MobileBottomNav.tsx`:
  - Standardized all unread badges on `useCommunicationStore(selectTotalUnread)`.

## 3. Database Changes (Non-Destructive)
- `comm_conversations` table automatically receives `unreadRevision` (`INTEGER NOT NULL DEFAULT 0`), `readPositions` (`TEXT`), and `directKey` (`TEXT`) via non-destructive startup column sync in `server.ts`.

## 4. Build & Test Results
| Check | Command | Status | Observed Result |
|---|---|---|---|
| Backend TypeScript Build | `cd backend-node; npm run build` | **PASSED** | `tsc` exited 0 |
| Frontend TypeScript & Vite Build | `cd frontend; npm run build` | **PASSED** | `tsc -b && vite build` exited 0 |
| Unread Sync & Ram/Vinay 10-Msg E2E | `cd backend-node; node test-unread-sync-e2e.mjs` | **PASSED** | Cases 1–7, 9, 14–17 passed (Ram sends 10 -> Vinay reads -> unread 0 + revision increments -> conversation switch & re-login stay 0 -> Ram sends 1 -> unread 1) |
| Communication Runtime E2E | `cd backend-node; node test-communication-runtime.mjs` | **PASSED** | Socket.IO connect, `SENT -> DELIVERED -> READ`, pagination, mute/clear, cross-org `403` |
| Live Browser Multi-Tab / Firestore Emulator / Android APK | N/A | **NOT VERIFIED** | Offline sandbox without network access to Firebase Emulator or physical Android device |
