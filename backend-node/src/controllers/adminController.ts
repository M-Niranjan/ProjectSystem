import { Response } from 'express';
import { AuthRequest, normalizeRole } from '../middleware/auth';
import { FirebaseAdminService, firebaseFirestore } from '../config/firebaseAdmin';

const DEFAULT_ROLES_MATRIX = [
  { role: 'Admin', code: 'ROLE_ADMIN', dashboard: true, userMgmt: true, roleMgmt: true, teamMgmt: true, orgSettings: true, auditLogs: true, projects: true, tasks: true },
  { role: 'Team Lead', code: 'ROLE_MANAGER', dashboard: true, userMgmt: false, roleMgmt: false, teamMgmt: true, orgSettings: false, auditLogs: false, projects: true, tasks: true },
  { role: 'Employee', code: 'ROLE_EMPLOYEE', dashboard: true, userMgmt: false, roleMgmt: false, teamMgmt: false, orgSettings: false, auditLogs: false, projects: false, tasks: true },
];

export class AdminController {
  public static async getAuditLogs(req: AuthRequest, res: Response) {
    try {
      if (!req.user) {
        return res.status(401).json({ message: 'Unauthorized' });
      }

      const orgId = req.organizationId || (req.user as any).organizationId || 'org_default';
      let logs = await FirebaseAdminService.getFirestoreAuditLogs(orgId);

      if (!logs) {
        logs = [];
      }

      return res.json(logs);
    } catch (err: any) {
      console.error('Error in getAuditLogs:', err);
      return res.status(500).json({ error: err.message });
    }
  }

  public static async getUserAuditLogs(req: AuthRequest, res: Response) {
    try {
      if (!req.user) {
        return res.status(401).json({ message: 'Unauthorized' });
      }
      const targetUserId = String(req.params.userId || req.user.id);
      const role = normalizeRole(req.user.role);
      const isPrivileged = role === 'ROLE_ADMIN' || role === 'ROLE_MANAGER';
      if (!isPrivileged && targetUserId !== String(req.user.id) && targetUserId !== String(req.user.uid || '')) {
        return res.status(403).json({ message: 'Forbidden: Cannot view another member’s activity logs.' });
      }

      const orgId = req.organizationId || (req.user as any).organizationId || 'org_default';
      const logs = (await FirebaseAdminService.getFirestoreAuditLogs(orgId)) || [];
      const filtered = logs.filter((l: any) =>
        String(l.userId || '') === targetUserId ||
        String(l.actorId || '') === targetUserId ||
        String(l.userUid || '') === targetUserId
      );
      return res.json(filtered);
    } catch (err: any) {
      console.error('Error in getUserAuditLogs:', err);
      return res.status(500).json({ error: err.message });
    }
  }

  public static async getRolesMatrix(req: AuthRequest, res: Response) {
    try {
      if (!req.user) return res.status(401).json({ message: 'Unauthorized' });
      const orgId = req.organizationId || (req.user as any).organizationId || 'org_default';
      if (firebaseFirestore) {
        try {
          const doc = await firebaseFirestore.collection('organizationRoles').doc(orgId).get();
          if (doc.exists && Array.isArray(doc.data()?.roles)) {
            return res.json(doc.data()?.roles);
          }
        } catch {}
      }
      return res.json(DEFAULT_ROLES_MATRIX);
    } catch (err: any) {
      return res.status(500).json({ error: err.message });
    }
  }

  public static async updateRolesMatrix(req: AuthRequest, res: Response) {
    try {
      if (!req.user) return res.status(401).json({ message: 'Unauthorized' });
      const orgId = req.organizationId || (req.user as any).organizationId || 'org_default';
      const roles = Array.isArray(req.body) ? req.body : req.body?.roles;
      if (!Array.isArray(roles)) {
        return res.status(400).json({ message: 'Invalid roles payload; expected array.' });
      }
      if (firebaseFirestore) {
        try {
          await firebaseFirestore.collection('organizationRoles').doc(orgId).set({
            roles,
            updatedAt: new Date().toISOString(),
            updatedBy: req.user.email,
          });
        } catch {}
      }
      return res.json(roles);
    } catch (err: any) {
      return res.status(500).json({ error: err.message });
    }
  }

  public static async createAuditLog(req: AuthRequest, res: Response) {
    try {
      if (!req.user) {
        return res.status(401).json({ message: 'Unauthorized' });
      }

      const { action, activity, status } = req.body;
      const orgId = req.organizationId || (req.user as any).organizationId || 'org_default';

      const log = await FirebaseAdminService.createFirestoreAuditLog({
        user: req.user.name || 'Workspace User',
        action: action || 'WORKSPACE_EVENT',
        activity: activity || 'User action executed',
        status: status || 'VERIFIED',
        organizationId: orgId,
        userId: req.user.id,
      });

      return res.status(201).json(log);
    } catch (err: any) {
      console.error('Error in createAuditLog:', err);
      return res.status(500).json({ error: err.message });
    }
  }
}
