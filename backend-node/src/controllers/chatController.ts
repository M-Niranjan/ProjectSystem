import { Response } from 'express';
import { ChatMessage, User, Project, Role } from '../models';
import { AuthRequest } from '../middleware/auth';

export class ChatController {
  private static async verifyProjectAccess(req: AuthRequest, projectId: number): Promise<{ project?: Project; errorStatus?: number; errorMessage?: string }> {
    const project = await Project.findByPk(projectId, {
      include: [{ model: User, as: 'members', attributes: ['id'], through: { attributes: [] } }],
    });
    if (!project) return { errorStatus: 404, errorMessage: 'Project not found' };
    if (!req.organizationId || (project.organizationId && project.organizationId !== req.organizationId)) {
      return { errorStatus: 403, errorMessage: 'Forbidden: Project belongs to another organization.' };
    }
    const isOwner = project.ownerId === req.user?.id;
    const isMember = (project as any).members?.some((m: any) => m.id === req.user?.id);
    if (!isOwner && !isMember && req.user?.role !== Role.ROLE_ADMIN) {
      return { errorStatus: 403, errorMessage: 'Forbidden: You are not a member of this project.' };
    }
    return { project };
  }

  public static async getProjectMessages(req: AuthRequest, res: Response) {
    try {
      if (!req.user) return res.status(401).send('Unauthorized');
      const projectId = parseInt(req.params.projectId);
      const access = await ChatController.verifyProjectAccess(req, projectId);
      if (access.errorStatus) {
        return res.status(access.errorStatus).send(access.errorMessage);
      }
      const messages = await ChatMessage.findAll({
        where: { projectId },
        include: [
          { model: User, as: 'sender', attributes: { exclude: ['password'] } },
          { model: Project, as: 'project' },
        ],
        order: [['createdAt', 'ASC']],
      });
      return res.json(messages);
    } catch (err: any) {
      console.error('Error in getProjectMessages:', err);
      return res.status(500).json({ error: err.message });
    }
  }

  public static async sendMessage(req: AuthRequest, res: Response) {
    try {
      if (!req.user) return res.status(401).send('Unauthorized');

      const { content, project, projectId, fileUrl } = req.body;
      const targetProjectId = projectId || (project ? project.id : null);

      if (!targetProjectId) {
        return res.status(400).send('Project ID is required');
      }

      const access = await ChatController.verifyProjectAccess(req, Number(targetProjectId));
      if (access.errorStatus) {
        return res.status(access.errorStatus).send(access.errorMessage);
      }

      const msg = await ChatMessage.create({
        content: content || '',
        senderId: req.user.id,
        projectId: targetProjectId,
        fileUrl,
      });

      const savedMsg = await ChatMessage.findByPk(msg.id, {
        include: [
          { model: User, as: 'sender', attributes: { exclude: ['password'] } },
          { model: Project, as: 'project' },
        ],
      });

      return res.json(savedMsg);
    } catch (err: any) {
      console.error('Error in sendMessage:', err);
      return res.status(500).json({ error: err.message });
    }
  }
}
