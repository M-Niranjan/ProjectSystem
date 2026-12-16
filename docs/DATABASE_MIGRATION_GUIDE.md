# Database Migration Guide

## 1. Current Schema & Non-Destructive Sync
- The Node.js backend uses Sequelize (`sequelize.sync()`) paired with non-destructive column inspection (`PRAGMA table_info` + `ALTER TABLE ... ADD COLUMN`) in `backend-node/src/server.ts`.
- Existing SQLite records in `backend-node/database.sqlite` are preserved without dropping tables or truncating data.

## 2. Communication Tables
- `comm_messages` (`CommMessage`): Stores `id`, `clientTempId`, `conversationId`, `organizationId`, `conversationType`, `senderId`, `recipientId`, `participantIds`, `status` (`sent` | `delivered` | `read`), `sentAt`, `deliveredAt`, `readAt`, `deliveredTo`, `readBy`, `reactions`, `isEdited`, `isDeleted`, `deletedFor`, `isPinned`, `starredBy`.
- `comm_conversations` (`CommConversationMeta`): Stores `conversationId`, `organizationId`, `type`, `participantIds`, `lastMessageId`, `lastMessageText`, `lastMessageAt`, `lastSenderId`, `lastMessageStatus`, `unreadCounts`, `mutedBy`, `archivedBy`.
- `user_presence` (`UserPresence`): Stores `userId`, `sqlUserId`, `organizationId`, `isOnline`, `status`, `lastSeen`, `lastHeartbeatAt`.

## 3. Safe Backup & Upgrade Steps
1. Stop the backend server before backing up `backend-node/database.sqlite`.
2. Copy `backend-node/database.sqlite` to a timestamped backup file.
3. Start the updated backend (`npm run dev` or `node dist/server.js`); missing columns are added non-destructively.
4. To roll back, stop the server and restore the backup `.sqlite` file.
