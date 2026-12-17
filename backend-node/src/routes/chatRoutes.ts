import { Router } from 'express';
import { ChatController } from '../controllers/chatController';
import { authenticateToken } from '../middleware/auth';
import { resolveOrganization, requireOrganization } from '../middleware/orgContext';

const router = Router();

router.use(authenticateToken);
router.use(resolveOrganization);
router.use(requireOrganization);

router.get('/project/:projectId', ChatController.getProjectMessages);
router.post('/', ChatController.sendMessage);

export default router;
