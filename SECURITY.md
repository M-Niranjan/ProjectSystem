# Security Policy

## Core Security Controls
1. **Authentication & Secrets**:
   - Production requires an explicit 32+ character `JWT_SECRET` (`backend-node/src/config/secrets.ts`); hardcoded fallback secrets are prohibited (including in legacy `backend/src/main/resources/application.properties`).
   - Admin bootstrap passwords come from `ADMIN_PASSWORD` or cryptographic random generation (`seedAdmin.ts`).
   - Auth endpoints (`/api/auth/login`, `/register`, `/forgot-password`, `/verify-otp`, `/reset-password`) are rate-limited (`backend-node/src/middleware/security.ts`).
   - `tokenVersion` on `User` and `firebaseAdminAuth.revokeRefreshTokens()` immediately invalidate prior sessions upon password reset, role changes, or account deactivation. Accounts with non-active status (`deactivated`, `inactive`, `suspended`, `invited`) are rejected at authentication time.
2. **Authorization & Organization Isolation**:
   - Every protected route enforces `authenticateToken`, `resolveOrganization`, and `requireOrganization` where org-scoped.
   - `orgContext.ts` and `organizationController.switchOrganization` verify active membership or explicit `platformAdmin === true` claims — regular `ROLE_ADMIN` users cannot cross organization boundaries.
   - `projectController`, `taskController`, `reportController`, `chatController`, `notificationController`, `userController`, `teamController`, and `attachmentController` enforce strict `organizationId` and ownership/assignee/membership checks.
   - `POST /api/admin/audit-logs` requires `ROLE_ADMIN` or `ROLE_MANAGER`.
   - Uploaded files validate extensions, MIME types, and magic-byte file signatures (`upload.ts`); `GET /uploads/:filename` requires either `Authorization: Bearer <jwt>` or a short-lived file-scoped HMAC-SHA256 signed URL (`?org=&exp=&sig=`) and rejects reusable `?token=` query parameters.
3. **Communication & WebRTC Security**:
   - Socket.IO handshakes verify JWT/Firebase tokens, `tokenVersion`, active status, and organization membership.
   - `conversation:join`, `activity:update`, `message:delivered`, `conversation:read`, and all message actions verify conversation/DM participation and organization isolation.
   - `firestore.rules` enforces deny-by-default across all collections, restricts `/calls/{callId}` WebRTC signaling to authenticated participants, locks `/users/{userId}` protected role/org/status fields, restricts `/organizationMembers` writes to org admins, and scopes `/messages`, `/tasks`, `/team_invitations`, `/typing`, and `/taskSubmissions`.
4. **Email & OTP Security**:
   - 6-digit OTPs are generated with `crypto.randomInt`, stored as keyed HMAC-SHA256 hashes in `password_reset_otps`, expire in 10 minutes, enforce a 60-second resend cooldown, lock after 5 failed attempts, and are atomically consumed single-use.
   - Password resets fail closed if Firebase Auth password synchronization fails when Firebase Admin is configured.
   - SMTP credentials (`EMAIL_USER`, `EMAIL_PASS`) remain strictly backend-only; SMTP failures return `503` without fake success.
5. **Transport, Headers & Mobile Security**:
   - Express & Socket.IO CORS restrict origins via `backend-node/src/config/cors.ts`; `trust proxy` is configured (`app.set('trust proxy', 1)`) and `Content-Security-Policy` headers are enforced (`security.ts`).
   - Legacy Spring Boot `spring.h2.console.enabled` is set to `false` and secrets are externalized to environment variables.
   - Android enforces `usesCleartextTraffic="false"` and `network_security_config.xml` for HTTPS production communication.

## Reporting Vulnerabilities
Never commit `.env`, `serviceAccountKey.json`, or private credentials. Report security issues to the repository administrator immediately.
