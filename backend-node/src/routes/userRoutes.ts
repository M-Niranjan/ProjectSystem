import { Router } from 'express';
import { UserController } from '../controllers/userController';
import { TeamController } from '../controllers/teamController';
import { authenticateToken, requireRole } from '../middleware/auth';
import { resolveOrganization, requireOrganization } from '../middleware/orgContext';
import { Role } from '../models/User';

const router = Router();

router.use(authenticateToken);
router.use(resolveOrganization);

router.get('/', requireOrganization, TeamController.getAllMembers);
router.post('/team-leaders', requireOrganization, requireRole(Role.ROLE_ADMIN), TeamController.createTeamLeader);
router.post('/employees', requireOrganization, requireRole(Role.ROLE_ADMIN, Role.ROLE_MANAGER), TeamController.createEmployee);

router.get('/profile', UserController.getCurrentUserProfile);
router.put('/profile', UserController.updateProfile);
router.post('/support-ticket', UserController.submitSupportTicket);
router.get('/:id', requireOrganization, UserController.getUserProfile);

export default router;
