> **MANDATORY INSTRUCTION FOR ALL AI CODING AGENTS:**
> Before performing any analysis, code modification, feature implementation, bug fix, dependency update, database operation, or deployment, read this entire AGENTS.md file and all relevant project documentation. Understand the existing architecture and follow every applicable project rule.

# Project Management System (PMS) — Master AI Agent Rule Book

## 1. Project Overview & Tech Stack
- **Purpose**: Enterprise Project Management System supporting multi-organization workspaces, role-based dashboards (`ROLE_ADMIN`, `ROLE_MANAGER` / Team Lead, `ROLE_EMPLOYEE`), projects, tasks, step-by-step PDF evidence verification, Kanban boards, time tracking, team workload tracking, documents, real-time WhatsApp-style messaging, WebRTC calls, and Android APK packaging.
- **Frontend (`frontend/`)**: React 19, TypeScript (~6.0), Vite 8 (`base: './'`), React Router v7 (`HashRouter`), Zustand (`useAuthStore`, `useUIStore`, `useCommunicationStore`, `useCallStore`), TanStack Query, Tailwind CSS v4, Framer Motion, Axios, Socket.IO Client, Firebase Web SDK v12, Capacitor 8 (`android/`).
- **Primary Backend (`backend-node/`)**: Node.js, Express 4, TypeScript 5, Socket.IO 4, Sequelize 6 + SQLite3 (`database.sqlite`), `jsonwebtoken`, `bcryptjs`, `nodemailer`, `multer`, `pdfkit`, Firebase Admin SDK 14.
- **Legacy Backend (`backend/`)**: Java Spring Boot reference directory (do not remove without explicit approval and parity verification).
- **Firebase**: `firestore.rules`, `.firebaserc` (authoritative production project ID: `project-m-s-6db6b`).

## 2. Repository Structure
- `frontend/src/pages/` — 24 route pages (`Login`, `Dashboard`, `Messages`, `Tasks`, `Projects`, `Boards`, `Calendar`, `Timeline`, `Teams`, `TeamWorkTracking`, `StepVerificationDashboard`, `TaskReviews`, `Documents`, `Reports`, `WorkspaceActivity`, `EmployeeWorkProfilePage`, `MyPerformance`, `Profile`, `Settings`, `AdminViews`, `OrgSelector`, `RegisterOrganization`, `AcceptInvitation`, `ResetPassword`).
- `frontend/src/components/` — Shell (`Sidebar`, `Navbar`, `MobileBottomNav`, `LiveRefreshProvider`), common UI, and `communication/` (`GlobalCommunicationSyncProvider`, `MessageStatus`, `MessageComposer`, `ActiveVideoCallModal`, `IncomingCallPopup`, `MessageInfoModal`, `CallLogsView`).
- `frontend/src/services/` — `api.ts`, `firebase.ts`, `socketService.ts`, `authRoles.ts`, `soundManager.ts`, `stepVerificationService.ts`, `trackingService.ts`.
- `backend-node/src/` — `config/` (`database.ts`, `firebaseAdmin.ts`, `secrets.ts`, `cors.ts`), `controllers/`, `routes/`, `middleware/` (`auth.ts`, `security.ts`, `errorHandler.ts`), `models/` (`User`, `Project`, `Task`, `Comment`, `DirectMessage`, `ChatMessage`, `Notification`, `Attachment`, `ActivityLog`, `CommMessage`, `CommConversationMeta`, `UserPresence`, `PasswordResetOtp`), `services/` (`commService.ts`, `socketService.ts`, `emailService.ts`, `notificationService.ts`), `scripts/` (`seedAdmin.ts`).
- `docs/` — Architecture, Database Schema, Modules, API, Firebase, Testing, Deployment, Android, and Known Issues guides.

## 3. Mandatory Agent Workflow
Every AI agent MUST follow this exact sequence:
`READ → UNDERSTAND → ANALYZE → PLAN → BACKUP → IMPLEMENT → TEST → VERIFY → DOCUMENT`

**Before changing any file:**
1. Read `AGENTS.md` and relevant `docs/*.md` files.
2. Inspect all affected files, callers, security boundaries, and database interactions.
3. Verify no regressions will be introduced to auth, role guards, org isolation, or existing UI themes.
4. Create/verify a Git recovery checkpoint before major changes.

**After modifying code:**
1. Run `cd backend-node; npm run build` and `cd frontend; npm run build`.
2. Run relevant automated security, login, communication, and UI tests.
3. Verify behavior rather than assuming from source inspection.
4. Update `CHANGELOG.md`, `docs/KNOWN_ISSUES.md`, and affected `docs/*.md` files.

## 4. Architecture Protection Rules
- Preserve the existing directory layout, routes, themes (Obsidian Black & Pearl Platinum), glassmorphism, and working modules.
- Do not unnecessarily rebuild from scratch, introduce conflicting database sources, or add unneeded dependencies.
- Maintain Firestore (via backend Admin SDK & scoped realtime listeners) as the durable cloud source in Vercel serverless production, while preserving SQLite + Socket.IO for isolated local development without creating conflicting production sources.

## 5. Security Rules (Non-Negotiable)
- **Never** expose secrets, `.env` values, `serviceAccountKey.json`, or OTP codes in code, logs, or docs.
- **Never** hardcode passwords or JWT secrets (use `getJwtSecret()` from `backend-node/src/config/secrets.ts`).
- **Never** deploy permissive Firestore rules (`if true`), weak CORS (`origin: true`), or unauthenticated `/uploads` access (use `Authorization: Bearer <jwt>` or short-lived file-scoped HMAC signed URLs from `signUploadPath`, never reusable `?token=<jwt>`).
- **Never** allow unauthorized role escalation (`users/{userId}` role fields, `teamController.updateMemberDetails`), cross-organization data access (`ROLE_ADMIN` must not cross organizations without explicit `platformAdmin === true`), or unauthorized private DM/message/call signaling access.
- Enforce `tokenVersion` session revocation and active-status checks (`auth.ts`) upon password resets, role changes, and account deactivation.
- **Never** weaken security rules to make a broken feature work. Follow OWASP standards.

## 6. Firebase Configuration Rules
- Authoritative Firebase project ID: **`project-m-s-6db6b`**. Always verify `frontend/.env`, `backend-node/.env`, `backend-node/serviceAccountKey.json`, and `.firebaserc` match before testing Firebase-dependent flows.
- Never replace Firebase config without approval, never delete existing database records, and never deploy test-mode Firestore rules.
- Client Firebase initialization (`frontend/src/services/firebase.ts`) must fail gracefully (`isFirebaseConfigured`) without crashing to a blank screen.

## 7. Communication Module Rules
- Exact WhatsApp-style statuses: Clock (`pending`), single grey tick `#9CA3AF` (`sent`), double grey ticks `#9CA3AF` (`delivered`), double blue ticks `#34B7F1` (`read`), red alert (`failed`).
- **Never** use online presence as proof of delivery or generate fake read receipts from sender clicks or timers.
- Enforce monotonic progression (`pending → sent → delivered → read`) without regression.
- Synchronize left-side conversation previews and right-side chat bubbles from the same authoritative state; position ticks immediately **after** outgoing preview text.
- Validate conversation/DM membership on `conversation:join`, `activity:update`, `message:delivered`, `conversation:read`, and all message mutations. Test with two separate authenticated accounts.

## 8. Email & OTP Rules
- Keep `EMAIL_USER` and `EMAIL_PASS` strictly on the backend (`backend-node/.env`).
- Send OTPs to the employee's actual registered email address — never to the admin/sender account and never log OTPs in production.
- Never return fake OTP success responses when SMTP is unconfigured or fails (`EmailService.sendEmailAlert` must throw).
- Use `crypto.randomInt`, keyed HMAC-SHA256 hashed storage (`PasswordResetOtp`), atomic conditional consumption (`usedAt IS NULL`), 10-minute expiry, 60-second resend cooldown, max 5 failed attempts, single-use invalidation, fail-closed Firebase Auth + SQLite password sync, and `tokenVersion` session revocation.

## 9. UI/UX, Android APK & Database Rules
- Preserve Obsidian Black & Pearl Platinum themes, glassmorphic surfaces, smooth transitions, and Windows + Android responsiveness.
- Keep `usesCleartextTraffic="false"` and `cleartext: false` in Android/Capacitor production configs; never hardcode LAN IPs (`192.168.x.x`) or `localhost` as production APK backends.
- Maintain one authoritative data source per entity; never enable mock API fallbacks in production (`api.ts`); never perform destructive DB migrations without backup and approval.

## 10. Testing & Documentation Rules
- Every change must be verified with builds and relevant tests. Report test status strictly using **`PASSED`**, **`FAILED`**, **`BLOCKED`**, or **`NOT VERIFIED`**. Never claim an untested feature works.
- Update `CHANGELOG.md` and relevant `docs/*.md` files on every modification (recording date, module, problem, root cause, modified files, solution, security/DB impact, test results, and limitations).

## 11. Vercel Production & Regression Prevention Rules
- **Single Hosting Platform**: Deploy both frontend (`frontend/dist`) and backend (`api/index.ts` -> `backend-node/dist/app`) exclusively on Vercel. Root Directory in Vercel Project Settings must remain `.` (repository root).
- **Same-Origin Web & Native Android Networking**: Keep `frontend/.env.production` set to `VITE_API_URL=/api` for web production, and allow only explicitly approved HTTPS production origins (`https://project-system-zjwq.vercel.app`) for native Capacitor Android builds. Never ship `YOUR_BACKEND_DOMAIN` or hardcoded `localhost`/`127.0.0.1`/LAN IPs in production bundles. Handle network config validation in `frontend/src/config/network.ts` via `NETWORK_CONFIG_ERROR` without throwing uncaught top-level errors.
- **Serverless Backend Compatibility**: Keep Express app initialization (`backend-node/src/app.ts` + `ensureInitialized()`) decoupled from local HTTP/Socket.IO startup (`backend-node/src/server.ts`). Use `os.tmpdir()` for ephemeral SQLite/upload paths when `VERCEL` is set, explicit `dialectModule: sqlite3` in `database.ts`, and `jose@^4.15.9` CommonJS override in `backend-node/package.json`.
- **Null-Safe Firebase Client Auth**: Always type `firebaseAuth: Auth | null` in `frontend/src/services/firebase.ts` and guard `firebaseAuth?.currentUser` before reading `.currentUser`; gate protected dashboard queries on authenticated `user` state.
- **Transient Recovery**: `api.ts` must retry only safe/idempotent (`GET`/`HEAD`/`OPTIONS`) transient failures with bounded exponential backoff + jitter (max 3 retries), never retrying `401`/`403`.
