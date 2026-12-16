# Firebase Setup Guide

## 1. Client Configuration (`frontend/.env`)
Copy `frontend/.env.example` to `frontend/.env` and configure:
- `VITE_FIREBASE_API_KEY`
- `VITE_FIREBASE_AUTH_DOMAIN`
- `VITE_FIREBASE_PROJECT_ID`
- `VITE_FIREBASE_STORAGE_BUCKET`
- `VITE_FIREBASE_MESSAGING_SENDER_ID`
- `VITE_FIREBASE_APP_ID`

If Firebase client variables are omitted, `frontend/src/services/firebase.ts` (`isFirebaseConfigured`) logs a warning and allows the app to run in backend-primary mode without crashing to a blank screen.

## 2. Backend Admin SDK (`backend-node/.env`)
- Provide either `FIREBASE_SERVICE_ACCOUNT_PATH=serviceAccountKey.json` (excluded from Git via `.gitignore`) or inline `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, and `FIREBASE_PRIVATE_KEY`.
- Never commit `serviceAccountKey.json` or `.env` files.

## 3. Deploying Hardened Firestore Rules
Deploy `firestore.rules` via Firebase CLI:
```bash
firebase deploy --only firestore:rules
```
The updated rules enforce:
- Participant-only WebRTC signaling under `/calls/{callId}`.
- Protected `role`, `roleCode`, `organizationId`, and `status` fields on `/users/{userId}`.
- Sender/recipient/participant isolation on DM `/messages/{messageId}`.
- Owner/reviewer/org isolation on `/taskSubmissions/{subId}`.
