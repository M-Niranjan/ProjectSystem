# Deployment Guide

## 1. Environment Configuration
1. **Backend (`backend-node/.env`)**:
   - Set `NODE_ENV=production`.
   - Set a strong 64+ character `JWT_SECRET` (required in production; `getJwtSecret()` refuses to boot with insecure defaults).
   - Set `CORS_ALLOWED_ORIGINS` and `FRONTEND_URL` to your exact HTTPS frontend domain(s).
   - Set `ADMIN_PASSWORD` before first boot if provisioning initial admin accounts.
   - Configure `FIREBASE_SERVICE_ACCOUNT_PATH` or `FIREBASE_PROJECT_ID` / `FIREBASE_CLIENT_EMAIL` / `FIREBASE_PRIVATE_KEY`.
2. **Frontend (`frontend/.env`)**:
   - Set `VITE_API_BASE_URL` to your HTTPS backend origin (required for production & Capacitor Android builds).
   - Set `VITE_FIREBASE_*` client keys.

## 2. Build & Hosting
- **Frontend (Vercel)**: `vercel.json` builds `frontend/dist` and applies `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, and `Strict-Transport-Security` headers.
- **Backend (Persistent Node.js Host)**: Run `cd backend-node && npm run build && node dist/server.js` on a host that supports persistent WebSockets (Socket.IO) and persistent disk for `database.sqlite` / `uploads/` (or externalize DB/storage).
- **Firestore Rules**: Deploy `firestore.rules` via `firebase deploy --only firestore:rules`.
