# Backend API Documentation (`backend-node/src/routes/`)

All routes are mounted under `/api/*` (plus `GET /` and `GET /api/health` and authenticated `GET /uploads/:filename`). Protected routes require `Authorization: Bearer <token>` and optional `X-Organization-Id`.

- **`/api/auth` (`authRoutes.ts`)**: `POST /register`, `POST /register-organization`, `POST /login` (rate-limited), `POST /firebase-login`, `GET /me`, `POST /forgot-password` (rate-limited + 60s cooldown), `POST /verify-otp` (5-attempt lockout), `POST /reset-password`, `GET /invitation`, `POST /accept-invitation`.
- **`/api/users` (`userRoutes.ts`)**: Profile retrieval & update (`preferences`, photo, resume), password/security settings.
- **`/api/organizations` (`organizationRoutes.ts`)**: Organization creation, workspace switching, membership queries.
- **`/api/teams` & `/api/team` (`teamRoutes.ts`)**: Employee & Team Leader provisioning (`createEmployee`, `createTeamLeader`), member directory, role/status/detail updates, invitations, teammate assignment.
- **`/api/projects` (`projectRoutes.ts`)**: Project CRUD, member assignment, org-scoped project queries.
- **`/api/tasks` (`taskRoutes.ts`)**: Task CRUD, subtasks, status transitions, `uploadTaskPdf`, `getStepSubmissions`, `reviewStepSubmission`.
- **`/api/messages` (`messageRoutes.ts`)**: `GET /presence`, `GET /conversations`, `GET /conversations/:conversationId/messages`, `POST /conversations/:conversationId/read`, `POST /conversations/:conversationId/mute`, `POST /conversations/:conversationId/archive`, `POST /send`, `POST /delivered`, `GET /:id/info`, `PUT /:id/edit`, `DELETE /:id`, `POST /:id/react`, `POST /:id/pin`, `POST /:id/star`.
- **`/api/chat` (`chatRoutes.ts`)**: Channel/project chat & AI copilot endpoints.
- **`/api/attachments` (`attachmentRoutes.ts`)**: File upload & org-verified task/project attachment listing.
- **`/api/notifications` (`notificationRoutes.ts`)**: In-app notifications & read-state updates.
- **`/api/reports` (`reportRoutes.ts`)**: Analytics & PDF/summary exports.
- **`/api/admin` & `/api/logs` (`adminRoutes.ts`)**: Role-permission matrix & audit log endpoints.
