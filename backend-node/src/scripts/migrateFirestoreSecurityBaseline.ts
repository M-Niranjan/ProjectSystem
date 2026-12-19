import dotenv from 'dotenv';
dotenv.config();

import { firebaseFirestore, FieldValue } from '../config/firebaseAdmin';

interface SecurityMigrationReport {
  mode: 'dry-run' | 'apply';
  usersScanned: number;
  membershipsScanned: number;
  membershipsBackfilledActive: number;
  membershipsConsistent: number;
  membershipsCreatedOrVerified: number;
  invalidMembershipDocs: Array<{ docId: string; reason: string }>;
  conversationsScanned: number;
  conversationsBackfilledParticipantIds: number;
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
    membershipsScanned: 0,
    membershipsBackfilledActive: 0,
    membershipsConsistent: 0,
    membershipsCreatedOrVerified: 0,
    invalidMembershipDocs: [],
    conversationsScanned: 0,
    conversationsBackfilledParticipantIds: 0,
    plaintextPasswordsFound: 0,
    plaintextPasswordsRemoved: 0,
    quarantinedUsers: [],
  };

  // Phase 1: Backfill missing boolean `active` on existing organizationMembers documents
  let lastMemberDoc: FirebaseFirestore.QueryDocumentSnapshot | null = null;
  const MEM_PAGE_SIZE = 300;
  while (true) {
    let mq = firebaseFirestore.collection('organizationMembers').orderBy('__name__').limit(MEM_PAGE_SIZE);
    if (lastMemberDoc) mq = mq.startAfter(lastMemberDoc);
    const mSnap = await mq.get();
    if (mSnap.empty) break;

    const mBatch = firebaseFirestore.batch();
    let mWrites = 0;

    for (const mDoc of mSnap.docs) {
      report.membershipsScanned++;
      const mData = mDoc.data() || {};
      const mOrgId = String(mData.organizationId || '').trim();
      const mUserId = String(mData.userId || '').trim();
      const expectedId = `${mOrgId}_${mUserId}`;
      const rawStatus = String(mData.status || '').trim().toLowerCase();

      if (!mOrgId || !mUserId || mDoc.id !== expectedId) {
        report.invalidMembershipDocs.push({
          docId: mDoc.id,
          reason: !mOrgId || !mUserId ? 'Missing organizationId or userId' : `Doc ID mismatch (expected ${expectedId})`,
        });
        continue;
      }

      if (rawStatus === 'active' && mData.active !== true) {
        report.membershipsBackfilledActive++;
        if (!options.dryRun) {
          mBatch.set(mDoc.ref, { active: true, migratedAt: new Date().toISOString() }, { merge: true });
          mWrites++;
        }
      } else if (
        ['suspended', 'revoked', 'deactivated', 'disabled', 'inactive', 'deleted'].includes(rawStatus) &&
        mData.active !== false
      ) {
        report.membershipsBackfilledActive++;
        if (!options.dryRun) {
          mBatch.set(mDoc.ref, { active: false, migratedAt: new Date().toISOString() }, { merge: true });
          mWrites++;
        }
      } else if (typeof mData.active === 'boolean') {
        report.membershipsConsistent++;
      } else {
        report.invalidMembershipDocs.push({
          docId: mDoc.id,
          reason: `Ambiguous membership status '${rawStatus || 'empty'}'`,
        });
      }
    }

    if (!options.dryRun && mWrites > 0) {
      await mBatch.commit();
    }
    lastMemberDoc = mSnap.docs[mSnap.docs.length - 1];
    if (mSnap.size < MEM_PAGE_SIZE) break;
  }

  // Phase 1b: Backfill canonical `participantIds` on existing conversations from `participantUids`
  const convSnap = await firebaseFirestore.collection('conversations').get();
  if (!convSnap.empty) {
    const cBatch = firebaseFirestore.batch();
    let cWrites = 0;
    for (const cDoc of convSnap.docs) {
      report.conversationsScanned++;
      const cData = cDoc.data() || {};
      if (!Array.isArray(cData.participantIds) || cData.participantIds.length === 0) {
        const candidateList = Array.isArray(cData.participantUids) && cData.participantUids.length > 0
          ? cData.participantUids
          : Array.isArray(cData.participants)
            ? cData.participants.filter((p: unknown) => typeof p === 'string' && !p.includes('@'))
            : [];
        const cleanIds = Array.from(new Set(candidateList.map((x: unknown) => String(x).trim()).filter(Boolean)));
        if (cleanIds.length > 0) {
          report.conversationsBackfilledParticipantIds++;
          if (!options.dryRun) {
            cBatch.set(cDoc.ref, { participantIds: cleanIds, migratedAt: new Date().toISOString() }, { merge: true });
            cWrites++;
          }
        }
      }
    }
    if (!options.dryRun && cWrites > 0) {
      await cBatch.commit();
    }
  }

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
