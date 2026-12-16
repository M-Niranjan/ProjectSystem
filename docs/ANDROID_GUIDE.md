# Android APK Guide

## 1. Capacitor Configuration
- `frontend/capacitor.config.ts`: `appId: 'com.projectsystem.taskflow'`, `webDir: 'dist'`, `server.androidScheme: 'https'`, `server.cleartext: false`.
- `frontend/android/app/src/main/AndroidManifest.xml`: `android:usesCleartextTraffic="false"`, `android:allowBackup="false"`, `android:networkSecurityConfig="@xml/network_security_config"`, and permissions for `INTERNET`, `ACCESS_NETWORK_STATE`, `CAMERA`, `RECORD_AUDIO`, `MODIFY_AUDIO_SETTINGS`, `POST_NOTIFICATIONS`.
- `frontend/android/app/src/main/res/xml/network_security_config.xml`: Disallows cleartext HTTP globally in production; permits loopback (`localhost`, `127.0.0.1`, `10.0.2.2`) for local development only.

## 2. Production Backend URL
- Set `VITE_API_BASE_URL=https://your-production-api-domain` in `frontend/.env` before running `npm run build` and `npx cap sync android`.
- Never use `localhost` or hardcoded LAN IPs (`192.168.x.x`) in production APK builds.

## 3. Known Alignment Note
- `frontend/android/app/build.gradle` currently uses `applicationId "com.prologue.app"`, whereas `capacitor.config.ts` specifies `com.projectsystem.taskflow`. Align `applicationId`/`namespace` before signed Play Store release builds, and add `google-services.json` for native FCM push.
