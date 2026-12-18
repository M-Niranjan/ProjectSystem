import dotenv from 'dotenv';
dotenv.config();

import { firebaseFirestore } from '../config/firebaseAdmin';

interface NotificationMigrationReport {
  mode: 'dry-run' | 'apply';
  scanned: number;
  alreadyCompliant: number;
  migratable: number;
  updated: number;
  quarantined: Array<{ docId: string; reason: string }>;
}

const isLikelyFirebaseUid = (val: unknown): val is string => {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  return trimmed.length >= 16 && !/^\d+$/.test(trimmed);
};

export async function migrateFirestoreNotifications(options: { dryRun: boolean }): Promise<NotificationMigrationReport> {
  if (!firebaseFirestore) {
    throw new Error('Firebase Admin Firestore is not configured.');
  }

  const report: NotificationMigrationReport = {
    mode: options.dryRun ? 'dry-run' : 'apply',
    scanned: 0,
    alreadyCompliant: 0,
    migratable: 0,
    updated: 0,
    quarantined: [],
  };

  let lastDoc: FirebaseFirestore.QueryDocumentSnapshot | null = null;
  const PAGE_SIZE = 400;

  while (true) {
    let q = firebaseFirestore.collection('notifications').orderBy('__name__').limit(PAGE_SIZE);
    if (lastDoc) {
      q = q.startAfter(lastDoc);
    }

    const snap = await q.get();
    if (snap.empty) break;

    const batch = firebaseFirestore.batch();
    let batchWrites = 0;

    for (const docSnap of snap.docs) {
      report.scanned++;
      const data = docSnap.data() || {};
      const hasRecipientUid = isLikelyFirebaseUid(data.recipientUid);
      const hasOrgId = typeof data.organizationId === 'string' && data.organizationId.trim().length > 0;

      if (hasRecipientUid && hasOrgId) {
        report.alreadyCompliant++;
        continue;
      }

      const candidateUid = hasRecipientUid
        ? String(data.recipientUid).trim()
        : isLikelyFirebaseUid(data.recipientId)
        ? String(data.recipientId).trim()
        : isLikelyFirebaseUid(data.userId)
        ? String(data.userId).trim()
        : null;

      if (!candidateUid || !hasOrgId) {
        report.quarantined.push({
          docId: docSnap.id,
          reason: !candidateUid ? 'Missing or ambiguous Firebase recipientUid' : 'Missing organizationId',
        });
        continue;
      }

      report.migratable++;
      if (!options.dryRun) {
        batch.set(
          docSnap.ref,
          {
            recipientUid: candidateUid,
            migratedAt: new Date().toISOString(),
          },
          { merge: true }
        );
        batchWrites++;
      }
    }

    if (!options.dryRun && batchWrites > 0) {
      await batch.commit();
      report.updated += batchWrites;
    }

    lastDoc = snap.docs[snap.docs.length - 1];
    if (snap.size < PAGE_SIZE) break;
  }

  return report;
}

if (require.main === module) {
  const apply = process.argv.includes('--apply') || process.argv.includes('--execute');
  const dryRun = !apply || process.argv.includes('--dry-run');
  migrateFirestoreNotifications({ dryRun })
    .then((report) => {
      console.log('Firestore Notifications Migration Report:', JSON.stringify(report, null, 2));
    })
    .catch((err) => {
      console.error('Notification migration failed:', err);
      process.exit(1);
    });
}
