# Vercel Production Connectivity Fix Report

**Date:** 2026-12-18  
**Production URL:** `https://project-system-zjwq.vercel.app/`  
**Hosting Architecture:** Vercel Frontend + Vercel Node.js Serverless Functions + Firebase Auth/Firestore (No Railway, No Render)

---

## 1. Confirmed Root Causes
1. **`frontend/.env.production` contained placeholder `YOUR_BACKEND_DOMAIN`:**
   - `VITE_API_URL=https://YOUR_BACKEND_DOMAIN/api` and `VITE_SOCKET_URL=https://YOUR_BACKEND_DOMAIN` caused production builds to send API requests to an unresolved domain (`!error.response`), triggering `"DATA UNAVAILABLE — Unable to connect to the PMS server. Please check the connection and retry."` in `Dashboard.tsx` / `networkError.ts`.
2. **`vercel.json` deployed only `frontend/dist` with a catch-all SPA rewrite:**
   - Probing `https://project-system-zjwq.vercel.app/api/health` returned `200 text/html; charset=utf-8` (`<!doctype html>...`) because `rewrites` sent `/(.*)` to `/index.html` and no Vercel backend function was configured.
3. **`backend-node/src/server.ts` coupled Express app setup to local `httpServer.listen()` & local SQLite path:**
   - `server.ts` immediately bound a TCP port and opened `backend-node/database.sqlite` (read-only in Vercel Functions).
4. **Socket.IO on Vercel Serverless:**
   - Stateful WebSockets on `/socket.io` are not supported by stateless Vercel Functions; `socketService.ts` needed to skip `/socket.io` polling on `.vercel.app` deployments unless `VITE_SOCKET_URL` is explicitly configured, relying on REST + Firestore real-time listeners instead.

---

## 2. Exact Modified & Created Files
| File | Change Summary |
| :--- | :--- |
| [`backend-node/src/app.ts`](file:///n:/PMS/backend-node/src/app.ts) | Created standalone Express app + singleton `ensureInitialized()` (`connectDB`, `ensureCommunicationSchema`, non-destructive column check, `sequelize.sync`, `seedInitialAdmin`), `/api/health` with `runtime` field, and `/tmp/uploads` fallback when `VERCEL` is set. |
| [`backend-node/src/server.ts`](file:///n:/PMS/backend-node/src/server.ts) | Refactored local entrypoint to import `app` & `ensureInitialized()` from `./app`, start `DeletionJobService.resumePendingJobs()`, `http.createServer(app)`, `initSocketServer`, and `httpServer.listen(PORT, HOST)`. |
| [`backend-node/src/config/database.ts`](file:///n:/PMS/backend-node/src/config/database.ts) | Added `os.tmpdir()/database.sqlite` fallback when `VERCEL` is set and `SQLITE_STORAGE_PATH` is unset; avoids `process.exit(1)` inside Vercel serverless. |
| [`backend-node/src/config/firebaseAdmin.ts`](file:///n:/PMS/backend-node/src/config/firebaseAdmin.ts) | Added `FIREBASE_SERVICE_ACCOUNT_JSON` env parsing fallback alongside `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, and `FIREBASE_PRIVATE_KEY`; aligned default `projectId` fallback to `projectsystem-3ab95`. |
| [`backend-node/src/scripts/migrateSqliteToFirestore.ts`](file:///n:/PMS/backend-node/src/scripts/migrateSqliteToFirestore.ts) | Created idempotent, `--dry-run` default SQLite-to-Firestore migration script preserving IDs, detecting duplicate DM pairs without deleting messages, and stripping plaintext `password` fields. |
| [`backend-node/package.json`](file:///n:/PMS/backend-node/package.json) | Added `"migrate:firestore"` npm script. |
| [`api/index.ts`](file:///n:/PMS/api/index.ts) | Created Vercel Serverless Function entrypoint calling `await ensureInitialized()` and delegating to `app(req, res)`. |
| [`vercel.json`](file:///n:/PMS/vercel.json) | Configured `buildCommand` for both `backend-node` and `frontend`, `functions["api/index.ts"]` (`maxDuration: 60`, `includeFiles: "backend-node/dist/**"`), and ordered rewrites (`/api/(.*)` and `/uploads/(.*)` -> `/api/index`, SPA fallback -> `/index.html`). |
| [`frontend/.env.production`](file:///n:/PMS/frontend/.env.production) | Replaced `YOUR_BACKEND_DOMAIN` placeholder with `VITE_API_URL=/api`. |
| [`frontend/src/config/network.ts`](file:///n:/PMS/frontend/src/config/network.ts) | Preserved same-origin relative paths (`/api`) directly in `resolveNetworkUrl`. |
| [`frontend/src/services/socketService.ts`](file:///n:/PMS/frontend/src/services/socketService.ts) | Skipped `/socket.io` polling on `.vercel.app` production deployments when `VITE_SOCKET_URL` is unset. |
| [`frontend/src/utils/networkError.ts`](file:///n:/PMS/frontend/src/utils/networkError.ts) | Added explicit HTTP `500` server/initialization error message distinct from network failure (`!error.response`). |

---

## 3. SQLite-to-Firestore Migration Plan
1. **Verified Backup:** `backend-node/database.sqlite.pre_migration.bak` (`581632` bytes) is preserved on disk.
2. **Dry-Run Verification (`node dist/scripts/migrateSqliteToFirestore.js --dry-run`):** `PASSED`
   - `users`: `30`, `projects`: `5`, `tasks`: `9`, `comm_conversations`: `3`, `comm_messages`: `6`, `notifications`: `55`, `attachments`: `2`, `activity_logs`: `4`
   - `duplicateDmPairsDetected`: `[]`
   - `writtenDocs`: `0`
3. **Production Apply Command (when ready with production Firebase Admin env vars):**
   ```bash
   cd backend-node
   npm run migrate:firestore -- --apply
   ```

---

## 4. Required Vercel Dashboard Settings & Environment Variables
- **Root Directory:** `.` (repository root, so both `api/index.ts`, `backend-node/`, and `frontend/` are included).
- **Framework Preset:** `Other` (uses `vercel.json` `buildCommand` and `outputDirectory: frontend/dist`).
- **Required Server Environment Variables (Vercel Project Settings -> Environment Variables — NEVER prefix with `VITE_`):**
  - `JWT_SECRET` — strong random 32+ char secret (must match across cold starts).
  - `FIREBASE_PROJECT_ID` — `projectsystem-3ab95` (or active Firebase project ID matching `VITE_FIREBASE_PROJECT_ID`).
  - `FIREBASE_CLIENT_EMAIL` — Firebase service account `client_email`.
  - `FIREBASE_PRIVATE_KEY` — Firebase service account `private_key` (with `\n` newlines).
  - *(Alternative)* `FIREBASE_SERVICE_ACCOUNT_JSON` — full service account JSON string.
  - `EMAIL_USER` / `EMAIL_PASS` — Gmail SMTP credentials for OTP and notification alerts.
  - `ALLOWED_ORIGINS` — `https://project-system-zjwq.vercel.app`
- **Frontend Environment Variables (optional override; `.env.production` already defaults to `/api`):**
  - `VITE_API_URL=/api`
  - `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`

---

## 5. Build & Verification Results
| Check | Status | Details |
| :--- | :--- | :--- |
| `cd backend-node; npm run build` (`tsc`) | `PASSED` | Exited with code `0` |
| `cd frontend; npm run build` (`tsc -b && vite build`) | `PASSED` | Exited with code `0`; `YOUR_BACKEND_DOMAIN` absent from `frontend/dist/assets/*.js` |
| Vercel Serverless Wrapper Simulation (`VERCEL=1`) | `PASSED` | `/api/health` -> `200 {"status":"ok","runtime":"vercel-serverless"}`; `/api/projects` (unauth) -> `401` |
| `node dist/scripts/migrateSqliteToFirestore.js --dry-run` | `PASSED` | All 8 collections counted; `writtenDocs: 0` |
| `test-communication-runtime.mjs` | `PASSED` | Exit `0` |
| `test-unread-sync-e2e.mjs` | `PASSED` | Exit `0` |
| `test-presence-auth.mjs` | `PASSED` | Exit `0` |
| `test-multi-org-security.mjs` | `PASSED` | Exit `0` |
| `test-data-integrity.mjs` | `PASSED` | Exit `0` |
| `test-notification-sync.mjs` | `PASSED` | Exit `0` |
| Live Vercel Deployment (`https://project-system-zjwq.vercel.app/`) | `NOT VERIFIED` | `vercel` CLI is not installed locally; changes must be pushed/deployed to Vercel and configured with the production env vars above, then re-probed. |

---

## 6. Remaining Blockers Before Live Production Sign-Off
1. **Deploy to Vercel & Set Env Vars:** Push to GitHub (or run `vercel --prod` after installing Vercel CLI) and configure `JWT_SECRET`, `FIREBASE_*`, `EMAIL_*`, and `ALLOWED_ORIGINS` in the Vercel dashboard.
2. **Firebase Project ID Alignment:** `.firebaserc` points to `projectsystem-3ab95`, whereas local `.env` files currently use `project-m-s-6db6b`. Ensure Vercel `FIREBASE_*` and `VITE_FIREBASE_*` point to the same intended Firebase project.
3. **Live Production E2E Pass:** After deploying, verify `https://project-system-zjwq.vercel.app/api/health` returns `200 application/json` (`{"status":"ok","runtime":"vercel-serverless",...}`) and test Admin/Team Lead/Employee logins, project/task flows, uploads, and Android/Windows browsers.
