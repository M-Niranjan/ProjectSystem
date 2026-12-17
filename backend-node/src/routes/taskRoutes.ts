import { Router } from 'express';
import { TaskController } from '../controllers/taskController';
import { AttachmentController } from '../controllers/attachmentController';
import { authenticateToken } from '../middleware/auth';
import { resolveOrganization, requireOrganization } from '../middleware/orgContext';
import { uploadPdf } from '../middleware/upload';

const router = Router();

router.use(authenticateToken);
router.use(resolveOrganization);
router.use(requireOrganization);

router.post('/ai/predict-priority', TaskController.predictPriority);
router.post('/ai/estimate-duration', TaskController.estimateDuration);

router.get('/', TaskController.getAllTasks);
router.get('/project/:projectId', TaskController.getProjectTasks);
router.get('/:id', TaskController.getTaskById);
router.post('/', TaskController.createTask);
router.put('/:id', TaskController.updateTask);
router.put('/:id/status', TaskController.updateTask);
router.delete('/:id', TaskController.deleteTask);

router.get('/:id/attachments', AttachmentController.getTaskAttachments);
router.get('/:id/comments', authenticateToken, TaskController.getComments);
router.post('/:id/comments', authenticateToken, TaskController.addComment);

router.post('/:id/timer', authenticateToken, TaskController.updateTimer);
router.get('/:id/ai-subtasks', authenticateToken, TaskController.getAiSubtasks);

router.post('/:id/dependencies/:depId', authenticateToken, TaskController.addDependency);
router.delete('/:id/dependencies/:depId', authenticateToken, TaskController.removeDependency);

// PDF Task Evidence & Step Verification endpoints
router.post('/:id/steps/:stepId/upload-pdf', authenticateToken, uploadPdf.single('file'), TaskController.uploadTaskPdf);
router.get('/:id/steps/:stepId/submissions', authenticateToken, TaskController.getStepSubmissions);
router.post('/:id/steps/:stepId/review', authenticateToken, TaskController.reviewStepSubmission);

export default router;
