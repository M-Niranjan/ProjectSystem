# PMS — Mobile Network Error Repair Report

**Date**: 2026-12-17  
**Environment**: Windows local Node.js + SQLite + Socket.IO test environment (offline sandbox).

## 1. Confirmed Root Cause
- **Failing Configuration**: `frontend/.env` previously set `VITE_API_BASE_URL=http://192.168.29.230:8080`, which caused Android Chrome (where `window.location.hostname !== 'localhost'`) and production builds to route REST (`/api/reports/analytics`, `/api/teams`, `/api/tasks`, `/api/messages/*`) and Socket.IO requests directly to an unreachable private IP (`http://192.168.29.230:8080`) instead of the same-origin Vite proxy (`/api`) or a deployed HTTPS backend.
- **Secondary Issues**:
  - `frontend/vite.config.ts` targeted `http://localhost:8080` instead of `http://127.0.0.1:8080` (risking IPv6 `::1` vs IPv4 `ECONNREFUSED` on Windows) and lacked `strictPort: true`.
  - `frontend/src/pages/Dashboard.tsx` displayed raw Axios error strings (`Network Error`) without retry debouncing or a standardized error helper (`getNetworkErrorMessage`).

## 2. Modified & Created Files
- `frontend/src/config/network.ts` *(new)* — Centralized `API_BASE_URL`, `SOCKET_BASE_URL`, and `NETWORK_CONFIG` with URL validation (rejecting non-HTTP/HTTPS protocols, embedded credentials/search/hash, and non-HTTPS production cross-origin URLs).
- `frontend/src/utils/networkError.ts` *(new)* — `getNetworkErrorMessage(error)` distinguishing offline, `401`, `403`, `502/503/504`, `ECONNABORTED/ETIMEDOUT`, and unreachable backend errors without exposing stack traces or credentials.
- `frontend/.env.development`, `frontend/.env`, `frontend/.env.production` — Configured `VITE_API_URL=/api` and `VITE_SOCKET_URL=` for local Vite dev proxy, removed the hardcoded `http://192.168.29.230:8080` address, and added production HTTPS template in `.env.production`.
- `frontend/src/services/api.ts` — Wired `NETWORK_CONFIG.apiUrl`, `NETWORK_CONFIG.timeout`, `Accept: application/json`, untrusted external origin blocking, and automatic `/api` prefix normalization.
- `frontend/src/services/socketService.ts` — Wired `SOCKET_BASE_URL` with `autoConnect: false`, `transports: ['polling', 'websocket']`, `reconnectionAttempts: 8`, `reconnectionDelay: 1000`, `reconnectionDelayMax: 15000`, `randomizationFactor: 0.5`, `timeout: 15000`, and controlled `socket.connect()`.
- `frontend/vite.config.ts` — Configured `host: '0.0.0.0'`, `port: 5174`, `strictPort: true`, and `/api`, `/uploads`, `/socket.io` proxy targets to `http://127.0.0.1:8080`.
- `frontend/src/pages/Dashboard.tsx` — Integrated `getNetworkErrorMessage(err)`, `isRetrying` duplicate-request guard, and `Data unavailable` + `Retry` banner.
- `backend-node/src/server.ts` & `backend-node/src/config/cors.ts` — Added `PORT` range validation (`1..65535`), configurable `HOST` (`process.env.HOST || '127.0.0.1'`), `Cache-Control: no-store` on `/api/health`, `ALLOWED_ORIGINS` support, and `PATCH` + `maxAge: 600` in CORS.

## 3. Build & Test Results
| Check | Command | Status | Observed Result |
|---|---|---|---|
| Backend TypeScript Build | `cd backend-node; npm run build` | **PASSED** | `tsc` exited 0 |
| Frontend TypeScript & Vite Build | `cd frontend; npm run build` | **PASSED** | `tsc -b && vite build` exited 0 (`3088 modules`) |
| Communication Runtime E2E | `cd backend-node; node test-communication-runtime.mjs` | **PASSED** | REST DM, Socket.IO connect, `SENT -> DELIVERED -> READ`, pagination, mute/clear, cross-org `403` |
| Unread Sync E2E | `cd backend-node; node test-unread-sync-e2e.mjs` | **PASSED** | Multi-user unread totals, deduplication, notification independence |
| Multi-Org Security E2E | `cd backend-node; node test-multi-org-security.mjs` | **PASSED** | Cross-org spoofing `403`, 13 IDOR endpoints `403`, upload validation |
| Data Integrity E2E | `cd backend-node; node test-data-integrity.mjs` | **PASSED** | Empty org zeros, task score calculations, 401 on invalid token |
| Android Chrome (Same Wi-Fi / Mobile Data / Deployed HTTPS Backend) | N/A | **NOT VERIFIED** | Requires live deployed HTTPS backend (`VITE_API_URL=https://...`) and physical Android Chrome test outside offline sandbox |

## 4. Infrastructure & Deployment Requirement
- A long-running Node.js + Express + Socket.IO host with persistent SQLite storage (or managed DB) and HTTPS/WSS termination is required for mobile data connectivity. Update `frontend/.env.production` with the deployed HTTPS domain before deploying the production frontend.
