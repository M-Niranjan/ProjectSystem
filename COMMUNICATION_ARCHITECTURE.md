# Enterprise Communication Architecture

## 1. Overview & Authoritative Source of Truth
The PMS Communication Module provides real-time direct messaging (DM), workspace channels, and team chats across Windows desktop and Android (Capacitor) clients, preserving Obsidian Black and Pearl Platinum glassmorphic themes.

- **Primary Authoritative Store**: SQLite (`CommMessage`, `CommConversationMeta`, `UserPresence`) via Sequelize (`backend-node/src/models/`) + Socket.IO 4 (`backend-node/src/services/socketService.ts`).
- **Centralized Frontend Sync**: Zustand store (`frontend/src/store/useCommunicationStore.ts`) + `GlobalCommunicationSyncProvider.tsx` + `Messages.tsx` + reusable `MessageStatus.tsx` tick indicator.
- **Secondary/Optional Cloud Backup**: Firestore listeners in `Messages.tsx` and `GlobalCommunicationSyncProvider.tsx`, strictly gated behind `firebaseAuth.currentUser` readiness and `organizationId == orgId` + participant/receiver authorization.

## 2. Real-Time Messaging Lifecycle & Tick Progression
Every message enforces monotonic server-authoritative progression:
`pending (clock) -> sent (single grey tick) -> delivered (double grey ticks) -> read (double blue ticks)` (or `failed` with retry).

1. **Idempotent Submission (`POST /api/messages/send`)**:
   - Accepts `clientTempId` for deduplication so retries or reconnects never duplicate messages in `CommMessage`.
   - Sets server-authoritative `sentAt` and initial status `'sent'`.
2. **Delivery Acknowledgement (`POST /api/messages/delivered` & Socket.IO `message:delivered`)**:
   - Triggered only when an authenticated recipient device actually receives the message (never inferred merely from online presence).
   - Stores `deliveredAt` and updates `deliveredTo`.
3. **Read Receipt (`POST /api/messages/conversations/:conversationId/read` & Socket.IO `conversation:read`)**:
   - Triggered only when an authenticated recipient opens the conversation in the foreground (`document.visibilityState === 'visible'`).
   - Senders are strictly blocked from marking their own messages as read.
   - Stores `readAt` and updates `readBy`.
4. **Synchronized Left Preview & Right Chat Window**:
   - Both the conversation list preview (`serializeConversationMeta`) and active chat bubbles read from the same `CommMessage` / `CommConversationMeta` status state and render via `MessageStatus.tsx`.

## 3. Cursor Pagination, Interactions & Media Sharing
- **Cursor-Based History Pagination**:
  - `GET /api/messages/conversations/:conversationId/messages?before=<iso>&limit=<n>` fetches `limit + 1` rows ordered by `sentAt DESC`, sets `X-Has-More: 'true' | 'false'`, and returns messages in chronological order.
  - `Messages.tsx` (`handleLoadOlderMessages`) prepends older messages while preserving `messageFeedRef.current.scrollTop` via `scrollHeight` delta.
- **Message Actions**:
  - Reply with quoted preview, forward to authorized conversations, copy text, edit sent messages within `MESSAGE_EDIT_WINDOW_MS` (default 15m, `PUT /api/messages/:id/edit`), delete for me (`?mode=me`) or delete for everyone (`?mode=everyone` within `MESSAGE_DELETE_WINDOW_MS` / `ROLE_ADMIN`, `DELETE /api/messages/:id`), emoji reactions (`POST /api/messages/:id/react`), star (`POST /api/messages/:id/star`), pin (`POST /api/messages/:id/pin`), and message info (`GET /api/messages/:id/info`).
- **Conversation Actions**:
  - Pin (`POST /api/messages/conversations/:conversationId/pin`, persisted in `CommConversationMeta.pinnedBy` and sorted to top), mark unread (`POST /api/messages/conversations/:conversationId/unread`), mute (`POST /api/messages/conversations/:conversationId/mute`), and archive (`POST /api/messages/conversations/:conversationId/archive`).
- **Media, Clipboard Paste, Voice & Video**:
  - `backend-node/src/middleware/upload.ts` supports images, PDFs, Office docs (`.doc`, `.docx`, `.xls`, `.xlsx`, `.ppt`, `.pptx`), audio, and video (`.mp4`, `.mov`, `.mkv`, `.webm`) while blocking executables, scripts, HTML, and SVG.
  - `MessageComposer.tsx` supports drag-and-drop, clipboard image paste (`onPaste`), and voice recording with pause/resume (`handlePauseResumeRecording`) and preview playback speed (`1x / 1.5x / 2x`).
  - `Messages.tsx` supports full-screen image lightbox (`activeImageLightbox`), inline `<video>` playback, and voice note players with `1x / 1.5x / 2x` speed toggle and cross-player auto-pause (`pms:audio-play`).

## 4. Security & Multi-Organization Isolation
- `backend-node/src/routes/messageRoutes.ts` enforces `authenticateToken`, `resolveOrganization`, and `requireOrganization` on all communication endpoints.
- Direct-message participation is validated against `callerIds` (`id`, `uid`, `firebaseUid`, `email`) on message fetch, read/delivered acks, edit, delete, react, pin, and star; cross-organization access returns `403`.
- Uploaded attachments use authenticated access / short-lived HMAC signed URLs (`signUploadPath`), never reusable `?token=<jwt>` query strings.
