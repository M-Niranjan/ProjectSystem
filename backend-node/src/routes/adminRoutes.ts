import { Router } from 'express';
import { TeamController } from '../controllers/teamController';
import { AdminController } from '../controllers/adminController';
import { authenticateToken, requireRole } from '../middleware/auth';
import { resolveOrganization, requireOrganization } from '../middleware/orgContext';
import { Role } from '../models/User';

const router = Router();

router.use(authenticateToken);
router.use(resolveOrganization);
router.use(requireOrganization);

// Admin provisioning routes
router.post('/create-team-leader', requireRole(Role.ROLE_ADMIN), TeamController.createTeamLeader);
router.post('/create-employee', requireRole(Role.ROLE_ADMIN, Role.ROLE_MANAGER), TeamController.createEmployee);

// Security & Audit Logs (stored in Firebase Firestore)
router.get('/audit-logs', requireRole(Role.ROLE_ADMIN, Role.ROLE_MANAGER), AdminController.getAuditLogs);
router.post('/audit-logs', requireRole(Role.ROLE_ADMIN, Role.ROLE_MANAGER), AdminController.createAuditLog);
router.post('/', requireRole(Role.ROLE_ADMIN, Role.ROLE_MANAGER), AdminController.createAuditLog);
router.get('/user/:userId', AdminController.getUserAuditLogs);

// Roles & Permissions matrix
router.get('/roles', requireRole(Role.ROLE_ADMIN, Role.ROLE_MANAGER), AdminController.getRolesMatrix);
router.put('/roles', requireRole(Role.ROLE_ADMIN), AdminController.updateRolesMatrix);

export default router;

