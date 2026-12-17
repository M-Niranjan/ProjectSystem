# PMS Communication & Notification Sync — Test Report

**Date**: 2026-12-17  
**Environment**: Windows local Node.js + SQLite + Socket.IO test environment (offline sandbox, no external Firebase/SMTP network).

## 1. Build & Test Results

| Check | Command | Status | Observed Result |
|---|---|---|---|
| Backend TypeScript Build | `cd backend-node; npm run build` | **PASSED** | `tsc` exited 0 |
| Frontend TypeScript & Vite Build | `cd frontend; npm run build` | **PASSED** | `tsc -b && vite build` exited 0 (`3085 modules`, `1.11s`) |
| Communication Runtime E2E | `cd backend-node; node test-communication-runtime.mjs` | **PASSED** | REST DM + `clientTempId` idempotency, `socket.io-client` connect, `SENT -> DELIVERED -> READ` (including sender-read block), edit/react/star/pin, cursor pagination (`X-Has-More` + `before`), conversation pin/unread/mute/archive, `delete?mode=me` & `mode=everyone`, deleted-sender history (`200`), cross-org (`403`) |
| Multi-Org Security & Upload E2E | `cd backend-node; node test-multi-org-security.mjs` | **PASSED** | Cross-org spoofing `403`, 13 IDOR endpoints `403`, audit log forgery `403`, file upload signature validation & signed URLs + `?token=` rejection, session revocation |
| Presence vs Activation Auth E2E | `cd backend-node; node test-presence-auth.mjs` | **PASSED** | Active offline admin `200`; `active=false` `403`; `status=deactivated` `403` |
| Data Integrity E2E | `cd backend-node; node test-data-integrity.mjs` | **PASSED** | Empty org zeros, task score calculations, multi-org isolation, 401 on invalid token |
| Member Deletion E2E | `cd backend-node; node test-delete-member-e2e.mjs` | **PASSED** | Role/org/self-deletion guards, correlation timings, project/task preservation, bulk `207` |
| Live Firebase Emulator / Firestore Rules / SMTP / Android Device UI | N/A | **NOT VERIFIED** | Blocked in offline sandbox without network access to Firebase Emulator / `smtp.gmail.com` or physical Android device |
