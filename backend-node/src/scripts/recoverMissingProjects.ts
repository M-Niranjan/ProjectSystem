import dotenv from 'dotenv';
dotenv.config();

import { firebaseFirestore } from '../config/firebaseAdmin';

interface MissingProjectReport {
  mode: 'dry-run' | 'apply';
  existingProjects: number;
  projectNotificationsScanned: number;
  projectAuditLogsScanned: number;
  unresolvedNotifications: Array<{ docId: string; projectId?: string; organizationId?: string; title?: string }>;
  unresolvedAuditLogs: Array<{ docId: string; organizationId?: string; activity?: string }>;
}

export async function inspectMissingProjects(apply = false): Promise<MissingProjectReport> {
  if (!firebaseFirestore) {
    throw new Error('Firebase Admin Firestore is not configured.');
  }

  const projectsSnap = await firebaseFirestore.collection('projects').get();
  const projectIds = new Set(projectsSnap.docs.map((d) => d.id));

  const notifSnap = await firebaseFirestore.collection('notifications').get();
  const unresolvedNotifications: MissingProjectReport['unresolvedNotifications'] = [];
  let projectNotificationsScanned = 0;

  for (const docSnap of notifSnap.docs) {
    const data = docSnap.data() || {};
    const type = String(data.type || '').toUpperCase();
    const title = String(data.title || '');
    if (type === 'PROJECT_UPDATE' || title.toLowerCase().includes('project')) {
      projectNotificationsScanned++;
      const refId = data.projectId || data.entityId;
      if (!refId || !projectIds.has(String(refId))) {
        unresolvedNotifications.push({
          docId: docSnap.id,
          projectId: refId ? String(refId) : undefined,
          organizationId: data.organizationId ? String(data.organizationId) : undefined,
          title,
        });
      }
    }
  }

  const auditSnap = await firebaseFirestore.collection('audit_logs').get();
  const unresolvedAuditLogs: MissingProjectReport['unresolvedAuditLogs'] = [];
  let projectAuditLogsScanned = 0;

  for (const docSnap of auditSnap.docs) {
    const data = docSnap.data() || {};
    if (String(data.action || '').toUpperCase() === 'PROJECT_CREATED') {
      projectAuditLogsScanned++;
      const refId = data.projectId || data.entityId;
      if (!refId || !projectIds.has(String(refId))) {
        unresolvedAuditLogs.push({
          docId: docSnap.id,
          organizationId: data.organizationId ? String(data.organizationId) : undefined,
          activity: data.activity ? String(data.activity) : undefined,
        });
      }
    }
  }

  const report: MissingProjectReport = {
    mode: apply ? 'apply' : 'dry-run',
    existingProjects: projectsSnap.size,
    projectNotificationsScanned,
    projectAuditLogsScanned,
    unresolvedNotifications,
    unresolvedAuditLogs,
  };

  console.log('Missing Projects Inspection Report:', JSON.stringify(report, null, 2));
  return report;
}

if (require.main === module) {
  const apply = process.argv.includes('--apply');
  inspectMissingProjects(apply)
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Inspection failed:', err);
      process.exit(1);
    });
}
