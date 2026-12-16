# Architecture Report

## 1. System Topology
- **Client (`frontend/`)**: React 19 SPA bundled by Vite 8 (`base: './'`), using `HashRouter` for web and Capacitor Android WebView compatibility.
- **API & Real-Time Server (`backend-node/`)**: Express REST API (`/api/*`) + Socket.IO server (`initSocketServer`) running on a unified Node.js HTTP server (`server.ts`).
- **Persistence**:
  - **SQLite (`backend-node/database.sqlite` via Sequelize)**: Authoritative store for `Users`, `Projects`, `Tasks`, `Attachments`, `CommMessage`, `CommConversationMeta`, and `UserPresence`.
  - **Firebase Auth & Firestore**: Identity provider (optional alongside local JWT auth), organization memberships, task step submissions, and WebRTC call signaling.

## 2. Key Architectural Improvements
- **Centralized Security Modules (`backend-node/src/`)**:
  - `config/secrets.ts` (`getJwtSecret`)
  - `config/cors.ts` (`isOriginAllowed`)
  - `middleware/security.ts` (`securityHeaders`, `createRateLimiter`)
- **Single-Source Communication Pipeline**:
  - SQLite + Socket.IO is the sole authoritative pipeline for DM, Channel, and Team messaging (`Messages.tsx`), eliminating dual-write ID conflicts with Firestore.
  - Global `GlobalCommunicationSyncProvider` maintains presence, unread counts, and guaranteed `acknowledgeMessageDelivered` (`Socket.IO ack` + `POST /api/messages/delivered` fallback).
