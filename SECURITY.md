# Security Policy

## Core Security Controls
1. **Authentication & Secrets**:
   - Production requires an explicit 32+ character `JWT_SECRET` (`backend-node/src/config/secrets.ts`); hardcoded fallback secrets are prohibited.
   - Admin bootstrap passwords come from `ADMIN_PASSWORD` or cryptographic random generation (`seedAdmin.ts`).
   - Auth endpoints (`/api/auth/login`, `/register`, `/forgot-password`, `/verify-otp`, `/reset-password`) are rate-limited (`backend-node/src/middleware/security.ts`).
2. **Authorization & Organization Isolation**:
   - Every protected route enforces `authenticateToken` and organization scoping (`X-Organization-Id`).
   - `teamController.updateMemberDetails` enforces organization membership and prevents non-admins from modifying administrators.
   - `taskController` enforces task existence, organization isolation, and assignee/reviewer authorization on PDF submissions and reviews.
   - `GET /uploads/:filename` requires a valid JWT (`Authorization: Bearer` or `?token=`) and prevents path traversal.
3. **Communication & WebRTC Security**:
   - Socket.IO handshakes verify JWT/Firebase tokens and organization membership.
   - `conversation:join`, `activity:update`, `message:delivered`, `conversation:read`, and all message actions verify conversation/DM participation and organization isolation.
   - `firestore.rules` restricts `/calls/{callId}` WebRTC signaling to authenticated participants, locks `/users/{userId}` protected role/org/status fields, and scopes `/messages` and `/taskSubmissions`.
4. **Email & OTP Security**:
   - 6-digit OTPs are generated with `crypto.randomInt`, stored as SHA-256 hashes in `password_reset_otps`, expire in 10 minutes, enforce a 60-second resend cooldown, lock after 5 failed attempts, and are single-use.
   - SMTP credentials (`EMAIL_USER`, `EMAIL_PASS`) remain strictly backend-only; SMTP failures return `503` without fake success.
5. **Transport & Mobile Security**:
   - Express & Socket.IO CORS restrict origins via `backend-node/src/config/cors.ts`.
   - Android enforces `usesCleartextTraffic="false"` and `network_security_config.xml` for HTTPS production communication.

## Reporting Vulnerabilities
Never commit `.env`, `serviceAccountKey.json`, or private credentials. Report security issues to the repository administrator immediately.
