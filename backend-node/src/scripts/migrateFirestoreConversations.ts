import dotenv from 'dotenv';
dotenv.config();

import { firebaseAdminAuth, firebaseFirestore } from '../config/firebaseAdmin';

interface ConversationMigrationReport {
  mode: 'dry-run' | 'apply';
  conversationsScanned: number;
  canonicalizedConversations: number;
  duplicateConversationsDetected: number;
  messagesScanned: number;
  messagesMigratable: number;
  quarantinedConversations: Array<{ docId: string; reason: string }>;
}

async function buildVerifiedIdentityMap() {
  const verifiedUids = new Set<string>();
  const aliasToUid = new Map<string, string>();

  if (firebaseAdminAuth) {
    let nextPageToken: string | undefined;
    do {
      const page = await firebaseAdminAuth.listUsers(1000, nextPageToken);
      for (const u of page.users) {
        verifiedUids.add(u.uid);
        if (u.email) aliasToUid.set(u.email.trim().toLowerCase(), u.uid);
      }
      nextPageToken = page.pageToken;
    } while (nextPageToken);
  }

  if (firebaseFirestore) {
    const usersSnap = await firebaseFirestore.collection('users').get();
    for (const uDoc of usersSnap.docs) {
      const d = uDoc.data() || {};
      const uid = String(d.uid || uDoc.id).trim();
      if (verifiedUids.size === 0 || verifiedUids.has(uid)) {
        verifiedUids.add(uid);
        if (d.id !== undefined && d.id !== null) aliasToUid.set(String(d.id).trim(), uid);
        if (typeof d.email === 'string' && d.email.trim()) {
          aliasToUid.set(d.email.trim().toLowerCase(), uid);
        }
      }
    }
  }

  return { verifiedUids, aliasToUid };
}

export async function migrateFirestoreConversations(apply = false): Promise<ConversationMigrationReport> {
  if (!firebaseFirestore) {
    throw new Error('Firebase Admin Firestore is not configured.');
  }

  const { verifiedUids, aliasToUid } = await buildVerifiedIdentityMap();
  const resolveUid = (val: unknown): string | null => {
    const raw = String(val || '').trim();
    if (!raw) return null;
    if (verifiedUids.has(raw)) return raw;
    const mapped = aliasToUid.get(raw.toLowerCase()) || aliasToUid.get(raw);
    return mapped && verifiedUids.has(mapped) ? mapped : null;
  };

  const report: ConversationMigrationReport = {
    mode: apply ? 'apply' : 'dry-run',
    conversationsScanned: 0,
    canonicalizedConversations: 0,
    duplicateConversationsDetected: 0,
    messagesScanned: 0,
    messagesMigratable: 0,
    quarantinedConversations: [],
  };

  const convSnap = await firebaseFirestore.collection('conversations').get();
  const canonicalSeen = new Set<string>();
  const oldToCanonical = new Map<string, string>();

  for (const cDoc of convSnap.docs) {
    report.conversationsScanned++;
    const data = cDoc.data() || {};
    const rawList: unknown[] = [
      ...(Array.isArray(data.participantIds) ? data.participantIds : []),
      ...(Array.isArray(data.participantUids) ? data.participantUids : []),
      ...(Array.isArray(data.participants) ? data.participants : []),
    ];

    const resolvedUids = Array.from(
      new Set(rawList.map(resolveUid).filter((x): x is string => Boolean(x)))
    );

    if (data.type === 'dm') {
      if (resolvedUids.length < 2) {
        report.quarantinedConversations.push({
          docId: cDoc.id,
          reason: `Unresolved DM participants (${resolvedUids.length}/2 verified UIDs)`,
        });
        continue;
      }
      const canonicalId = [...resolvedUids].slice(0, 2).sort().join('_');
      if (canonicalSeen.has(canonicalId) && cDoc.id !== canonicalId) {
        report.duplicateConversationsDetected++;
      }
      canonicalSeen.add(canonicalId);
      oldToCanonical.set(cDoc.id, canonicalId);

      const needsParticipantBackfill =
        !Array.isArray(data.participantIds) ||
        data.participantIds.length === 0 ||
        cDoc.id !== canonicalId;

      if (needsParticipantBackfill) {
        report.canonicalizedConversations++;
        if (apply) {
          await firebaseFirestore.collection('conversations').doc(canonicalId).set(
            {
              ...data,
              id: canonicalId,
              conversationId: canonicalId,
              participantIds: resolvedUids,
              participants: resolvedUids,
              migratedFromConversationId: cDoc.id !== canonicalId ? cDoc.id : undefined,
              migratedAt: new Date().toISOString(),
            },
            { merge: true }
          );
        }
      }
    } else if (!Array.isArray(data.participantIds) || data.participantIds.length === 0) {
      if (resolvedUids.length > 0) {
        report.canonicalizedConversations++;
        if (apply) {
          await cDoc.ref.set(
            { participantIds: resolvedUids, participants: resolvedUids, migratedAt: new Date().toISOString() },
            { merge: true }
          );
        }
      }
    }
  }

  const msgSnap = await firebaseFirestore.collection('messages').get();
  report.messagesScanned = msgSnap.size;
  for (const mDoc of msgSnap.docs) {
    const mData = mDoc.data() || {};
    const convId = String(mData.conversationId || '');
    const canonicalConvId = oldToCanonical.get(convId);
    const resolvedSender = resolveUid(mData.senderId);
    const resolvedReceiver = resolveUid(mData.receiverId || mData.recipientId);

    const needsUpdate =
      (canonicalConvId && canonicalConvId !== convId) ||
      (!mData.receiverId && resolvedReceiver) ||
      (resolvedSender && mData.senderId !== resolvedSender);

    if (needsUpdate) {
      report.messagesMigratable++;
      if (apply) {
        await mDoc.ref.set(
          {
            ...(canonicalConvId && canonicalConvId !== convId ? { conversationId: canonicalConvId, legacyConversationId: convId } : {}),
            ...(resolvedSender ? { senderId: resolvedSender } : {}),
            ...(resolvedReceiver ? { receiverId: resolvedReceiver, recipientId: resolvedReceiver } : {}),
            migratedAt: new Date().toISOString(),
          },
          { merge: true }
        );
      }
    }
  }

  console.log('Firestore Conversations & Messages Migration Report:', JSON.stringify(report, null, 2));
  return report;
}

if (require.main === module) {
  const apply = process.argv.includes('--apply');
  migrateFirestoreConversations(apply)
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Migration failed:', err);
      process.exit(1);
    });
}
