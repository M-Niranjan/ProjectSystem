# PMS Performance Validation Report

**Date:** 2026-12-18  
**Measurement Scope:** Production Vite build output (`frontend/dist`), Firestore listener & unread query behavior, and Firestore rules AST complexity.

---

## 1. Production Bundle Measurements (`vite build`)
- **Build Status**: `PASSED` (3,088 modules transformed in `1.13s`, exit code `0`).
- **Route/Vendor Code Splitting**:
  - `index.js`: `637.49 kB` (`311.77 kB` gzip)
  - `firebase-vendor.js`: `607.37 kB` (`179.05 kB` gzip)
  - `charts-vendor.js`: `387.43 kB` (`109.95 kB` gzip)
  - `calendar-vendor.js`: `269.98 kB` (`78.27 kB` gzip)
  - `react-vendor.js`: `221.33 kB` (`71.13 kB` gzip)
  - `motion-vendor.js`: `125.63 kB` (`40.99 kB` gzip)
  - `Messages.js`: `188.31 kB` (`41.56 kB` gzip)

---

## 2. Database & Security Rules Optimizations
- **Firestore Rules AST Optimization**: Consolidated invitation update checks into `canManageInvitationUpdate(orgId, oldRole, newRole)` to eliminate redundant `isOrgAdmin`/`isOrgManager` evaluations that previously hit Firestore's 1,000-expression AST limit.
- **Notification Unread Count Scaling (`useNotificationStore.ts`)**: Kept `limit(50)` on the realtime `onSnapshot` listener to bound read costs, while adding `getCountFromServer` on `isRead == false` when `snapshot.size >= 50` so total unread counts remain accurate beyond 50 notifications without downloading extra documents.
- **Core Web Vitals / Live Device Measurements**: `NOT VERIFIED` in headless/browser session in this run.
