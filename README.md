# Project Management System (PMS)

Enterprise Project Management System with multi-organization workspaces, role-based dashboards, task & step-verification workflows, real-time WhatsApp-style communication, WebRTC calls, OTP password reset, and Android APK support.

## Technology Stack
- **Frontend (`frontend/`)**: React 19, TypeScript, Vite 8, Tailwind CSS v4, Zustand, TanStack Query, Axios, Socket.IO Client, Firebase Web SDK v12, Capacitor 8 (`android/`).
- **Backend (`backend-node/`)**: Node.js, Express 4, TypeScript 5, Socket.IO 4, Sequelize 6 + SQLite3, JWT, Nodemailer, Multer, PDFKit, Firebase Admin SDK 14.
- **Legacy Backend (`backend/`)**: Java Spring Boot reference implementation.

## Quick Start
1. **Configure Environment**:
   - Copy `backend-node/.env.example` → `backend-node/.env` (set `JWT_SECRET`, `ADMIN_PASSWORD`, `CORS_ALLOWED_ORIGINS`, `EMAIL_USER`, `EMAIL_PASS`, and Firebase Admin credentials).
   - Copy `frontend/.env.example` → `frontend/.env` (set `VITE_API_BASE_URL` and `VITE_FIREBASE_*`).
2. **Install & Build**:
   - `npm run build:backend` (runs `tsc` in `backend-node/`)
   - `npm run build:frontend` (runs `tsc -b && vite build` in `frontend/`)
3. **Run Development Servers**:
   - `npm run dev` (starts `backend-node` on port `8080` and `frontend` Vite dev server on port `5174` concurrently).

## Governance & Documentation
- **AI Agent Rule Book**: [AGENTS.md](file:///n:/PMS/AGENTS.md)
- **Security Policy**: [SECURITY.md](file:///n:/PMS/SECURITY.md)
- **Changelog**: [CHANGELOG.md](file:///n:/PMS/CHANGELOG.md)
- **Architecture & Guides**: [docs/ARCHITECTURE.md](file:///n:/PMS/docs/ARCHITECTURE.md), [docs/MODULES.md](file:///n:/PMS/docs/MODULES.md), [docs/API_DOCUMENTATION.md](file:///n:/PMS/docs/API_DOCUMENTATION.md), [docs/DATABASE_SCHEMA.md](file:///n:/PMS/docs/DATABASE_SCHEMA.md), [docs/FIREBASE_SETUP.md](file:///n:/PMS/docs/FIREBASE_SETUP.md), [docs/TESTING_GUIDE.md](file:///n:/PMS/docs/TESTING_GUIDE.md), [docs/DEPLOYMENT_GUIDE.md](file:///n:/PMS/docs/DEPLOYMENT_GUIDE.md), [docs/ANDROID_GUIDE.md](file:///n:/PMS/docs/ANDROID_GUIDE.md), [docs/KNOWN_ISSUES.md](file:///n:/PMS/docs/KNOWN_ISSUES.md).
