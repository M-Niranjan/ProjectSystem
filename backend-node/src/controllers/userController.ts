import { Response } from 'express';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { User } from '../models/User';
import { AuthRequest } from '../middleware/auth';
import { FirebaseAdminService, firebaseFirestore, FieldValue, firebaseAdminAuth } from '../config/firebaseAdmin';

export class UserController {
  public static async getCurrentUserProfile(req: AuthRequest, res: Response) {
    try {
      if (!req.user) return res.status(401).json({ message: 'Unauthorized' });
      const user = await User.findByPk(req.user.id, {
        attributes: { exclude: ['password', 'otp', 'otpExpiresAt'] },
      });
      if (!user) return res.status(404).json({ message: 'User profile not found' });
      const obj: any = user.toJSON();
      if (typeof obj.preferences === 'string') {
        try {
          obj.preferences = JSON.parse(obj.preferences);
        } catch {}
      }
      return res.json(obj);
    } catch (err: any) {
      console.error('Error in getCurrentUserProfile:', err);
      return res.status(500).json({ error: err.message });
    }
  }

  public static async getUserProfile(req: AuthRequest, res: Response) {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ message: 'Invalid user ID' });
      }
      const user = await User.findByPk(id, {
        attributes: { exclude: ['password', 'otp', 'otpExpiresAt', 'resumeBase64'] },
      });

      if (!user) {
        return res.status(404).json({ message: `User not found: ${id}` });
      }

      if (
        req.organizationId &&
        user.organizationId &&
        user.organizationId !== req.organizationId &&
        !req.user?.platformAdmin
      ) {
        let sameOrgViaFirestore = false;
        try {
          const mList = await FirebaseAdminService.getUserOrgMemberships(String(user.id), user.email);
          sameOrgViaFirestore = mList.some(
            m => m.organizationId === req.organizationId && String(m.status || 'active').toLowerCase() === 'active'
          );
        } catch {}
        if (!sameOrgViaFirestore) {
          return res.status(403).json({ message: 'Forbidden: User belongs to another organization.' });
        }
      }

      const obj: any = user.toJSON();
      if (typeof obj.preferences === 'string') {
        try {
          obj.preferences = JSON.parse(obj.preferences);
        } catch {}
      }

      return res.json(obj);
    } catch (err: any) {
      console.error('Error in getUserProfile:', err);
      return res.status(500).json({ error: err.message });
    }
  }

  public static async updateProfile(req: AuthRequest, res: Response) {
    try {
      if (!req.user) {
        return res.status(401).send('Current user not found');
      }

      let user = await User.findByPk(req.user.id);
      if (!user && req.user.email) {
        user = await User.findOne({ where: { email: req.user.email.toLowerCase() } });
      }
      if (!user && req.user.email) {
        user = await User.create({
          email: req.user.email.toLowerCase(),
          name: req.user.name || 'User',
          role: (req.user.role as any) || 'ROLE_EMPLOYEE',
          password: await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 10),
          status: 'active',
          organizationId: req.organizationId || req.user.organizationId || 'org_default',
        });
      }
      if (!user) {
        return res.status(404).send('Current user not found');
      }

      const profileDetails = req.body;

      if (profileDetails.email && profileDetails.email.trim()) {
        const newEmail = profileDetails.email.trim().toLowerCase();
        if (newEmail !== user.email.toLowerCase()) {
          const exists = await User.findOne({ where: { email: newEmail } });
          if (exists) {
            return res.status(400).send('Email address already in use by another user!');
          }
          user.email = newEmail;
        }
      }

      if (profileDetails.name !== undefined) user.name = profileDetails.name;
      if (profileDetails.designation !== undefined) user.designation = profileDetails.designation;
      if (profileDetails.department !== undefined) user.department = profileDetails.department;
      if (profileDetails.experience !== undefined) user.experience = profileDetails.experience;
      if (profileDetails.skills !== undefined) user.skills = profileDetails.skills;
      if (profileDetails.gender !== undefined) user.gender = profileDetails.gender;
      if (profileDetails.profilePhoto !== undefined) user.profilePhoto = profileDetails.profilePhoto;
      if (profileDetails.phone !== undefined) user.phone = profileDetails.phone;
      if (profileDetails.githubUrl !== undefined) user.githubUrl = profileDetails.githubUrl;
      if (profileDetails.portfolioUrl !== undefined) user.portfolioUrl = profileDetails.portfolioUrl;
      if (profileDetails.bio !== undefined) user.bio = profileDetails.bio;
      if (profileDetails.education !== undefined) user.education = profileDetails.education;
      if (profileDetails.resumeBase64 !== undefined) user.resumeBase64 = profileDetails.resumeBase64;
      if (profileDetails.resumeFileName !== undefined) user.resumeFileName = profileDetails.resumeFileName;

      if (profileDetails.preferences !== undefined) {
        user.preferences = typeof profileDetails.preferences === 'object'
          ? JSON.stringify(profileDetails.preferences)
          : String(profileDetails.preferences);
      }

      if (profileDetails.password && profileDetails.password.trim()) {
        const currentPwd = String(profileDetails.currentPassword || '').trim();
        if (!currentPwd) {
          return res.status(400).json({ message: 'Current password is required to set a new password.' });
        }
        const isValid = await bcrypt.compare(currentPwd, user.password);
        if (!isValid) {
          return res.status(403).json({ message: 'Current password is incorrect.' });
        }
        const nextPwd = profileDetails.password.trim();
        if (nextPwd.length < 6) {
          return res.status(400).json({ message: 'New password must be at least 6 characters long.' });
        }
        if (firebaseAdminAuth) {
          const fbAuthUser = await FirebaseAdminService.getAuthUserByEmail(user.email).catch(() => null);
          if (fbAuthUser?.uid) {
            await FirebaseAdminService.updateAuthUserPassword(fbAuthUser.uid, nextPwd);
            await firebaseAdminAuth.revokeRefreshTokens(fbAuthUser.uid).catch(() => {});
          }
        }
        user.password = await bcrypt.hash(nextPwd, 10);
        user.tokenVersion = (user.tokenVersion ?? 0) + 1;
      }

      await user.save();

      // Sync to Firestore user document if available (strip undefined keys to avoid Firestore runtime rejection)
      const resolvedUid = req.firebaseUid || req.user.uid || String(user.id);
      try {
        const rawFsPayload: Record<string, any> = {
          name: user.name,
          designation: user.designation,
          department: user.department,
          phone: user.phone,
          bio: user.bio,
          skills: user.skills,
          profilePhoto: user.profilePhoto,
          preferences: profileDetails.preferences,
        };
        const fsPayload = Object.fromEntries(
          Object.entries(rawFsPayload).filter(([, value]) => value !== undefined)
        );
        await FirebaseAdminService.setFirestoreUserDoc(resolvedUid, fsPayload);
      } catch (fe) {
        // Firestore sync is non-blocking
      }

      const userObj: any = user.toJSON();
      delete userObj.password;

      // Parse JSON preferences if available
      if (userObj.preferences) {
        try {
          userObj.preferences = JSON.parse(userObj.preferences);
        } catch {}
      }

      return res.json(userObj);
    } catch (err: any) {
      console.error('Error in updateProfile:', err);
      return res.status(500).json({ error: err.message });
    }
  }

  public static async submitSupportTicket(req: AuthRequest, res: Response) {
    try {
      if (!req.user) {
        return res.status(401).json({ message: 'Authentication required.' });
      }

      const { title, category, severity, description, attachmentName, attachmentBase64 } = req.body;
      if (!title || !description) {
        return res.status(400).json({ message: 'Title and description are required for support tickets.' });
      }

      const ticketId = `TKT-${Math.floor(1000 + Math.random() * 9000)}-${Date.now().toString().slice(-4)}`;
      const newTicket = {
        id: ticketId,
        ticketId,
        title: title.trim(),
        category: category || 'General',
        severity: severity || 'Medium',
        description: description.trim(),
        attachmentName: attachmentName || null,
        status: 'open',
        userId: req.user.id,
        userUid: req.user.uid || String(req.user.id),
        userEmail: req.user.email,
        userName: req.user.name,
        organizationId: req.organizationId || 'default',
        createdAt: new Date().toISOString(),
      };

      // Persist to Firestore if available
      if (firebaseFirestore) {
        try {
          await firebaseFirestore.collection('support_tickets').doc(ticketId).set(newTicket);
        } catch (fe) {
          console.warn('Could not write ticket to Firestore:', fe);
        }
      }

      return res.status(201).json({
        success: true,
        message: 'Support ticket submitted successfully.',
        ticket: newTicket,
      });
    } catch (err: any) {
      console.error('Error submitting support ticket:', err);
      return res.status(500).json({ error: err.message });
    }
  }
}
