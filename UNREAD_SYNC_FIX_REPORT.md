# PMS — Unread Message Count & Chat Synchronization Fix Report

**Date**: 2026-12-17  
**Environment**: Windows local Node.js + SQLite + Socket.IO test environment (offline sandbox).

## 1. Confirmed Root Causes
1. **Store Overwrite Bug (`useCommunicationStore.ts`)**: `setUnreadCounts` merged `{ ...state.unreadCounts, ...counts }` instead of replacing the snapshot, retaining stale/zero/deleted conversation counts and inflating Navbar/Sidebar totals (`9+`).
2. **Navbar Bell Inflation (`Navbar.tsx`)**: `totalNavbarBadge` combined `unreadCount + totalChatUnreads`, causing chat unreads to inflate the Notification Bell badge while the notification panel showed `0`.
3. **Single-Conversation Wipe Risk & Unfiltered Snapshots (`GlobalCommunicationSyncProvider.tsx`)**: `onConversationUpdate` called `setUnreadCounts({ [convId]: unread })` instead of `updateUnreadCounts`; `hydrateBackendCommunicationState` did not filter by `authorizedConversationIds`; Firestore `onSnapshot` could overwrite SQLite totals with `{}` when empty; and Socket.IO `message:new` lacked bounded event deduplication (`MAX_PROCESSED_EVENTS = 5000`).
4. **Disconnected Conversation Badges & Duplicate Contacts (`Messages.tsx`)**: Individual conversation rows read only local `unreadMap` rather than `useCommunicationStore.unreadCounts`, and `memberList` could push the same employee twice across Firestore `users`, `organizationMembers`, and `/api/organizations/:orgId/members` when email/UID keys differed.
5. **Backend Unread Drift (`messageController.ts`)**: `getConversations` returned cached `CommConversationMeta.unreadCounts` without recalculating from `CommMessage` (incoming, non-deleted, unread by `callerIds`), and allowed empty `participantIds` DM rows to pass filtering.
6. **Session Reset (`useAuthStore.ts`)**: `logout()` and `auth-logout` did not explicitly call `useCommunicationStore.getState().resetUnreadCounts()`.

## 2. Modified Files
- `frontend/src/store/useCommunicationStore.ts` — Replaced `setUnreadCounts` with strict positive-integer snapshot replacement; added `updateUnreadCounts`, `removeUnreadCount`, and `resetUnreadCounts`.
- `frontend/src/components/Navbar.tsx` — Enforced `Number.isSafeInteger` checks and separated `totalNavbarBadge` (`unreadCount`) from `totalChatUnreads`.
- `frontend/src/components/communication/GlobalCommunicationSyncProvider.tsx` — Filtered `hydrateBackendCommunicationState` snapshots by `authorizedConversationIds`; switched `onConversationUpdate` and non-empty Firestore snapshots to `updateUnreadCounts`; added bounded `shouldProcessEvent` (`MAX_PROCESSED_EVENTS = 5000`) in `onMessageNew`.
- `frontend/src/pages/Messages.tsx` — Added `getConversationUnreadCount` bound to `useCommunicationStore.unreadCounts`, updated row badges (`bg-blue-600`, `99+` cap), deduplicated contacts by `uid` and `email` (excluding self), and deduplicated `allConversations` by canonical `convId`.
- `frontend/src/store/useAuthStore.ts` — Called `resetUnreadCounts()` and `resetCommunicationState()` in both `logout()` and `auth-logout`.
- `backend-node/src/controllers/messageController.ts` — Updated `getConversations` to enforce strict DM participant membership and compute authoritative unread counts from `CommMessage` (incoming, non-deleted, not in `deletedFor`, not in `readBy`).
- `backend-node/test-unread-sync-e2e.mjs` — Added end-to-end verification script for unread count accuracy, idempotency, read progression, outgoing exclusion, unauthorized/cross-org isolation, deleted-sender history, and notification independence.

## 3. Build & Test Results
| Check | Command | Status | Observed Result |
|---|---|---|---|
| Backend TypeScript Build | `cd backend-node; npm run build` | **PASSED** | `tsc` exited 0 |
| Frontend TypeScript & Vite Build | `cd frontend; npm run build` | **PASSED** | `tsc -b && vite build` exited 0 (`3085 modules`, `1.06s`) |
| Unread Sync E2E | `cd backend-node; node test-unread-sync-e2e.mjs` | **PASSED** | Cases 1–7, 9, 14–16 verified (0 -> 3 -> 5 -> 2 -> 0; duplicate retry deduped; outgoing excluded; cross-org `403`; notification independence; deleted-sender history `200`) |
| Communication Runtime E2E | `cd backend-node; node test-communication-runtime.mjs` | **PASSED** | REST DM + `clientTempId` dedupe, Socket.IO connect, `SENT -> DELIVERED -> READ`, edit/react/star/pin, cursor pagination (`X-Has-More`), pin/unread/mute/archive, delete modes, deleted-sender `200`, cross-org `403` |

## 4. Remaining Blockers (`NOT VERIFIED`)
- **Live Firebase Emulator / Firestore Rules / Live Browser Multi-Tab & Android APK Device UI**: **NOT VERIFIED** in this offline sandbox without network access to Firebase Emulator or a physical Android device.
