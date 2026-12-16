# Firebase Setup Guide

## 1. Intended Project
- **Target Firebase Project ID**: `projectsystem-3ab95` (configured in `.firebaserc`).

## 2. Frontend Client Environment (`frontend/.env`)
Copy `frontend/.env.example` to `frontend/.env` and set:
- `VITE_FIREBASE_API_KEY`
- `VITE_FIREBASE_AUTH_DOMAIN` (`projectsystem-3ab95.firebaseapp.com`)
- `VITE_FIREBASE_PROJECT_ID` (`projectsystem-3ab95`)
- `VITE_FIREBASE_STORAGE_BUCKET` (`projectsystem-3ab95.appspot.com`)
- `VITE_FIREBASE_MESSAGING_SENDER_ID`
- `VITE_FIREBASE_APP_ID`

If client env vars are omitted, `frontend/src/services/firebase.ts` (`isFirebaseConfigured`) logs a warning and runs in backend-primary mode without crashing to a blank screen.

## 3. Backend Admin SDK (`backend-node/.env`)
- Set `FIREBASE_PROJECT_ID=projectsystem-3ab95`.
- Provide `FIREBASE_SERVICE_ACCOUNT_PATH=serviceAccountKey.json` (gitignored) OR inline `FIREBASE_CLIENT_EMAIL` + `FIREBASE_PRIVATE_KEY`.

## 4. Firestore Rules Deployment
Deploy `firestore.rules` with:
```bash
firebase deploy --only firestore:rules
```
The rules enforce participant-only `/calls/{callId}` signaling, locked `role`/`roleCode`/`organizationId`/`status` fields on `/users/{userId}`, DM participant isolation on `/messages/{messageId}`, and owner/reviewer scoping on `/taskSubmissions/{subId}`.
