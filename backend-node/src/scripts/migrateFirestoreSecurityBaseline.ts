import dotenv from 'dotenv';
dotenv.config();

import { firebaseFirestore, FieldValue } from '../config/firebaseAdmin';

interface SecurityMigrationReport {
  mode: 'dry-run' | 'apply';
  usersScanned: number;
  membershipsCreatedOrVerified: number;
  plaintextPasswordsFound: number;
  plaintextPasswordsRemoved: number;
  quarantinedUsers: Array<{ uid: string; reason: string }>;
}

const normalizeRoleCode = (raw: unknown): 'ROLE_ADMIN' | 'ROLE_MANAGER' | 'ROLE_EMPLOYEE' => {
  const val = String(raw || '').trim().toUpperCase();
  if (val === 'ROLE_ADMIN' || val === 'ADMIN') return 'ROLE_ADMIN';
  if (val === 'ROLE_MANAGER' || val === 'MANAGER' || val === 'TEAMLEADER' || val === 'TEAM_LEADER') {
    return 'ROLE_MANAGER';
  }
  return 'ROLE_EMPLOYEE';
};

export async function migrateFirestoreSecurityBaseline(options: { dryRun: boolean }): Promise<SecurityMigrationReport> {
  if (!firebaseFirestore) {
    throw new Error('Firebase Admin Firestore is not configured.');
  }

  const report: SecurityMigrationReport = {
    mode: options.dryRun ? 'dry-run' : 'apply',
    usersScanned: 0,
    membershipsCreatedOrVerified: 0,
    plaintextPasswordsFound: 0,
    plaintextPasswordsRemoved: 0,
    quarantinedUsers: [],
  };

  let lastDoc: FirebaseFirestore.QueryDocumentSnapshot | null = null;
  const PAGE_SIZE = 300;

  while (true) {
    let q = firebaseFirestore.collection('users').orderBy('__name__').limit(PAGE_SIZE);
    if (lastDoc) q = q.startAfter(lastDoc);
    const snap = await q.get();
    if (snap.empty) break;

    const batch = firebaseFirestore.batch();
    let batchWrites = 0;

    for (const docSnap of snap.docs) {
      report.usersScanned++;
      const data = docSnap.data() || {};
      const uid = docSnap.id;
      const orgId = typeof data.organizationId === 'string' ? data.organizationId.trim() : '';

      const hasPlaintext =
        'password' in data || 'rawPassword' in data || 'plainPassword' in data;
      if (hasPlaintext) {
        report.plaintextPasswordsFound++;
        if (!options.dryRun) {
          batch.update(docSnap.ref, {
            password: FieldValue.delete(),
            rawPassword: FieldValue.delete(),
            plainPassword: FieldValue.delete(),
            credentialRemediatedAt: new Date().toISOString(),
          });
          batchWrites++;
          report.plaintextPasswordsRemoved++;
        }
      }

      if (!orgId) {
        report.quarantinedUsers.push({ uid, reason: 'Missing organizationId' });
        continue;
      }

      const memberDocId = `${orgId}_${uid}`;
      const memberRef = firebaseFirestore.collection('organizationMembers').doc(memberDocId);
      const memberSnap = await memberRef.get();

      if (!memberSnap.exists) {
        const rawStatus = String(data.status || '').trim().toLowerCase();
        const isInactiveOrDeleted =
          data.deleted === true ||
          data.active === false ||
          ['deleted', 'deactivated', 'revoked', 'disabled', 'suspended'].includes(rawStatus);

        if (isInactiveOrDeleted) {
          report.quarantinedUsers.push({
            uid,
            reason: 'Account inactive or deleted; membership not recreated',
          });
          continue;
        }

        report.membershipsCreatedOrVerified++;
        if (!options.dryRun) {
          const roleCode = normalizeRoleCode(data.roleCode || data.role);
          batch.set(
            memberRef,
            {
              organizationId: orgId,
              userId: uid,
              userEmail: String(data.email || '').toLowerCase(),
              roleCode,
              status: 'active',
              active: true,
              migratedAt: new Date().toISOString(),
            },
            { merge: true }
          );
          batchWrites++;
        }
      } else {
        report.membershipsCreatedOrVerified++;
      }
    }

    if (!options.dryRun && batchWrites > 0) {
      await batch.commit();
    }

    lastDoc = snap.docs[snap.docs.length - 1];
    if (snap.size < PAGE_SIZE) break;
  }

  return report;
}

if (require.main === module) {
  const apply = process.argv.includes('--apply') || process.argv.includes('--execute');
  const dryRun = !apply || process.argv.includes('--dry-run');
  migrateFirestoreSecurityBaseline({ dryRun })
    .then((report) => {
      console.log('Firestore Security Baseline Migration Report:', JSON.stringify(report, null, 2));
    })
    .catch((err) => {
      console.error('Security baseline migration failed:', err);
      process.exit(1);
    });
}
