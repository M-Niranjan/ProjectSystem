# Database Schema

## 1. SQLite Models (`backend-node/src/models/`)
| Model | Table | Key Columns & Relationships |
|---|---|---|
| `User` | `users` | `id` (PK), `email` (unique), `password` (bcrypt), `name`, `role` (`ROLE_ADMIN`/`ROLE_MANAGER`/`ROLE_EMPLOYEE`), `status`, `designation`, `department`, `experience`, `skills`, `gender`, `profilePhoto`, `phone`, `githubUrl`, `portfolioUrl`, `bio`, `education`, `resumeBase64`, `resumeFileName`, `preferences` (JSON string) |
| `PasswordResetOtp` | `password_reset_otps` | `id` (PK), `email` (indexed), `otpHash` (SHA-256), `expiresAt`, `lastSentAt`, `attempts`, `usedAt` |
| `Project` | `projects` | `id` (PK), `name`, `description`, `status`, `organizationId`, `ownerId` (FK → `User`), `members` (`project_members`) |
| `Task` | `tasks` | `id` (PK), `title`, `description`, `status`, `priority`, `projectId` (FK → `Project`), `assigneeId`, `reviewerId`, `creatorId` (FKs → `User`), `parentTaskId` (self-FK), `dependencies` (`task_dependencies`) |
| `Comment` | `comments` | `id` (PK), `content`, `taskId` (FK → `Task`), `userId` (FK → `User`) |
| `Attachment` | `attachments` | `id` (PK), `fileName`, `fileUrl`, `fileType`, `fileSize`, `taskId`, `projectId`, `uploadedById` |
| `ActivityLog` | `activity_logs` | `id` (PK), `action`, `details`, `userId`, `projectId`, `taskId` |
| `Notification` | `notifications` | `id` (PK), `recipientId` (FK → `User`), `type`, `title`, `message`, `isRead` |
| `DirectMessage` / `ChatMessage` | `direct_messages`, `chat_messages` | Legacy message tables |
| `CommMessage` | `comm_messages` | `id` (`msg_...`), `clientTempId`, `conversationId`, `organizationId`, `conversationType` (`dm`/`channel`/`team`), `senderId`, `recipientId`, `participantIds`, `content`, `status` (`sent`/`delivered`/`read`), `sentAt`, `deliveredAt`, `readAt`, `deliveredTo`, `readBy`, `reactions`, `isEdited`, `isDeleted`, `deletedFor`, `isPinned`, `starredBy` |
| `CommConversationMeta` | `comm_conversations` | `conversationId` (PK), `organizationId`, `type`, `title`, `participantIds`, `lastMessageId`, `lastMessageText`, `lastMessageAt`, `lastSenderId`, `lastMessageStatus`, `unreadCounts`, `mutedBy`, `archivedBy` |
| `UserPresence` | `user_presence` | `userId` (PK), `sqlUserId`, `organizationId`, `isOnline`, `status`, `lastSeen`, `lastHeartbeatAt` |

## 2. Cloud Firestore Collections (`firestore.rules`)
- `users/{userId}`, `organizations/{orgId}`, `organizationMembers/{memberId}`, `team_invitations/{invId}`, `notifications/{notifId}`, `userDevices/{deviceId}`, `audit_logs/{logId}`, `conversations/{convId}`, `messages/{messageId}` (AI Assistant / legacy), `typing/{typingId}`, `taskSubmissions/{subId}`, `calls/{callId}` (+ `offerCandidates`/`answerCandidates` subcollections).
