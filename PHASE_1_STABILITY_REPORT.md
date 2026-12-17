# Phase 1 — Communication System Stabilization Report

**Date**: 2026-12-17  
**Scope**: Backend startup & connectivity, authentication & Firebase identity, `Messages.tsx` crash remediation, Firestore listener permissions, WebSocket/Socket.IO routing, employee deletion integrity, and performance/security verification.

---

## 1. Confirmed Root Causes

| # | Area | Confirmed Root Cause |
|---|---|---|
| 1 | **`Messages.tsx` Crash (`4321:34`, `4322:50`)** | `filteredMessages.map()` accessed `msg.sender.id` and `msg.sender.name` directly (plus `msg.sender.name` at lines `4403`, `4661`), throwing `TypeError: Cannot read properties of undefined (reading 'id')` on messages with missing/deleted `sender` objects or Firestore-shaped payloads. |
| 2 | **Firestore Permission Errors (`Messages.tsx:1108`, `GlobalCommunicationSyncProvider.tsx:484`, `569` + `792`, `1345`, `1622`)** | All six Firestore `onSnapshot` listeners (`users`, `conversations`, `typing`, `messages` delivery acks, `conversations` unread backup, AI `messages`) attached without verifying `firebaseAuth.currentUser` readiness, and used `where('organizationId', 'in', [..., 'default-org'])` / `where('receiverId', 'in', ...)` / missing `organizationId` filters that violate `firestore.rules`. |
| 3 | **WebSocket `ws://192.168.29.230:8080/socket.io/` (`ERR_CONNECTION_TIMED_OUT`)** | `socketService.ts` evaluated `VITE_API_BASE_URL` (`http://192.168.29.230:8080` in `frontend/.env`) before checking `window.location.hostname === 'localhost'`, bypassing Vite's proxy, and `vite.config.ts` lacked a `/socket.io` (`ws: true`) proxy entry. |
| 4 | **Backend `EADDRINUSE` Startup Handling** | `httpServer.listen()` in `server.ts` lacked an `'error'` listener for `EADDRINUSE`, causing an unhandled `EventEmitter` exception on duplicate backend instances. |
| 5 | **Presence vs Account Activation & Plaintext Passwords** | `auth.ts` rejected `profile.status !== 'active'` even when `status` was chat presence (`offline`) and `active: true`; `AdminViews.tsx` spread `payload.password` into `upsertFirestoreUserDoc`. |

---

## 2. Modified Files & Implemented Corrections

- **[Messages.tsx](file:///n:/PMS/frontend/src/pages/Messages.tsx)**:
  - Guarded `filteredMessages.filter(Boolean).map(...)` with safe sender ID/name resolution (`msg?.sender?.id ?? (msg as any)?.senderId ?? ''` and `msg?.sender?.name || (msg as any)?.senderName || 'Deleted User'`) and verified ID-based ownership checks instead of display-name matching.
  - Gated all Firestore `onSnapshot` listeners (`users`, `conversations`, `typing`, AI `messages`) behind `firebaseAuth?.currentUser?.uid` readiness and added `where('organizationId', '==', orgId)` + `where('participants', 'array-contains', fbUid)`.
- **[GlobalCommunicationSyncProvider.tsx](file:///n:/PMS/frontend/src/components/communication/GlobalCommunicationSyncProvider.tsx)**:
  - Tracked Firebase Auth readiness via `onAuthStateChanged(firebaseAuth, ...)` (`fbAuthUid`).
  - Gated both the delivery acknowledgment listener (`messages`) and unread counter backup listener (`conversations`) behind `fbAuthUid && orgId && token`, scoped strictly to `organizationId == orgId` and `receiverId == fbAuthUid` / `participants array-contains fbAuthUid`.
- **[socketService.ts](file:///n:/PMS/frontend/src/services/socketService.ts)** & **[vite.config.ts](file:///n:/PMS/frontend/vite.config.ts)**:
  - Added `'/socket.io': { target: 'http://localhost:8080', changeOrigin: true, ws: true }` to `vite.config.ts`.
  - Updated `resolveSocketServerUrl()` to route browser `localhost`/`127.0.0.1` traffic through `window.location.origin` (Vite WS proxy) before reading `VITE_API_BASE_URL`, preserving `VITE_API_BASE_URL` for Capacitor/production builds.
- **[server.ts](file:///n:/PMS/backend-node/src/server.ts)**:
  - Added explicit `httpServer.on('error', ...)` handler for `EADDRINUSE` clean exit with clear diagnostics.
- **[auth.ts](file:///n:/PMS/backend-node/src/middleware/auth.ts)**, **[firebaseAdmin.ts](file:///n:/PMS/backend-node/src/config/firebaseAdmin.ts)**, **[firebase.ts](file:///n:/PMS/frontend/src/services/firebase.ts)**, **[AdminViews.tsx](file:///n:/PMS/frontend/src/pages/AdminViews.tsx)**, **[teamController.ts](file:///n:/PMS/backend-node/src/controllers/teamController.ts)**, **[scrubFirestorePasswords.ts](file:///n:/PMS/backend-node/src/scripts/scrubFirestorePasswords.ts)**:
  - Separated online/offline presence from `active === false` / `BLOCKED_ACCOUNT_STATUSES`, stripped plaintext passwords from all Firestore writes and member API responses, and implemented durable `DeletionJob` + `202 Accepted` employee deletion.

---

## 3. Security & Performance Improvements

- **Security**: Eliminated unauthenticated/over-broad Firestore queries without weakening `firestore.rules`; enforced strict `organizationId` and `participants` scoping on Socket.IO and Firestore; removed plaintext password leakage in Firestore user creation; preserved `tokenVersion` session revocation and deleted-user JWT rejection (`401`).
- **Performance**: Eliminated redundant sequential Firebase lookups during deletion (61ms–136ms local pipeline with `3.5s` parallel lookup bound); eliminated failed/retrying Firestore listener loops when using SQLite JWT auth; routed local WebSockets cleanly through Vite's WS proxy with exponential reconnection backoff.

---

## 4. Actual Runtime Test Results

| Check | Status | Observed Details |
|---|---|---|
| Frontend Build (`cd frontend; npm run build`) | **PASSED** | `tsc -b && vite build` exited with code `0` (`718ms`). |
| Backend Build (`cd backend-node; npm run build`) | **PASSED** | `tsc` exited with code `0`. |
| Communication Runtime Suite (`node test-communication-runtime.mjs`) | **PASSED** | Verified DM send (`POST /api/messages/send`), live `socket.io-client` WebSocket connect, conversation fetch (`200`), deleted-sender historical message preservation (`200`), and cross-org rejection (`403`). |
| Presence vs Activation Auth Suite (`node test-presence-auth.mjs`) | **PASSED** | Verified `{ active: true, status: 'offline', isOnline: false }` admin passes auth, while `active: false` and `status: 'deactivated'` are rejected (`403`). |
| Employee Deletion E2E Suite (`node test-delete-member-e2e.mjs`) | **PASSED** | Verified active/inactive employee & Team Leader deletion, project/task history preservation, idempotent retry (`200`), bulk partial (`207`), and role/org/self protections. |
| Data Integrity & Multi-Org Security Suites (`test-data-integrity.mjs`, `test-multi-org-security.mjs`) | **PASSED** | All assertions passed after final edits. |
| Firebase Emulator Security Rules Test | **NOT VERIFIED / BLOCKED** | `firebase` CLI is not installed locally and offline sandbox blocks emulator download. |
| Live Browser & Android Device Runtime | **NOT VERIFIED** | Requires running `npm run dev` (Windows) and Capacitor Android runtime outside the offline sandbox. |

---

## 5. Remaining Blockers Before Phase 2

1. **Firebase Emulator & Live Rules Verification**: Install `firebase-tools` in an online environment and run `firebase emulators:exec` against `firestore.rules`.
2. **Live Firestore Scrub Migration**: Run `cd backend-node; npx ts-node src/scripts/scrubFirestorePasswords.ts` against the live Firebase project to scrub any legacy plaintext `password` fields and separate legacy `'online'`/`'offline'` strings into `presenceStatus`.
3. **Interactive Browser & Android Verification**: Start `npm run dev` from the repository root (`localhost:5174` + `localhost:8080`) and verify live browser console (`0` permission errors, `0` WS timeouts) and Android APK connectivity.
