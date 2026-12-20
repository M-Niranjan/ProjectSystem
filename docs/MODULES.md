# Application Modules & Submodules

## 1. Frontend Pages (`frontend/src/pages/`)
- **Authentication & Onboarding**: `Login.tsx` (Email/Password, Google Sign-In, Forgot Password 3-step OTP modal), `RegisterOrganization.tsx`, `OrgSelector.tsx`, `AcceptInvitation.tsx`, `ResetPassword.tsx`.
- **Role-Based Dashboards (`Dashboard.tsx`)**: `AdminDashboard` (`/admin/dashboard`), `TeamLeaderDashboard` (`/team-lead/dashboard`), `EmployeeDashboard` (`/employee/dashboard`).
- **Project & Task Execution**: `Projects.tsx`, `Tasks.tsx`, `Boards.tsx` (Kanban), `Calendar.tsx`, `Timeline.tsx` (Time Tracking), `Documents.tsx`, `Reports.tsx`.
- **Verification & Performance**: `StepVerificationDashboard.tsx` (`/step-verification`), `TaskReviews.tsx` (`/reviews`), `TeamWorkTracking.tsx` (`/team-tracking`), `EmployeeWorkProfilePage.tsx`, `MyPerformance.tsx` (`/performance`), `WorkspaceActivity.tsx`.
- **Team & Administration (`AdminViews.tsx`, `Teams.tsx`)**: `UserManagementView`, `RolesPermissionsView`, `OrganizationSettingsView`, `AuditLogsView`, `Teams.tsx`.
- **Communication (`Messages.tsx`, `utils/messageMerge.ts`, & `components/communication/`)**: Unified sidebar (AI Assistant, Channels, Teams, DMs), `MessageComposer` (text, files, voice recording, emoji, double-submit/IME guards), deterministic `mergeMessages` deduplication (`id` + `clientTempId` reconciliation), `MessageStatus` (`pending`/`sent`/`delivered`/`read`/`failed`), `MessageInfoModal`, `ActiveVideoCallModal` & `IncomingCallPopup` (WebRTC), `CallLogsView`.
- **Personalization & Settings**: `Profile.tsx`, `Settings.tsx` (Appearance & Theme: Pearl Platinum, Obsidian Black, System Default; Sound & Feedback with 8 Web Audio presets + Android haptics; Privacy & Notifications).
