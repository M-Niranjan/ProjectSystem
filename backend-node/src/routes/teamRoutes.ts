import { Router } from 'express';
import { TeamController } from '../controllers/teamController';
import { authenticateToken, requireRole } from '../middleware/auth';
import { resolveOrganization, requireOrganization } from '../middleware/orgContext';
import { createRateLimiter } from '../middleware/security';
import { Role } from '../models/User';

const router = Router();
const roleChangeLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 30,
  keyPrefix: 'role-change',
  message: 'Too many role update requests. Please wait a moment and try again.',
});

// Automatically authenticate and resolve organization context for all team routes
router.use(authenticateToken);
router.use(resolveOrganization);

// Provisioning Routes
router.post('/create-team-leader', requireRole(Role.ROLE_ADMIN), TeamController.createTeamLeader);
router.post('/create-employee', requireRole(Role.ROLE_ADMIN, Role.ROLE_MANAGER), TeamController.createEmployee);
router.post('/', requireRole(Role.ROLE_ADMIN, Role.ROLE_MANAGER), TeamController.createMember);

// Team Leader -> Invite Teammate Routes
router.get('/invitations', requireRole(Role.ROLE_ADMIN, Role.ROLE_MANAGER), TeamController.getInvitations);
router.get('/eligible-teammates', requireRole(Role.ROLE_MANAGER, Role.ROLE_ADMIN), TeamController.getEligibleTeammates);
router.post('/invite-teammates', requireRole(Role.ROLE_MANAGER, Role.ROLE_ADMIN), TeamController.inviteTeammates);
router.post('/invite', requireRole(Role.ROLE_MANAGER, Role.ROLE_ADMIN), TeamController.inviteTeammates);
router.post('/remove-teammate', requireRole(Role.ROLE_MANAGER, Role.ROLE_ADMIN), TeamController.removeTeammate);

router.get('/', TeamController.getAllMembers);
router.post('/resend-invitation', requireRole(Role.ROLE_ADMIN, Role.ROLE_MANAGER), TeamController.resendInvitation);
router.put('/:id/role', roleChangeLimiter, requireRole(Role.ROLE_ADMIN), TeamController.updateMemberRole);
router.put('/:id/status', requireRole(Role.ROLE_ADMIN, Role.ROLE_MANAGER), TeamController.updateMemberStatus);
router.post('/:id/deactivate', requireRole(Role.ROLE_ADMIN, Role.ROLE_MANAGER), TeamController.deactivateMember);
router.put('/:id', requireRole(Role.ROLE_ADMIN, Role.ROLE_MANAGER), TeamController.updateMemberDetails);
router.get('/deletion-jobs/:jobId', requireOrganization, requireRole(Role.ROLE_ADMIN), TeamController.getDeletionJobStatus);
router.post('/bulk-delete', requireOrganization, requireRole(Role.ROLE_ADMIN), TeamController.bulkDeleteMembers);
router.delete('/:id', requireOrganization, requireRole(Role.ROLE_ADMIN), TeamController.deleteMember);

export default router;
