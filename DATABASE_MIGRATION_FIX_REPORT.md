# Database Migration & Backend Startup Fix Report

**Date:** 2026-12-18  
**Module:** Backend Database Initialization & Communication Schema (`backend-node`)

---

## 1. Root Cause Analysis
- **Failing Error:** `SequelizeDatabaseError: SQLITE_ERROR: no such column: directKey` during `CREATE UNIQUE INDEX comm_conversations_direct_key ON comm_conversations (directKey);` in `backend-node/src/server.ts`.
- **Root Cause:** `backend-node/src/server.ts` invoked `await sequelize.sync()` **before** its non-destructive `ALTER TABLE ... ADD COLUMN` schema migration loop. On an existing SQLite database (`backend-node/database.sqlite`) whose `comm_conversations` table predated `directKey` (and `unreadRevision` / `readPositions` / `pinnedBy` / `mutedBy` / `archivedBy`), `CommConversationMeta.sync()` immediately tried to create the `comm_conversations_direct_key` unique index before the `directKey` column existed.
- **Secondary Issue Found During Verification:** `ensureCommunicationSchema.ts` initially passed `{ transaction }` into `queryInterface.describeTable(tableName, { transaction })`, which failed TypeScript `tsc` compilation (`TS2353`) under Sequelize 6 types; updated to `queryInterface.describeTable(tableName)`.

---

## 2. Database Backup & Environment Verification
- **Offline Backup Created:** `backend-node/database.sqlite.pre_migration.bak` (`581632` bytes), kept intact.
- **Existing Records Preserved (`backend-node/database.sqlite`):**
  - `users`: `30`
  - `comm_conversations`: `3`
  - `comm_messages`: `6`
  - `projects`: `5`
  - `tasks`: `9`
- **Environment Check:** `JWT_SECRET` key is present in `backend-node/.env` (`JWT_SECRET_PRESENT=True`), though runtime startup logged `Security notice: JWT_SECRET not set (or using insecure default). Using an ephemeral per-process secret for this dev session.` when started without a non-default secret value in the active environment.

---

## 3. Modified & Created Files
1. **[`backend-node/src/migrations/ensureCommunicationSchema.ts`](file:///n:/PMS/backend-node/src/migrations/ensureCommunicationSchema.ts)** (Created):
   - Mutex-guarded, idempotent `ensureCommunicationSchema(sequelize)` running inside `sequelize.transaction(...)`.
   - Safely adds missing columns (`comm_conversations`, `comm_messages`, `user_presence`) via `queryInterface.addColumn` only when absent.
   - Runs `backfillDirectKeysSafely(sequelize)` to populate `directKey` for non-duplicate DM rows while skipping duplicate DM canonical keys without deleting records.
2. **[`backend-node/src/models/CommConversationMeta.ts`](file:///n:/PMS/backend-node/src/models/CommConversationMeta.ts)** (Updated):
   - Explicitly declares `directKey: { type: DataTypes.STRING, allowNull: true }` and unique index `{ name: 'comm_conversations_direct_key', unique: true, fields: ['directKey'] }`.
3. **[`backend-node/src/server.ts`](file:///n:/PMS/backend-node/src/server.ts)** (Updated):
   - Calls `await ensureCommunicationSchema(sequelize)` and legacy `ALTER TABLE ... ADD COLUMN` checks **before** `await sequelize.sync()`.

---

## 4. Schema Integrity & Verification Results
| Check | Status | Details |
| :--- | :--- | :--- |
| `cd backend-node; npm run build` (`tsc`) | `PASSED` | Exited with code `0` |
| `PRAGMA integrity_check` (`database.sqlite`) | `PASSED` | `[{"integrity_check":"ok"}]` |
| `PRAGMA table_info('comm_conversations')` | `PASSED` | Includes `directKey`, `unreadRevision`, `readPositions`, `pinnedBy`, `mutedBy`, `archivedBy` |
| `PRAGMA index_list('comm_conversations')` | `PASSED` | Includes `comm_conversations_direct_key` (`unique: 1`) |
| Idempotent double-run + legacy disposable DB test | `PASSED` | Added all missing columns and backfilled `directKey` (`["org_1","u1","u2"]`) |
| Backend startup on port `18080` + `/api/health` | `PASSED` | HTTP `200`: `{"status":"ok","timestamp":"2026-12-17T19:52:10.148Z"}` |
| Backend startup on port `8080` | `BLOCKED` | `Port 8080 is already in use (EADDRINUSE)` by an existing host backend instance |
| `node test-communication-runtime.mjs` | `PASSED` | Exit `0` — all communication runtime checks passed |
| `node test-unread-sync-e2e.mjs` | `PASSED` | Exit `0` — all unread sync E2E checks passed |
| `node test-presence-auth.mjs` | `PASSED` | Exit `0` — all presence vs activation checks passed |
| `node test-multi-org-security.mjs` | `PASSED` | Exit `0` — all multi-org security checks passed |
| `node test-data-integrity.mjs` | `PASSED` | Exit `0` — all data integrity checks passed |
| `cd frontend; npm run build` (`tsc -b && vite build`) | `PASSED` | Exited with code `0` |
| Live Vite proxy (`localhost:5174/api/health`), live Firebase Emulator, Android APK | `NOT VERIFIED` | Not started/executed in offline sandbox |
