import { Router } from 'express';
import { AttachmentController } from '../controllers/attachmentController';
import { authenticateToken } from '../middleware/auth';
import { resolveOrganization, requireOrganization } from '../middleware/orgContext';
import { upload } from '../middleware/upload';

const router = Router();

router.use(authenticateToken);
router.use(resolveOrganization);
router.use(requireOrganization);

router.post('/upload', upload.single('file'), AttachmentController.uploadFile);
router.get('/task/:taskId', AttachmentController.getTaskAttachments);
router.get('/project/:projectId', AttachmentController.getProjectAttachments);

export default router;
