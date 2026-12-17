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
export async function scrubFirestorePasswordsAndPresence() {
  const db = firebaseFirestore;
  if (!db) {
    console.warn('Firestore Admin SDK is unavailable; skipping scrub migration.');
    return { scanned: 0, passwordScrubbed: 0, presenceMigrated: 0 };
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
      batch.set(docSnap.ref, updates, { merge: true });
      ops++;
      await commitBatchIfNeeded();
    }
  }

  if (ops > 0) {
    await batch.commit();
  }

  console.log(
    `Firestore user migration complete: scanned=${snap.size}, passwordScrubbed=${passwordScrubbed}, presenceMigrated=${presenceMigrated}`
  );
  return { scanned: snap.size, passwordScrubbed, presenceMigrated };
}

if (require.main === module) {
  scrubFirestorePasswordsAndPresence()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Migration failed:', err);
      process.exit(1);
    });
}
