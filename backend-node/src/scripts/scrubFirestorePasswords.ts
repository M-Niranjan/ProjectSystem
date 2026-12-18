import dotenv from 'dotenv';
dotenv.config();

import { firebaseFirestore, FieldValue } from '../config/firebaseAdmin';

/**
 * Safe, idempotent migration script:
 * 1. Removes any legacy plaintext password fields from Firestore `users` documents
 *    and flags affected accounts with `passwordRotationRequired: true`.
 * 2. Separates legacy presence strings (`online` / `offline` / `away` / `busy`) out of
 *    account `status` into `presenceStatus` while preserving `active` boolean.
 */
export async function scrubFirestorePasswordsAndPresence(apply = false) {
  const db = firebaseFirestore;
  if (!db) {
    console.warn('Firestore Admin SDK is unavailable; skipping scrub migration.');
    return { mode: apply ? 'apply' : 'dry-run', scanned: 0, passwordScrubbed: 0, presenceMigrated: 0 };
  }

  const snap = await db.collection('users').get();
  let passwordScrubbed = 0;
  let presenceMigrated = 0;

  let batch = db.batch();
  let ops = 0;

  const commitBatchIfNeeded = async () => {
    if (ops >= 400) {
      await batch.commit();
      batch = db.batch();
      ops = 0;
    }
  };

  for (const docSnap of snap.docs) {
    const data = docSnap.data() || {};
    const updates: Record<string, any> = {};
    let dirty = false;

    const hasPlaintextPassword =
      data.password !== undefined ||
      data.rawPassword !== undefined ||
      data.plainPassword !== undefined;

    if (hasPlaintextPassword) {
      if (data.password !== undefined) updates.password = FieldValue.delete();
      if (data.rawPassword !== undefined) updates.rawPassword = FieldValue.delete();
      if (data.plainPassword !== undefined) updates.plainPassword = FieldValue.delete();
      updates.passwordRotationRequired = true;
      passwordScrubbed++;
      dirty = true;
    }

    const rawStatus = String(data.status || '').trim().toLowerCase();
    if (['online', 'offline', 'away', 'busy'].includes(rawStatus)) {
      updates.presenceStatus = rawStatus;
      updates.status = data.active === false ? 'deactivated' : 'active';
      presenceMigrated++;
      dirty = true;
    }

    if (dirty) {
      updates.updatedAt = FieldValue.serverTimestamp();
      if (apply) {
        batch.set(docSnap.ref, updates, { merge: true });
        ops++;
        await commitBatchIfNeeded();
      }
    }
  }

  if (apply && ops > 0) {
    await batch.commit();
  }

  const report = {
    mode: apply ? 'apply' : 'dry-run',
    scanned: snap.size,
    passwordScrubbed,
    presenceMigrated,
  };
  console.log('Firestore user password/presence scrub report:', JSON.stringify(report, null, 2));
  return report;
}

if (require.main === module) {
  const apply = process.argv.includes('--apply');
  scrubFirestorePasswordsAndPresence(apply)
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Migration failed:', err);
      process.exit(1);
    });
}
