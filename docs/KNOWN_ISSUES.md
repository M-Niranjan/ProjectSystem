# Known Issues & Technical Limitations

1. **Firebase Project Credentials Sync (`projectsystem-3ab95`)**:
   - `.firebaserc` has been updated to `projectsystem-3ab95`. Local `backend-node/.env`, `backend-node/serviceAccountKey.json`, and `frontend/.env` still contain `project-m-s-6db6b` credentials on disk and must be replaced with `projectsystem-3ab95` credentials from the Firebase Console before live Firebase testing.
2. **Gmail SMTP App Password Required for Live OTP Inbox Delivery**:
   - `EMAIL_USER` is set in `backend-node/.env`, and `EMAIL_PASS` must be a valid 16-digit Gmail App Password for live inbox delivery; when unconfigured or rejected by SMTP, `/api/auth/forgot-password` returns `503`.
3. **Android Application ID Mismatch & Missing `google-services.json`**:
   - `frontend/android/app/build.gradle` uses `com.prologue.app` while `capacitor.config.ts` uses `com.projectsystem.taskflow`; release `signingConfig` and `google-services.json` are not yet configured.
4. **In-Memory Rate Limiter**:
   - `backend-node/src/middleware/security.ts` uses an in-memory sliding window (`Map`); if scaled horizontally across multiple backend instances, replace with a shared Redis store.
5. **Unverified Offline-Blocked Checks**:
   - Firebase Emulator Suite `firestore.rules` execution, live Gmail SMTP delivery, and native Android APK Gradle release builds are `NOT VERIFIED` in the offline sandbox.
6. **Legacy Java Backend (`backend/`)**:
   - Retained as a reference directory; active development and security hardening target `backend-node/`.
