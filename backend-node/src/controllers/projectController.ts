import { Response } from 'express';
import { Project, User, Role } from '../models';
import { AuthRequest, normalizeRole } from '../middleware/auth';
import { Op } from 'sequelize';
import { FirebaseAdminService } from '../config/firebaseAdmin';
import { NotificationService } from '../services/notificationService';

export class ProjectController {
  public static async getProjects(req: AuthRequest, res: Response) {
    try {
      if (!req.user) return res.status(401).send('Unauthorized');

      const userId = req.user.id;

      // Fetch projects scoped to active organization
      const targetOrgId = req.organizationId;
      if (!targetOrgId) {
        return res.status(400).json({ message: 'Organization context required.' });
      }
      const whereClause: any = { organizationId: targetOrgId };

      const projects = await Project.findAll({
        where: whereClause,
        include: [
          { model: User, as: 'owner', attributes: { exclude: ['password'] } },
          { model: User, as: 'members', attributes: { exclude: ['password'] }, through: { attributes: [] } },
        ],
        order: [['createdAt', 'DESC']],
      });

      // Filter accessible projects
      const userProjects = projects.filter((p) => {
        const isOwner = p.ownerId === userId;
        const isMember = (p as any).members?.some((m: any) => m.id === userId);
        return isOwner || isMember || req.user?.role === Role.ROLE_ADMIN;
      });

      return res.json(userProjects);
    } catch (err: any) {
      console.error('Error in getProjects:', err);
      return res.status(500).json({ error: err.message });
    }
  }

  public static async getProjectById(req: AuthRequest, res: Response) {
    try {
      if (!req.user) return res.status(401).send('Unauthorized');

      const id = parseInt(req.params.id);
      const project = await Project.findByPk(id, {
        include: [
          { model: User, as: 'owner', attributes: { exclude: ['password'] } },
          { model: User, as: 'members', attributes: { exclude: ['password'] }, through: { attributes: [] } },
        ],
      });

      if (!project) {
        return res.status(404).send('Project not found');
      }

      const targetOrgId = req.organizationId;
      if (!targetOrgId || (project.organizationId && project.organizationId !== targetOrgId)) {
        return res.status(403).send('Forbidden: Project belongs to another organization.');
      }

      const isOwner = project.ownerId === req.user.id;
      const isMember = (project as any).members?.some((m: any) => m.id === req.user?.id);

      if (!isOwner && !isMember && req.user.role !== Role.ROLE_ADMIN) {
        return res.status(403).send('Forbidden');
      }

      return res.json(project);
    } catch (err: any) {
      console.error('Error in getProjectById:', err);
      return res.status(500).json({ error: err.message });
    }
  }

  public static async createProject(req: AuthRequest, res: Response) {
    try {
      if (!req.user) return res.status(401).json({ message: 'Unauthorized' });

      const effectiveRole = normalizeRole(req.orgRole || req.user.role);
      if (!effectiveRole || !['ROLE_ADMIN', 'ROLE_MANAGER'].includes(effectiveRole)) {
        return res.status(403).json({ message: 'Forbidden: Only Administrators and Team Leaders can create projects.' });
      }
      if (req.orgMembership && (req.orgMembership.active === false || String(req.orgMembership.status || 'active').toLowerCase() !== 'active')) {
        return res.status(403).json({ message: 'Forbidden: Active organization membership required to create projects.' });
      }

      const targetOrgId = req.organizationId;
      if (!targetOrgId) {
        return res.status(400).json({ message: 'Organization context required.' });
      }
      const { name, description, status, priority, budget, spent, deadline, colorLabel } = req.body;
      const cleanName = typeof name === 'string' && name.trim() ? name.trim() : 'New Project';

      // Ensure a local SQLite owner row exists (serverless / Firebase-only Team Leaders may have id=900000)
      let sqlOwnerId = req.user.id;
      let ownerUser = typeof sqlOwnerId === 'number' && sqlOwnerId > 0 ? await User.findByPk(sqlOwnerId) : null;
      if (!ownerUser && req.user.email) {
        ownerUser = await User.findOne({ where: { email: req.user.email.toLowerCase() } });
      }
      if (!ownerUser && req.user.email) {
        const mappedRole = effectiveRole === 'ROLE_ADMIN' ? Role.ROLE_ADMIN : Role.ROLE_MANAGER;
        ownerUser = await User.create({
          email: req.user.email.toLowerCase(),
          name: req.user.name || req.user.email.split('@')[0],
          role: mappedRole,
          status: 'active',
          organizationId: targetOrgId,
          password: 'OAUTH_MANAGED_NO_LOCAL_PASSWORD',
        });
      }
      if (ownerUser) {
        sqlOwnerId = ownerUser.id;
      }

      const project = await Project.create({
        name: cleanName,
        description,
        status: status || 'PLANNING',
        priority: priority || 'MEDIUM',
        budget: budget ? Number(budget) : 0,
        spent: spent ? Number(spent) : 0,
        deadline,
        colorLabel,
        ownerId: sqlOwnerId,
        organizationId: targetOrgId,
      });

      const fullProject = await Project.findByPk(project.id, {
        include: [
          { model: User, as: 'owner', attributes: { exclude: ['password'] } },
          { model: User, as: 'members', attributes: { exclude: ['password'] }, through: { attributes: [] } },
        ],
      });

      // Synchronize and persist directly to Firebase Firestore
      try {
        await FirebaseAdminService.createFirestoreProject(project.id, {
          id: String(project.id),
          name: project.name,
          description: project.description,
          status: project.status,
          priority: project.priority,
          budget: project.budget,
          spent: project.spent,
          deadline: project.deadline,
          colorLabel: project.colorLabel,
          ownerId: project.ownerId,
          organizationId: project.organizationId,
          owner: (fullProject as any)?.owner ? { id: (fullProject as any).owner.id, name: (fullProject as any).owner.name, email: (fullProject as any).owner.email } : null,
          createdAt: project.createdAt,
        });

        await FirebaseAdminService.createFirestoreAuditLog({
          user: req.user?.name || 'Team Leader',
          action: 'PROJECT_CREATED',
          activity: `${req.user?.name || 'User'} created Project ${project.name}`,
          status: 'VERIFIED',
          organizationId: targetOrgId,
          userId: req.user?.id,
        });
      } catch (fErr) {
        console.warn('Firestore project sync warning:', fErr);
      }

      return res.status(201).json(fullProject);
    } catch (err: any) {
      console.error('Error in createProject:', err);
      return res.status(500).json({ message: err?.message || 'Unable to create project.', error: err?.message });
    }
  }

  public static async updateProject(req: AuthRequest, res: Response) {
    try {
      if (!req.user) return res.status(401).send('Unauthorized');

      const id = parseInt(req.params.id);
      const project = await Project.findByPk(id);

      if (!project) return res.status(404).send('Project not found');
      if (!req.organizationId || (project.organizationId && project.organizationId !== req.organizationId)) {
        return res.status(403).send('Forbidden: Project belongs to another organization.');
      }

      if (project.ownerId !== req.user.id && req.user.role !== Role.ROLE_ADMIN) {
        return res.status(403).send('Only owner can update project');
      }

      const { name, description, status, priority, budget, spent, deadline, colorLabel } = req.body;

      if (name !== undefined) project.name = name;
      if (description !== undefined) project.description = description;
      if (status !== undefined) project.status = status;
      if (priority !== undefined) project.priority = priority;
      if (budget !== undefined) project.budget = Number(budget);
      if (spent !== undefined) project.spent = Number(spent);
      if (deadline !== undefined) project.deadline = deadline;
      if (colorLabel !== undefined) project.colorLabel = colorLabel;

      await project.save();

      const updatedProject = await Project.findByPk(id, {
        include: [
          { model: User, as: 'owner', attributes: { exclude: ['password'] } },
          { model: User, as: 'members', attributes: { exclude: ['password'] }, through: { attributes: [] } },
        ],
      });

      // Synchronize update to Firebase Firestore
      try {
        await FirebaseAdminService.updateFirestoreProject(id, {
          name: project.name,
          description: project.description,
          status: project.status,
          priority: project.priority,
          budget: project.budget,
          spent: project.spent,
          deadline: project.deadline,
          colorLabel: project.colorLabel,
        });
      } catch (fErr) {
        console.warn('Firestore project update warning:', fErr);
      }

      return res.json(updatedProject);
    } catch (err: any) {
      console.error('Error in updateProject:', err);
      return res.status(500).json({ error: err.message });
    }
  }

  public static async deleteProject(req: AuthRequest, res: Response) {
    try {
      if (!req.user) return res.status(401).send('Unauthorized');

      const id = parseInt(req.params.id);
      const project = await Project.findByPk(id);

      if (!project) return res.status(404).send('Project not found');
      if (!req.organizationId || (project.organizationId && project.organizationId !== req.organizationId)) {
        return res.status(403).send('Forbidden: Project belongs to another organization.');
      }

      if (project.ownerId !== req.user.id && req.user.role !== Role.ROLE_ADMIN) {
        return res.status(403).send('Only owner can delete project');
      }

      await project.destroy();

      // Synchronize deletion in Firebase Firestore
      try {
        await FirebaseAdminService.deleteFirestoreProject(id);
      } catch (fErr) {
        console.warn('Firestore project deletion warning:', fErr);
      }

      return res.json({ success: true });
    } catch (err: any) {
      console.error('Error in deleteProject:', err);
      return res.status(500).json({ error: err.message });
    }
  }

  public static async toggleFavorite(req: AuthRequest, res: Response) {
    try {
      if (!req.user) return res.status(401).send('Unauthorized');
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) return res.status(400).send('Invalid project ID');

      const project = await Project.findByPk(id, {
        include: [{ model: User, as: 'members', attributes: ['id'], through: { attributes: [] } }],
      });
      if (!project) return res.status(404).send('Project not found');
      if (!req.organizationId || (project.organizationId && project.organizationId !== req.organizationId)) {
        return res.status(403).send('Forbidden: Project belongs to another organization');
      }
      const isOwner = project.ownerId === req.user.id;
      const isMember = (project as any).members?.some((m: any) => m.id === req.user?.id);
      if (!isOwner && !isMember && req.user.role !== Role.ROLE_ADMIN) {
        return res.status(403).send('Forbidden');
      }

      project.isFavorite = !project.isFavorite;
      await project.save();

      return res.json(project);
    } catch (err: any) {
      console.error('Error in toggleFavorite:', err);
      return res.status(500).json({ error: err.message });
    }
  }

  public static async addMember(req: AuthRequest, res: Response) {
    try {
      if (!req.user) return res.status(401).send('Unauthorized');

      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) return res.status(400).send('Invalid project ID');

      const queryEmail = req.query.email ? String(req.query.email).trim() : '';
      const bodyEmails: string[] = Array.isArray(req.body)
        ? req.body
        : Array.isArray(req.body?.invitedEmails)
        ? req.body.invitedEmails
        : req.body?.email
        ? [String(req.body.email)]
        : [];
      const emailsToAdd = Array.from(
        new Set([...(queryEmail ? [queryEmail] : []), ...bodyEmails].map((e) => e.trim().toLowerCase()).filter(Boolean))
      );

      if (emailsToAdd.length === 0) {
        return res.status(400).send('At least one member email is required');
      }

      const project = await Project.findByPk(id);
      if (!project) return res.status(404).send('Project not found');
      if (req.organizationId && project.organizationId && project.organizationId !== req.organizationId) {
        return res.status(403).send('Forbidden: Project belongs to another organization');
      }

      if (project.ownerId !== req.user.id && req.user.role !== Role.ROLE_ADMIN) {
        return res.status(403).send('Only owner can add members');
      }

      const targetOrgId = project.organizationId || req.organizationId || 'org_default';
      let addedCount = 0;

      for (const emailAddr of emailsToAdd) {
        const userToAdd = await User.findOne({ where: { email: emailAddr } });
        if (!userToAdd) {
          if (emailsToAdd.length === 1) {
            return res.status(404).send(`User not found with email: ${emailAddr}`);
          }
          continue;
        }
        // Prevent cross-organization user enumeration or membership injection
        let belongsToOrg = userToAdd.organizationId === targetOrgId;
        if (!belongsToOrg) {
          try {
            const mList = await FirebaseAdminService.getUserOrgMemberships(String(userToAdd.id), userToAdd.email);
            belongsToOrg = mList.some(m => m.organizationId === targetOrgId && String(m.status || 'active').toLowerCase() === 'active');
          } catch {}
        }
        if (!belongsToOrg) {
          if (emailsToAdd.length === 1) {
            return res.status(403).send('Forbidden: User does not belong to this organization.');
          }
          continue;
        }
        await (project as any).addMember(userToAdd);
        addedCount++;

        await NotificationService.sendNotification({
          recipientUid: (userToAdd as any).uid || String(userToAdd.id),
          recipientId: userToAdd.id,
          recipientEmail: userToAdd.email,
          senderUid: req.firebaseUid || String(req.user.id),
          senderName: req.user.name || 'Project Lead',
          organizationId: targetOrgId,
          type: 'PROJECT_MEMBER_ADDED',
          title: 'Added to Project',
          message: `You have been added to project "${project.name}" by ${req.user.name || 'Project Lead'}.`,
          entityId: project.id,
          entityType: 'project',
          projectId: project.id,
          actionUrl: `/projects?projectId=${project.id}`,
          eventId: `PROJECT_${project.id}_MEMBER_ADD_${userToAdd.id}`,
        });
      }

      if (addedCount === 0 && emailsToAdd.length > 0) {
        return res.status(404).send('No matching workspace users found for provided email(s)');
      }

      const updatedProject = await Project.findByPk(id, {
        include: [
          { model: User, as: 'owner', attributes: { exclude: ['password'] } },
          { model: User, as: 'members', attributes: { exclude: ['password'] }, through: { attributes: [] } },
        ],
      });

      return res.json(updatedProject);
    } catch (err: any) {
      console.error('Error in addMember:', err);
      return res.status(500).json({ error: err.message });
    }
  }

  public static async removeMember(req: AuthRequest, res: Response) {
    try {
      if (!req.user) return res.status(401).send('Unauthorized');

      const id = parseInt(req.params.id);
      const userId = parseInt(req.params.userId);

      const project = await Project.findByPk(id);
      if (!project) return res.status(404).send('Project not found');
      if (!req.organizationId || (project.organizationId && project.organizationId !== req.organizationId)) {
        return res.status(403).send('Forbidden: Project belongs to another organization');
      }

      if (project.ownerId !== req.user.id && req.user.role !== Role.ROLE_ADMIN) {
        return res.status(403).send('Only owner can remove members');
      }

      const userToRemove = await User.findByPk(userId);
      if (!userToRemove) return res.status(404).send(`User not found with ID: ${userId}`);

      await (project as any).removeMember(userToRemove);

      // Targeted notification to removed member
      const targetOrgId = project.organizationId || req.organizationId || 'org_default';
      await NotificationService.sendNotification({
        recipientUid: (userToRemove as any).uid || String(userToRemove.id),
        recipientId: userToRemove.id,
        recipientEmail: userToRemove.email,
        senderUid: req.firebaseUid || String(req.user.id),
        senderName: req.user.name || 'Project Lead',
        organizationId: targetOrgId,
        type: 'PROJECT_MEMBER_REMOVED',
        title: 'Removed from Project',
        message: `You were removed from project "${project.name}".`,
        entityId: project.id,
        entityType: 'project',
        projectId: project.id,
        actionUrl: `/projects`,
        eventId: `PROJECT_${project.id}_MEMBER_REM_${userToRemove.id}`,
      });

      const updatedProject = await Project.findByPk(id, {
        include: [
          { model: User, as: 'owner', attributes: { exclude: ['password'] } },
          { model: User, as: 'members', attributes: { exclude: ['password'] }, through: { attributes: [] } },
        ],
      });

      return res.json(updatedProject);
    } catch (err: any) {
      console.error('Error in removeMember:', err);
      return res.status(500).json({ error: err.message });
    }
  }
}
