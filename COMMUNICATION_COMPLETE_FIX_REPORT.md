# PMS — Complete Communication Architecture, Security & Runtime Repair Report

**Date**: 2026-12-18  
**Environment**: Windows local Node.js + SQLite + Socket.IO test environment (offline sandbox).

## 1. Confirmed Root Causes
1. **Firestore Overwriting Authoritative SQLite Unread Counts (`Messages.tsx`, `GlobalCommunicationSyncProvider.tsx`)**:
   - `Messages.tsx` (~line 1126) called `useCommunicationStore.getState().setUnreadCounts(distinctStoreUnreads)` from Firestore `conversations` snapshots.
   - `GlobalCommunicationSyncProvider.tsx` (~line 187) passed `verifiedCounts` instead of `unversionedOnly`, and (~lines 578–626) subscribed to Firestore `conversations` unread counts and synthesized `1` from `lastMessageIsRead`.
   - `Messages.tsx` (~line 3325) fell back to `unreadMap[convId] || unreadMap[contactUid] || ...` which treated `0` as falsy and restored stale unread counts.
2. **Firestore Dual-Write Fallback & Unvalidated Send/Read Contracts (`Messages.tsx`, `socketService.ts`, `commService.ts`)**:
   - `handleSendMessage` and `handleRetryMessage` fell through to `addDoc(collection(firebaseDb, 'messages'), ...)` when backend transmission failed, splitting chat history across two databases.
   - `markConversationReadRealtime` fell back to unverified Socket.IO `conversation:read` without requiring `lastReadMessageId`, and `sendRealtimeMessage` did not validate `res.data?.message.id`.
   - `createAndPersistMessage` zeroed `nextUnreads[sid]` on send, and `markConversationMessagesRead` / `getConversations` relied on `readBy` (which could be disabled by read-receipt privacy) instead of private `readPositions`.
3. **Overly Broad Conversation Access & Client Idempotency (`messageController.ts`, `CommMessage.ts`, `firestore.rules`)**:
   - `hasConversationMetaAccess` previously allowed empty `participantIds` DM rows.
   - `CommMessage` idempotency index did not include `senderId`.
   - `firestore.rules` still allowed client reads/writes on `conversations` and `messages`.

## 2. Modified Files & Implemented Changes
- `backend-node/src/models/CommMessage.ts`: Updated unique idempotency index to `['organizationId', 'conversationId', 'senderId', 'clientTempId']`.
- `backend-node/src/services/commService.ts`: Added `hasVerifiedMembership` and `advanceReadPosition`; scoped `clientTempId` lookup by `senderId`; removed `nextUnreads[sid] = 0` on send; enforced `lastReadMessageId` validation and private `readPositions`-based unread recalculation independent of public `readBy` privacy.
- `backend-node/src/controllers/messageController.ts`: Enforced `hasVerifiedMembership` in `hasConversationMetaAccess`, updated `getConversations` to calculate unread counts from private `readPositions`, and returned `400` on invalid `lastReadMessageId`.
- `frontend/src/store/useCommunicationStore.ts`: Hardened `applyUnreadUpdate` with strict string/integer checks, `revision < previousRevision` rejection, and same-revision no-op guard.
- `frontend/src/components/communication/GlobalCommunicationSyncProvider.tsx`: Replaced `verifiedCounts` fallback with revision-validated `applyUnreadUpdate` loop over `convsRes.data`, removed Firestore unread-count subscription, removed blind `markConversationReadRealtime` calls on connect/visibility/incoming message, and triggered backend reconciliation on unversioned `conversation:update`.
- `frontend/src/pages/Messages.tsx`: Removed Firestore `setUnreadCounts(distinctStoreUnreads)` and local `clearUnread` calls, replaced `rawUnread` fallback chain with `storeUnreadCounts[convId] ?? 0` and `totalUnreadCount` with `selectTotalUnread`, removed Firestore `addDoc` fallbacks in `handleSendMessage` and `handleRetryMessage`, and isolated AI Assistant without fabricated project metrics.
- `frontend/src/services/socketService.ts`: Validated `res.data?.message.id` in `sendRealtimeMessage`, required `lastReadMessageId` in `markConversationReadRealtime` (REST-only), and cleared `deliveredAckedIds` on `disconnectSocket`.
- `frontend/src/config/network.ts`: Removed production HTTP same-origin exception (`allowHttpInProdSameOrigin`).
- `firestore.rules`: Locked `conversations` and `messages` collections to `allow read, write: if false;` for client SDKs (server-managed via Firebase Admin SDK).

## 3. Database Backup & Verification
- Created `backend-node/database.sqlite.bak` prior to edits.
- Non-destructive startup sync verified across all 5 E2E SQLite test suites (`CommMessage`, `CommConversationMeta`, `UserPresence`, `unreadRevision`, `readPositions`, `directKey`).

## 4. Automated Build & Test Results
| Check | Command | Status | Observed Result |
|---|---|---|---|
| Backend TypeScript Build | `cd backend-node; npm run build` | **PASSED** | `tsc` exited 0 |
| Frontend TypeScript & Vite Build | `cd frontend; npm run build` | **PASSED** | `tsc -b && vite build` exited 0 |
| Zustand Revision Regression | inline node assertion | **PASSED** | Stale revision `1` rejected after revision `2` (`count === 0`) |
| Communication Runtime E2E | `cd backend-node; node test-communication-runtime.mjs` | **PASSED** | DM idempotency, Socket.IO connect, `SENT -> DELIVERED -> READ`, edit/react/star/pin, cursor pagination, mute/clear, cross-org `403` |
| Unread Sync & Ram/Vinay 10-Msg E2E | `cd backend-node; node test-unread-sync-e2e.mjs` | **PASSED** | Cases 1–7, 9, 14–17 passed (Ram->Vinay 10-msg read persistence across re-login + 1 new message) |
| Presence vs Activation Auth E2E | `cd backend-node; node test-presence-auth.mjs` | **PASSED** | Active offline admin `200`; `active=false` `403`; `status=deactivated` `403` |
| Multi-Org Security E2E | `cd backend-node; node test-multi-org-security.mjs` | **PASSED** | Cross-org spoofing `403`, 13 IDOR endpoints `403`, upload signature & signed URLs |
| Data Integrity E2E | `cd backend-node; node test-data-integrity.mjs` | **PASSED** | Empty org zeros, task scores, multi-org isolation, `401` on invalid token |
| Two-Account Browser Playwright / Firebase Emulator / Physical Android Wi-Fi & Mobile Data | N/A | **NOT VERIFIED** | Offline sandbox without Playwright browser automation, Firebase Emulator, or physical Android device |

## 5. Deployment Blockers & Remaining Issues
- Production mobile data connectivity requires deploying `backend-node` behind an HTTPS/WSS host with persistent storage and replacing the placeholder `https://YOUR_BACKEND_DOMAIN` in `frontend/.env.production`.
- `backend-node/.env` and `frontend/.env` Firebase credentials still need to be aligned with `projectsystem-3ab95` before live Firebase testing (tracked in `docs/KNOWN_ISSUES.md`).
