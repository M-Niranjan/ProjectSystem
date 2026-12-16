# Testing Guide

## 1. Mandatory Build Checks
```powershell
cd n:\PMS\backend-node; npm run build
cd n:\PMS\frontend; npm run build
```

## 2. Automated E2E & Security Suites (Scratch QA Harness)
Located in the conversation QA suite (`test-security-hardening.mjs`, `test-login-check.mjs`, `test-communication-e2e.mjs`, `test-otp-reset-e2e.mjs`) using isolated SQLite test databases:
- **Security Suite**: Verifies `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `401` on unauthenticated `/uploads/:filename`, CORS rejection for untrusted origins, `403` cross-user DM/Message Info/Reaction blocking, `updatedCount: 0` & Socket `skipped: true` on delivery spoofing, and `429` login rate limiting.
- **Communication Suite**: Two-account Playwright test verifying `pending` → `sent` → `delivered` → `read` across both left sidebar preview and right chat bubbles, `#34B7F1` read tick placement after preview text, offline queue & reconnect flush, multi-device sync, 390px mobile responsiveness (`0px` overflow), and page refresh persistence.
- **OTP Password Reset Suite**: Verifies `503` when SMTP is unconfigured, SHA-256 hashed OTP storage, 60s resend cooldown (`429`), 5-attempt lockout, expiry (`400`), single-use enforcement (`400`), old password rejection (`400`), and new password login (`200`).

## 3. Status Reporting Rules
Always report each check strictly as **`PASSED`**, **`FAILED`**, **`BLOCKED`**, or **`NOT VERIFIED`**. Never report an untested requirement as `PASSED`.
