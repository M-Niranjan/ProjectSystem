# System Architecture

## 1. High-Level Overview
- **Frontend (`frontend/`)**: React 19 + TypeScript SPA built with Vite 8 (`base: './'`) using `HashRouter`. State is managed via Zustand (`useAuthStore`, `useUIStore`, `useCommunicationStore`, `useCallStore`) and TanStack Query.
- **Primary Backend (`backend-node/`)**: Express 4 REST API + Socket.IO 4 real-time server running on a single Node.js HTTP server (`src/server.ts`, default port `8080`).
- **Database (`backend-node/database.sqlite`)**: SQLite via Sequelize 6 ORM with non-destructive column inspection at startup (`PRAGMA table_info` + `ALTER TABLE ... ADD COLUMN`).
- **Firebase Integration**: Firebase Auth (client & Admin SDK), Cloud Firestore (organization memberships, user profiles, task step submissions, WebRTC `/calls` signaling, AI chat), and Firebase Storage.
- **Mobile (`frontend/android/`)**: Capacitor 8 Android project wrapping `frontend/dist`.
- **Legacy Backend (`backend/`)**: Java Spring Boot application retained for reference parity.

## 2. Authentication & Authorization Flow
1. `Login.tsx` attempts Firebase Auth (`signInWithEmailPassword` / `signInWithGoogle`) → exchanges ID token at `POST /api/auth/firebase-login`, or falls back to `POST /api/auth/login` (bcrypt against SQLite `User`).
2. `backend-node/src/middleware/auth.ts` (`verifyAuthToken`) verifies either a backend JWT (signed with `getJwtSecret()`) or a Firebase ID token.
3. Organization context is resolved via `X-Organization-Id` header and `FirebaseAdminService.getUserOrgMemberships`, normalized to `ROLE_ADMIN`, `ROLE_MANAGER`, or `ROLE_EMPLOYEE`.

## 3. Real-Time Communication Architecture
- `GlobalCommunicationSyncProvider.tsx` initializes a global Socket.IO connection (`connectSocket`) across all authenticated routes.
- SQLite (`CommMessage`, `CommConversationMeta`, `UserPresence`) + Socket.IO (`socketService.ts`) is the sole authoritative engine for DM, Channel, and Team messaging.
- Delivery lifecycle: `pending` (client outbox) → `sent` (persisted in SQLite) → `delivered` (explicit recipient `acknowledgeMessageDelivered` via Socket.IO ack or `POST /api/messages/delivered`, or reconnect sweep `markUndeliveredMessagesForUser`) → `read` (recipient opens active visible conversation via `conversation:read` or `POST /api/messages/conversations/:id/read`).
