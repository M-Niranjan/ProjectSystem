# PMS — Android Network Connectivity & API Synchronization Fix Report

**Date**: 2026-12-17  
**Environment**: Windows local Node.js + SQLite + Socket.IO test environment (offline sandbox).

## 1. Confirmed Root Causes
1. **Fragmented API & Socket.IO URL Resolution (`api.ts`, `socketService.ts`)**:
   - `api.ts` and `socketService.ts` maintained separate URL resolution logic. On native Capacitor Android builds without an explicit production HTTPS `VITE_API_BASE_URL`, `api.ts` could fall back to `''` or `http://localhost:8080` (which resolves to the Android device itself, failing with `ECONNREFUSED`), while `frontend/.env` contained a hardcoded LAN IP (`http://192.168.29.230:8080`).
2. **Android Cleartext Policy Blocking LAN HTTP in Debug Builds**:
   - `frontend/android/app/src/main/res/xml/network_security_config.xml` blocked all non-loopback HTTP traffic globally (`cleartextTrafficPermitted="false"`), which is correct for release APKs but lacked a debug-only `src/debug/res/xml/network_security_config.xml` override for local LAN development testing.
3. **Generic Network Error Messages & Unbounded Socket Reconnection**:
   - `AdminViews.tsx` and Axios interceptors exposed a hardcoded `http://192.168.29.230:8080` error string on network failure.
   - `socketService.ts` used `reconnectionAttempts: Infinity`, risking battery drain when the backend is unreachable or misconfigured.

## 2. Modified & Created Files
- `frontend/src/services/networkConfig.ts` *(new)* — Centralized `resolveApiBaseUrl()`, `resolveSocketUrl()`, `validateApiConfiguration()`, and `classifyNetworkError()` distinguishing `NO_INTERNET`, `INVALID_CONFIG`, `CLEARTEXT_BLOCKED`, `TLS_ERROR`, `TIMEOUT`, `AUTH_ERROR`, `PERMISSION_DENIED`, and `BACKEND_UNAVAILABLE`.
- `frontend/src/services/api.ts` — Routed `getApiBaseUrl()` and request/response interceptors through `networkConfig.ts` (`validateApiConfiguration()` + `error.classifiedError`).
- `frontend/src/services/socketService.ts` — Aligned `resolveSocketServerUrl()` with `resolveSocketUrl()`, added `validateApiConfiguration()` guard before connecting, bounded `reconnectionAttempts: 12` with exponential backoff (`1500ms`–`15000ms`) + jitter, and added an `online` recovery listener.
- `frontend/src/pages/AdminViews.tsx` — Replaced the hardcoded `http://192.168.29.230:8080` error string with `classifyNetworkError(err).userMessage`.
- `frontend/android/app/src/debug/res/xml/network_security_config.xml` *(new)* — Added debug-only cleartext network security config while keeping `src/main/res/xml/network_security_config.xml` (`cleartextTrafficPermitted="false"`) and `AndroidManifest.xml` (`usesCleartextTraffic="false"`) locked down for release APKs.

## 3. Configuration Requirements
- **Production Android APK / Web**: Set `VITE_API_BASE_URL=https://<your-production-api-domain>` before running `npm run build` / `npx cap sync android`.
- **Local Android Debug Testing**: Use `npm run build` with a debug APK (`src/debug/res/xml/network_security_config.xml`) or set `custom_api_base_url` in dev mode.

## 4. Build & Test Results
| Check | Command | Status | Observed Result |
|---|---|---|---|
| Backend TypeScript Build | `cd backend-node; npm run build` | **PASSED** | `tsc` exited 0 |
| Frontend TypeScript & Vite Build | `cd frontend; npm run build` | **PASSED** | `tsc -b && vite build` exited 0 (`3086 modules`, `1.12s`) |
| Communication Runtime E2E | `cd backend-node; node test-communication-runtime.mjs` | **PASSED** | REST DM, `socket.io-client` connect, `SENT -> DELIVERED -> READ`, pagination, mute/clear, cross-org `403` |
| Unread Sync E2E | `cd backend-node; node test-unread-sync-e2e.mjs` | **PASSED** | Multi-user unread totals, deduplication, notification independence |
| Multi-Org Security & Upload E2E | `cd backend-node; node test-multi-org-security.mjs` | **PASSED** | Cross-org spoofing `403`, 13 IDOR endpoints `403`, upload signature & signed URLs |
| Presence vs Activation Auth E2E | `cd backend-node; node test-presence-auth.mjs` | **PASSED** | Active offline admin `200`; `active=false` `403`; `status=deactivated` `403` |
| Physical Android Device / APK / Mobile Data / Production HTTPS | N/A | **NOT VERIFIED** | Blocked in offline Windows sandbox without physical Android device or live production HTTPS server |
