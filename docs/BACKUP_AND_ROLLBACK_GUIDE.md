# Backup and Rollback Guide

## 1. Code Checkpoints
- Existing Git backup branch in repository: `backup-before-pms` (and `main` at commit `8de0200`).
- Before deploying new releases, tag the verified commit and keep a clean working tree.

## 2. Database Backup (`backend-node/database.sqlite`)
1. Stop the Node.js backend process cleanly.
2. Copy `backend-node/database.sqlite` (and any `-wal`/`-shm` files if present) and `backend-node/uploads/` to a secure off-host backup location.
3. Restart the backend process.

## 3. Rollback Procedure
1. Stop the running Node.js backend and/or revert the Vercel frontend deployment to the previous production deployment.
2. Restore the previous backend build (`git checkout <verified-tag-or-commit>` and `npm run build`).
3. If schema/data rollback is needed, restore the pre-upgrade `database.sqlite` backup file.
4. Verify `GET /api/health` returns `200 OK` (`{"status":"OK"}`) and run a login + messaging smoke test.
