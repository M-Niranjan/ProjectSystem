import { Response } from 'express';
import { Project, Task, User, Role } from '../models';
import { AuthRequest } from '../middleware/auth';
import { ReportService } from '../services/reportService';

export class ReportController {
  public static async getAnalytics(req: AuthRequest, res: Response) {
    try {
      const targetOrgId = req.organizationId;
      if (!targetOrgId) {
        return res.status(400).json({ message: 'Organization context required.' });
      }
      const projectWhere: any = { organizationId: targetOrgId };

      const projects = await Project.findAll({ where: projectWhere });
      const projectIds = projects.map((p) => p.id);
      const tasks = projectIds.length > 0 
        ? await Task.findAll({ where: { projectId: projectIds } }) 
        : [];

      const totalProjects = projects.length;
      const activeProjects = projects.filter((p) => p.status === 'ACTIVE').length;
      const completedProjects = projects.filter((p) => p.status === 'COMPLETED').length;

      const totalTasks = tasks.length;
      const completedTasks = tasks.filter((t) => t.status === 'COMPLETED').length;
      const pendingTasks = totalTasks - completedTasks;

      const statusDistribution: Record<string, number> = {
        BACKLOG: tasks.filter((t) => t.status === 'BACKLOG').length,
        TO_DO: tasks.filter((t) => t.status === 'TO_DO').length,
        IN_PROGRESS: tasks.filter((t) => t.status === 'IN_PROGRESS').length,
        TESTING: tasks.filter((t) => t.status === 'TESTING').length,
        REVIEW: tasks.filter((t) => t.status === 'REVIEW').length,
        COMPLETED: completedTasks,
      };

      const priorityDistribution: Record<string, number> = {
        LOW: tasks.filter((t) => t.priority === 'LOW').length,
        MEDIUM: tasks.filter((t) => t.priority === 'MEDIUM').length,
        HIGH: tasks.filter((t) => t.priority === 'HIGH').length,
        CRITICAL: tasks.filter((t) => t.priority === 'CRITICAL').length,
      };

      const productivityScore = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

      return res.json({
        totalProjects,
        activeProjects,
        completedProjects,
        totalTasks,
        completedTasks,
        pendingTasks,
        statusDistribution,
        priorityDistribution,
        productivityScore,
      });
    } catch (err: any) {
      console.error('Error in getAnalytics:', err);
      return res.status(500).json({ error: err.message });
    }
  }

  public static async downloadPdfReport(req: AuthRequest, res: Response) {
    try {
      if (!req.user) return res.status(401).send('Unauthorized');
      const projectId = parseInt(req.params.projectId);
      const project = await Project.findByPk(projectId, {
        include: [{ model: User, as: 'members', attributes: ['id'], through: { attributes: [] } }],
      });

      if (!project) return res.status(404).send('Project not found');
      if (!req.organizationId || (project.organizationId && project.organizationId !== req.organizationId)) {
        return res.status(403).send('Forbidden: Project belongs to another organization.');
      }
      const isMember = (project as any).members?.some((m: any) => m.id === req.user?.id);
      if (project.ownerId !== req.user.id && !isMember && req.user.role !== Role.ROLE_ADMIN && req.user.role !== Role.ROLE_MANAGER) {
        return res.status(403).send('Forbidden');
      }

      const pdfBuffer = await ReportService.generateProjectPDF(project);

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="Project_Report_${projectId}.pdf"`);
      return res.send(pdfBuffer);
    } catch (err: any) {
      console.error('Error in downloadPdfReport:', err);
      return res.status(500).json({ error: err.message });
    }
  }

  public static async downloadExcelReport(req: AuthRequest, res: Response) {
    try {
      if (!req.user) return res.status(401).send('Unauthorized');
      const projectId = parseInt(req.params.projectId);
      const project = await Project.findByPk(projectId, {
        include: [{ model: User, as: 'members', attributes: ['id'], through: { attributes: [] } }],
      });

      if (!project) return res.status(404).send('Project not found');
      if (!req.organizationId || (project.organizationId && project.organizationId !== req.organizationId)) {
        return res.status(403).send('Forbidden: Project belongs to another organization.');
      }
      const isMember = (project as any).members?.some((m: any) => m.id === req.user?.id);
      if (project.ownerId !== req.user.id && !isMember && req.user.role !== Role.ROLE_ADMIN && req.user.role !== Role.ROLE_MANAGER) {
        return res.status(403).send('Forbidden');
      }

      const csvContent = ReportService.generateProjectCSV(project);

      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', `attachment; filename="Project_Report_${projectId}.csv"`);
      return res.send(csvContent);
    } catch (err: any) {
      console.error('Error in downloadExcelReport:', err);
      return res.status(500).json({ error: err.message });
    }
  }
}
