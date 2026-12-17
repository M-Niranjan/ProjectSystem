# PMS Communication Module — Security & Architecture Audit

**Date**: 2026-12-17  
**Scope**: Full two-pass audit and remediation of the PMS Communication Module & Notification Synchronization (`frontend/` & `backend-node/` & `firestore.rules`).

## 1. Confirmed Root Causes & Remediations

1. **Messages Component Stability (`frontend/src/pages/Messages.tsx`)**:
   - **Issue**: Direct accesses on `msg.sender.id` / `replyToMessage.sender.name` and unguarded sender fields caused runtime `TypeError: Cannot read properties of undefined (reading 'id')` crashes on deleted-user or malformed messages.
   - **Fix**: Guarded all sender lookups (`msg?.sender?.id ?? msg?.senderId`, `replyToMessage.sender?.name || replyToMessage.senderName || 'Deleted User'`) and preserved historical messages from deleted employees with `'Deleted User'` fallback. Ownership is evaluated strictly by verified IDs (`currentUid`, `user.id`, `user.uid`, `user.firebaseUid`), never display names.

2. **Fake Communication Data Removed (`frontend/src/pages/Messages.tsx`)**:
   - **Issue**: `Messages.tsx` seeded hardcoded channels (`general-workspace`, `frontend-dev`, `design-sprint`, `leadership-private` with fake `membersCount`) and fake `#general-workspace` messages (`Rahul Sharma`, `Sprint_Planning_Guidelines.pdf`, `fileUrl: '#'`).
   - **Fix**: Removed all hardcoded channel fixtures and fake messages; channels now derive strictly from authorized workspace projects/channels.

3. **Notification Badge vs Message Counter Separation (`frontend/src/components/Navbar.tsx`, `useNotificationStore.ts`, `notificationService.ts`, `notificationController.ts`, `notificationService.ts` backend)**:
   - **Issue**: `Navbar.tsx` added `totalChatUnreads` to `unreadCount` (`totalNavbarBadge`), causing the Notification Bell to show `4` while the Notification Panel showed `All (0)` / `Unread (0)` and `"You're all caught up!"`. `NotificationApiService.fetchNotifications()` also swallowed HTTP errors and returned `[]`, masking failed requests as empty states.
   - **Fix**: Separated Notification Bell badge (`unreadCount` only) from Chat badge (`totalChatUnreads`); added Socket.IO real-time sync (`notification:new`, `notification:updated`, `notification:read-all`, `notification:deleted`, `notification:cleared`); added `DELETE /api/notifications/clear`; propagated API errors in `NotificationApiService` so failed requests display an error/retry state instead of `"You're all caught up!"`.

4. **Backend Conversation Authorization & Transactional Persistence (`CommMessage.ts`, `commService.ts`, `messageController.ts`, `socketService.ts`)**:
   - **Issue**: `createAndPersistMessage` lacked a DB unique constraint on `(organizationId, conversationId, clientTempId)` and did not wrap message + metadata + unread updates in a transaction. `socketService.ts` did not call `canAccessConversation` before `message:send` and `conversation:read`.
   - **Fix**: Added unique composite index `['organizationId', 'conversationId', 'clientTempId']` on `CommMessage`; wrapped `createAndPersistMessage` in `sequelize.transaction()` with `SequelizeUniqueConstraintError` deduplication and org/DM participant checks; enforced `isDirectConversationParticipant` and `canAccessConversation` across REST and Socket.IO handlers (`message:send`, `conversation:read`, `conversation:join`, `activity:update`).

5. **Attachment Stability & Authorization (`attachmentController.ts`, `commService.ts`, `server.ts`)**:
   - **Issue**: Expiring signed URLs (`?sig=...&exp=...`) were stored verbatim in DB records, risking broken historical attachments after TTL expiry.
   - **Fix**: `AttachmentController.uploadFile` and `createAndPersistMessage` persist stable `/uploads/<filename>` paths while `serializeCommMessage` (`resolveFreshUploadUrl`) and upload responses generate fresh short-lived HMAC signed URLs (`signUploadPath`). `/uploads/:filename` enforces org matching on Bearer tokens as well as HMAC signatures.

6. **Firestore Rules & Scoped Client Caches (`firestore.rules`, `socketService.ts`, `GlobalCommunicationSyncProvider.tsx`, `Messages.tsx`)**:
   - **Issue**: `firestore.rules` `conversations` permitted `participants == null` reads/writes and did not check `participantIds`. Client `localStorage` caches (`pms_conv_meta_`, `pms_chat_cache_`, `pms_comm_outbox_`) were scoped only by `orgId` without user UID isolation.
   - **Fix**: Tightened `firestore.rules` `conversations` and `messages` to require explicit `participants` / `participantIds` membership (or org admin/manager); scoped all local caches and offline outbox queues by both `orgId` and verified user UID (`currentUid`), purged on logout (`useAuthStore.logout`).
