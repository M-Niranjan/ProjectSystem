import dotenv from 'dotenv';
dotenv.config();

import { firebaseAdminAuth, firebaseFirestore } from '../config/firebaseAdmin';

interface NotificationMigrationReport {
  mode: 'dry-run' | 'apply';
  scanned: number;
  alreadyCompliant: number;
  migratable: number;
  updated: number;
  quarantined: Array<{ docId: string; reason: string }>;
}

async function buildVerifiedUidRegistry(): Promise<{
  verifiedUids: Set<string>;
  legacyIdToUid: Map<string, string>;
}> {
  const verifiedUids = new Set<string>();
  const legacyIdToUid = new Map<string, string>();

  if (firebaseAdminAuth) {
    let nextPageToken: string | undefined;
    do {
      const page = await firebaseAdminAuth.listUsers(1000, nextPageToken);
      for (const u of page.users) {
        verifiedUids.add(u.uid);
        if (u.email) {
          legacyIdToUid.set(u.email.trim().toLowerCase(), u.uid);
        }
      }
      nextPageToken = page.pageToken;
    } while (nextPageToken);
  }

  if (firebaseFirestore) {
    const usersSnap = await firebaseFirestore.collection('users').get();
    for (const uDoc of usersSnap.docs) {
      const uData = uDoc.data() || {};
      const uid = String(uData.uid || uDoc.id).trim();
      if (verifiedUids.size === 0 || verifiedUids.has(uid)) {
        verifiedUids.add(uid);
        if (uData.id !== undefined && uData.id !== null) {
          legacyIdToUid.set(String(uData.id).trim(), uid);
        }
        if (typeof uData.email === 'string' && uData.email.trim()) {
          legacyIdToUid.set(uData.email.trim().toLowerCase(), uid);
        }
      }
    }
  }

  return { verifiedUids, legacyIdToUid };
}

export async function migrateFirestoreNotifications(options: { dryRun: boolean }): Promise<NotificationMigrationReport> {
  if (!firebaseFirestore) {
    throw new Error('Firebase Admin Firestore is not configured.');
  }

  const { verifiedUids, legacyIdToUid } = await buildVerifiedUidRegistry();

  const resolveVerifiedUid = (val: unknown): string | null => {
    if (typeof val !== 'string' && typeof val !== 'number') return null;
    const trimmed = String(val).trim();
    if (!trimmed) return null;
    if (verifiedUids.has(trimmed)) return trimmed;
    const mapped = legacyIdToUid.get(trimmed.toLowerCase()) || legacyIdToUid.get(trimmed);
    return mapped && verifiedUids.has(mapped) ? mapped : null;
  };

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
      const verifiedExistingUid = resolveVerifiedUid(data.recipientUid);
      const hasOrgId = typeof data.organizationId === 'string' && data.organizationId.trim().length > 0;

      if (verifiedExistingUid && data.recipientUid === verifiedExistingUid && hasOrgId) {
        report.alreadyCompliant++;
        continue;
      }

      const candidateUid =
        verifiedExistingUid ||
        resolveVerifiedUid(data.recipientId) ||
        resolveVerifiedUid(data.userId);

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
