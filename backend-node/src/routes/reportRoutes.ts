import { Router } from 'express';
import { ReportController } from '../controllers/reportController';
import { authenticateToken } from '../middleware/auth';
import { resolveOrganization, requireOrganization } from '../middleware/orgContext';

const router = Router();

router.use(authenticateToken);
router.use(resolveOrganization);
router.use(requireOrganization);

router.get('/analytics', ReportController.getAnalytics);
router.get('/project/:projectId/pdf', ReportController.downloadPdfReport);
router.get('/project/:projectId/excel', ReportController.downloadExcelReport);

export default router;
