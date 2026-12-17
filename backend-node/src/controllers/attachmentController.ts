import { Response } from 'express';
import fs from 'fs';
import { Attachment, User, Task, Project } from '../models';
import { AuthRequest } from '../middleware/auth';
import { validateFileSignature } from '../middleware/upload';
import { signUploadPath } from '../utils/signedUrls';

export class AttachmentController {
  public static async uploadFile(req: AuthRequest, res: Response) {
    try {
      if (!req.user) return res.status(401).send('Unauthorized');
      if (!req.file) return res.status(400).send('File is empty');

      const { taskId, projectId } = req.body;
      const file = req.file;
      const targetOrgId = req.organizationId || 'org_default';

      if (!validateFileSignature(file.path, file.originalname)) {
        try { fs.unlinkSync(file.path); } catch {}
        return res.status(400).json({ message: 'Invalid file signature: file contents do not match its extension.' });
      }

      if (projectId) {
        const proj = await Project.findByPk(Number(projectId));
        if (!proj) {
          try { fs.unlinkSync(file.path); } catch {}
          return res.status(404).json({ message: 'Project not found' });
        }
        if (proj.organizationId && proj.organizationId !== targetOrgId) {
          try { fs.unlinkSync(file.path); } catch {}
          return res.status(403).json({ message: 'Forbidden: Project belongs to another organization' });
        }
      }

      if (taskId) {
        const task: any = await Task.findByPk(Number(taskId), {
          include: [{ model: Project, as: 'project' }],
        });
        if (!task) {
          try { fs.unlinkSync(file.path); } catch {}
          return res.status(404).json({ message: 'Task not found' });
        }
        if (task.project?.organizationId && task.project.organizationId !== targetOrgId) {
          try { fs.unlinkSync(file.path); } catch {}
          return res.status(403).json({ message: 'Forbidden: Task belongs to another organization' });
        }
      }

      const stableUrl = `/uploads/${file.filename}`;
      const signedRelativeUrl = signUploadPath(file.filename, targetOrgId);
      const fileUrl = signedRelativeUrl;

      let resolvedUploadedById: number | null = typeof req.user.id === 'number' && req.user.id !== 900000 ? req.user.id : null;
      if (req.user.email) {
        const sqlUser = await User.findOne({ where: { email: req.user.email.toLowerCase() } }).catch(() => null);
        if (sqlUser) {
          resolvedUploadedById = sqlUser.id;
        }
      }

      let fullAttachment = null;
      if (resolvedUploadedById) {
        try {
          const attachment = await Attachment.create({
            fileName: file.originalname,
            fileUrl: stableUrl,
            fileType: file.mimetype,
            taskId: taskId ? Number(taskId) : null,
            projectId: projectId ? Number(projectId) : null,
            uploadedById: resolvedUploadedById,
          });

          fullAttachment = await Attachment.findByPk(attachment.id, {
            include: [
              { model: User, as: 'uploadedBy', attributes: { exclude: ['password'] } },
            ],
          });
        } catch (dbErr) {
          console.warn('Attachment table insertion notice (file is saved safely on disk):', dbErr);
        }
      }

      return res.json({
        ...(fullAttachment ? fullAttachment.toJSON() : {}),
        id: fullAttachment?.id || Date.now(),
        fileName: file.originalname,
        fileUrl,
        url: fileUrl,
        relativeUrl: signedRelativeUrl,
        fileType: file.mimetype,
        size: file.size,
      });
    } catch (err: any) {
      console.error('Error in uploadFile:', err);
      return res.status(500).json({ error: err.message });
    }
  }

  public static async getTaskAttachments(req: AuthRequest, res: Response) {
    try {
      const taskId = parseInt(req.params.taskId);
      const task: any = await Task.findByPk(taskId, {
        include: [{ model: Project, as: 'project' }],
      });
      if (!task) return res.status(404).json({ message: 'Task not found' });
      if (task.project?.organizationId && req.organizationId && task.project.organizationId !== req.organizationId) {
        return res.status(403).json({ message: 'Access denied' });
      }
      const attachments = await Attachment.findAll({
        where: { taskId },
        include: [
          { model: User, as: 'uploadedBy', attributes: { exclude: ['password'] } },
        ],
      });
      return res.json(attachments);
    } catch (err: any) {
      console.error('Error in getTaskAttachments:', err);
      return res.status(500).json({ error: err.message });
    }
  }

  public static async getProjectAttachments(req: AuthRequest, res: Response) {
    try {
      const projectId = parseInt(req.params.projectId);
      const project: any = await Project.findByPk(projectId);
      if (!project) return res.status(404).json({ message: 'Project not found' });
      if (project.organizationId && req.organizationId && project.organizationId !== req.organizationId) {
        return res.status(403).json({ message: 'Access denied' });
      }
      const attachments = await Attachment.findAll({
        where: { projectId },
        include: [
          { model: User, as: 'uploadedBy', attributes: { exclude: ['password'] } },
        ],
      });
      return res.json(attachments);
    } catch (err: any) {
      console.error('Error in getProjectAttachments:', err);
      return res.status(500).json({ error: err.message });
    }
  }
}
