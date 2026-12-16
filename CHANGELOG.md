# Changelog

All notable changes to this repository must be documented here with date, affected module, root cause, modified files, implemented solution, security/database impact, test results, and remaining limitations.

## 2026-12-17 — Employee Role Management, Synchronization & Confirmation UI
- **Affected Module**: Role Management & Authorization (`Teams.tsx`, `AdminViews.tsx`, `teamController.ts`, `teamRoutes.ts`, `auth.ts`, `useAuthStore.ts`, `GlobalCommunicationSyncProvider.tsx`).
- **Original Problem**: Editing an Employee in `Teams.tsx` / `AdminViews.tsx` and changing their role to Team Leader sent `{ role }` to `PUT /api/teams/:id` (`updateMemberDetails`), which ignored `role`, swallowed errors (`catch (err) {}`), and never called `PUT /api/teams/:id/role`. Additionally, `updateMemberRole` did not sync `organizationMembers`, failed SQLite lookup on string UIDs, lacked audit logging & real-time socket sync, and `auth.ts` prioritized `decodedJwt.role` over `databaseUser?.role` on demotion.
- **Implemented Solution**: Separated profile updates (`PUT /api/teams/:id`, rejecting role tampering with `403`) from dedicated role transitions (`PUT /api/teams/:id/role` with rate limiting, strict role validation, org isolation, SQLite + Firestore `users` + `organizationMembers` batch sync + custom claims + `ActivityLog` audit + Socket.IO `role:updated`); updated `auth.ts` to read `databaseUser?.role` before `decodedJwt.role`; added `refreshSessionRole()` in `useAuthStore.ts`, real-time `role:updated` listener in `GlobalCommunicationSyncProvider.tsx`, and a Role Change Confirmation Modal in `Teams.tsx`.
- **Test Results**: Backend `tsc` `PASSED`; Frontend `tsc -b && vite build` `PASSED` (`758ms`); `test-role-management-e2e.mjs` (`11/11`) `PASSED`. Live Firestore `organizationMembers` batch sync and Capacitor Android APK runtime `NOT VERIFIED` in offline sandbox.

## 2026-12-17 — Fluid Elastic Motion System & Rendering Optimization
- **Affected Module**: Frontend Motion, Shell & CSS (`frontend/src/config/motion.ts`, `frontend/src/config/routePrefetch.ts`, `frontend/src/App.tsx`, `frontend/src/components/Sidebar.tsx`, `frontend/src/components/MobileBottomNav.tsx`, `frontend/src/index.css`).
- **Original Problem**: Unselective Zustand store subscriptions caused shell/sidebar re-renders on unrelated state updates; `transition-all` triggered layout recalculations; `MotionConfig reducedMotion="user"` and centralized motion tokens were missing; route chunks loaded cold on click; mobile glass blur was not capped.
- **Implemented Solution**: Created centralized `motion.ts` spring/easing tokens and `routePrefetch.ts` hover/focus/touch prefetcher; wrapped app in `<MotionConfig reducedMotion="user">`; replaced unselective store hooks with atomic selectors and `React.memo` on `Sidebar` and `MobileBottomNav`; added elastic `layoutId="activeSidebarPill"` and `.press-elastic`; replaced `transition-all` with `transition-[padding]`; capped mobile `--blur-glass` to `8px`.
- **Test Results**: Frontend `tsc -b && vite build` `PASSED` (`990ms`); `test-perf-benchmark.mjs` (`dashboardReadyMs`: `340ms → 263ms`, `domContentLoadedMs`: `158ms → 88ms`, `fcpMs`: `228ms → 164ms`) `PASSED`; `test-communication-e2e.mjs` (`15/15`) `PASSED`; real Android device WebView profiling `NOT VERIFIED`.

## 2026-12-17 — AI Agent Rule Book & Knowledge System
- **Affected Module**: Governance & Documentation (`AGENTS.md`, `.agents/rules/`, `docs/`, `README.md`, `SECURITY.md`, `CHANGELOG.md`).
- **Implemented Solution**: Created `AGENTS.md` master rule book, always-active `.agents/rules/project-governance.md`, and complete technical documentation suite in `docs/`.
- **Test Results**: Documentation verified against actual repository files (`PASSED`).

## 2026-12-17 — Employee Creation & OTP Password Reset Recovery
- **Affected Module**: Authentication, Employee Provisioning, Email/OTP (`authController.ts`, `teamController.ts`, `emailService.ts`, `firebaseAdmin.ts`, `PasswordResetOtp.ts`, `.firebaserc`).
- **Original Problem**: Newly created employees could not reliably receive OTPs or reset passwords across both SQLite and Firebase Auth; SMTP failures were silently swallowed; `.firebaserc` pointed to `project-m-s-6db6b`.
- **Root Cause**: `EmailService.sendEmailAlert` swallowed missing config/SMTP errors; `resetPassword` did not update Firebase Auth passwords; `forgotPassword` lacked Firebase fallback lookup, hashing, cooldown, and attempt limits.
- **Implemented Solution**: Added `PasswordResetOtp` model (SHA-256 hashed OTPs, 10m expiry, 60s cooldown, 5-attempt lockout, single-use), surfaced SMTP errors (`503`), synced password resets to Firebase Auth + SQLite, updated `.firebaserc` to `projectsystem-3ab95`.
- **Test Results**: Backend `tsc` `PASSED`; `test-otp-reset-e2e.mjs` `12/12` `PASSED`; live Gmail SMTP & `projectsystem-3ab95` credentials `NOT VERIFIED` (require updated project credentials in `.env` / `serviceAccountKey.json`).

## 2026-12-16 — Master Recovery, Security Hardening & Communication Synchronization
- **Affected Module**: Frontend Shell (`App.tsx`, `main.tsx`, `api.ts`, `firebase.ts`, `socketService.ts`, `Messages.tsx`, `MessageStatus.tsx`, `GlobalCommunicationSyncProvider.tsx`, `useAuthStore.ts`), Backend Security & Comm (`server.ts`, `auth.ts`, `secrets.ts`, `cors.ts`, `security.ts`, `commService.ts`, `socketService.ts`, `messageController.ts`, `taskController.ts`, `teamController.ts`, `attachmentController.ts`), `firestore.rules`, `vercel.json`, Android config.
- **Implemented Solution**: Top-level `ErrorBoundary`, non-blocking backend startup, real device `SENT → DELIVERED → READ` ack pipeline, left/right sidebar tick sync & placement after preview text, smooth cached chat switching, secret/CORS/rate-limit/uploads/WebRTC/role/task security hardening.
- **Test Results**: Backend & Frontend builds `PASSED`; `test-security-hardening.mjs` `10/10` `PASSED`; `test-login-check.mjs` `PASSED`; `test-communication-e2e.mjs` `15/15` `PASSED`; Firebase Emulator & Android APK Gradle build `NOT VERIFIED`.
