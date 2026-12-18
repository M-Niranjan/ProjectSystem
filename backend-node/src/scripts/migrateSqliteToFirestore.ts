import dotenv from 'dotenv';
dotenv.config();

import { QueryTypes } from 'sequelize';
import { sequelize } from '../config/database';
import { firebaseFirestore } from '../config/firebaseAdmin';

interface MigrationSummary {
  mode: 'dry-run' | 'apply';
  counts: Record<string, number>;
  duplicateDmPairsDetected: Array<{ key: string; conversationIds: string[] }>;
  writtenDocs: number;
}

function getCanonicalDmKey(orgId: string, participantIdsRaw: string | null): string | null {
  if (!participantIdsRaw) return null;
  try {
    const parsed = JSON.parse(participantIdsRaw);
    if (!Array.isArray(parsed)) return null;
    const uniq = Array.from(new Set(parsed.map(String).filter(Boolean))).sort();
    if (uniq.length < 2) return null;
    return `${orgId || 'org_default'}::${uniq.join('::')}`;
  } catch {
    return null;
  }
}

export async function runSqliteToFirestoreMigration(options: { dryRun: boolean }): Promise<MigrationSummary> {
  await sequelize.authenticate();

  const tables = [
    'users',
    'projects',
    'tasks',
    'comm_conversations',
    'comm_messages',
    'notifications',
    'attachments',
    'activity_logs',
  ] as const;

  const counts: Record<string, number> = {};
  const data: Record<string, any[]> = {};

  for (const table of tables) {
    const exists = await sequelize.query<{ name: string }>(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name = :table`,
      { replacements: { table }, type: QueryTypes.SELECT }
    );
    if (exists.length === 0) {
      counts[table] = 0;
      data[table] = [];
      continue;
    }
    const rows = await sequelize.query<any>(`SELECT * FROM ${table}`, { type: QueryTypes.SELECT });
    counts[table] = rows.length;
    data[table] = rows;
  }

  // Detect duplicate DM conversations without deleting messages
  const dmBuckets = new Map<string, string[]>();
  for (const conv of data.comm_conversations) {
    if (conv.type !== 'dm') continue;
    const key = getCanonicalDmKey(conv.organizationId || 'org_default', conv.participantIds);
    if (!key) continue;
    const list = dmBuckets.get(key) || [];
    list.push(String(conv.conversationId));
    dmBuckets.set(key, list);
  }
  const duplicateDmPairsDetected = Array.from(dmBuckets.entries())
    .filter(([, ids]) => ids.length > 1)
    .map(([key, conversationIds]) => ({ key, conversationIds }));

  let writtenDocs = 0;

  if (!options.dryRun) {
    if (!firebaseFirestore) {
      throw new Error('Firebase Firestore Admin SDK is not configured. Set FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, and FIREBASE_PRIVATE_KEY.');
    }

    const writeBatchSafe = async (collectionName: string, items: Array<{ docId: string; payload: Record<string, any> }>) => {
      const CHUNK = 400;
      for (let i = 0; i < items.length; i += CHUNK) {
        const batch = firebaseFirestore!.batch();
        const slice = items.slice(i, i + CHUNK);
        for (const item of slice) {
          const ref = firebaseFirestore!.collection(collectionName).doc(item.docId);
          batch.set(ref, item.payload, { merge: true });
        }
        await batch.commit();
        writtenDocs += slice.length;
      }
    };

    await writeBatchSafe(
      'users',
      data.users.map((u) => {
        const { password: _omittedPassword, ...safeUser } = u;
        return {
          docId: String(u.uid || `sql_${u.id}`),
          payload: { ...safeUser, sqlId: u.id, migratedAt: new Date().toISOString() },
        };
      })
    );

    await writeBatchSafe(
      'projects',
      data.projects.map((p) => ({
        docId: String(p.id),
        payload: { ...p, migratedAt: new Date().toISOString() },
      }))
    );

    await writeBatchSafe(
      'tasks',
      data.tasks.map((t) => ({
        docId: String(t.id),
        payload: { ...t, migratedAt: new Date().toISOString() },
      }))
    );

    await writeBatchSafe(
      'conversations',
      data.comm_conversations.map((c) => ({
        docId: String(c.conversationId),
        payload: { ...c, migratedAt: new Date().toISOString() },
      }))
    );

    await writeBatchSafe(
      'messages',
      data.comm_messages.map((m) => ({
        docId: String(m.messageId),
        payload: { ...m, migratedAt: new Date().toISOString() },
      }))
    );

    await writeBatchSafe(
      'notifications',
      data.notifications.map((n) => ({
        docId: String(n.notificationId || `sql_${n.id}`),
        payload: { ...n, migratedAt: new Date().toISOString() },
      }))
    );

    await writeBatchSafe(
      'attachments',
      data.attachments.map((a) => ({
        docId: String(a.id),
        payload: { ...a, migratedAt: new Date().toISOString() },
      }))
    );

    await writeBatchSafe(
      'audit_logs',
      data.activity_logs.map((l) => ({
        docId: String(l.id),
        payload: { ...l, migratedAt: new Date().toISOString() },
      }))
    );
  }

  return {
    mode: options.dryRun ? 'dry-run' : 'apply',
    counts,
    duplicateDmPairsDetected,
    writtenDocs,
  };
}

if (require.main === module) {
  const apply = process.argv.includes('--apply') || process.argv.includes('--execute');
  const dryRun = !apply || process.argv.includes('--dry-run');
  runSqliteToFirestoreMigration({ dryRun })
    .then(async (summary) => {
      console.log('SQLite -> Firestore Migration Summary:', JSON.stringify(summary, null, 2));
      await sequelize.close();
    })
    .catch(async (err) => {
      console.error('Migration failed:', err);
      await sequelize.close().catch(() => {});
      process.exit(1);
    });
}
