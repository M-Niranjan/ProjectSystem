import { Response } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { Op } from 'sequelize';
import { sequelize } from '../config/database';
import {
  User,
  Role,
  ActivityLog,
  Project,
  Task,
  Comment,
  Attachment,
  Notification,
  DirectMessage,
  ChatMessage,
  UserPresence,
  PasswordResetOtp,
  DeletionJob,
} from '../models';
import { DeletionJobService, DeletionStageTiming } from '../services/deletionJobService';
import { AuthRequest, normalizeRole } from '../middleware/auth';
import { FirebaseAdminService, FieldValue, firebaseFirestore, firebaseAdminAuth } from '../config/firebaseAdmin';
import { EmailService } from '../services/emailService';
import { emitToUser, getSocketServer } from '../services/socketService';

export class TeamController {
  // Admin -> Provision Team Leader
  public static async createTeamLeader(req: AuthRequest, res: Response) {
    try {
      if (!req.user) {
        return res.status(401).json({ message: 'Unauthorized: Authentication required.' });
      }

      const requesterRoleNorm = normalizeRole(String(req.user.role));
      if (requesterRoleNorm !== 'ROLE_ADMIN') {
        return res.status(403).json({ message: 'Forbidden: Only System Administrators can provision Team Leaders.' });
      }

      const { name, email, password, designation, department, status, gender, profilePhoto } = req.body;
      if (!email || !name) {
        return res.status(400).json({ message: 'Name and Email are required.' });
      }

      const cleanEmail = email.trim().toLowerCase();

      // Check duplicate email in Firebase Auth or Firestore
      const existingFirestoreUser = await FirebaseAdminService.getUserByEmailFromFirestore(cleanEmail);
      if (existingFirestoreUser) {
        return res.status(400).json({ message: 'An account with this email already exists.' });
      }

      const existingSqlUser = await User.findOne({ where: { email: cleanEmail } });
      if (existingSqlUser) {
        return res.status(400).json({ message: 'An account with this email already exists.' });
      }

      // Resolve caller's active organization context automatically
      const callerUid = req.firebaseUid || String(req.user?.uid || req.user?.id || '');
      const callerMemberships = await FirebaseAdminService.getUserOrgMemberships(callerUid, req.user.email);
      let targetOrgId: string = req.organizationId || (req.user as any)?.organizationId || '';
      if (!targetOrgId && callerMemberships.length > 0) {
        targetOrgId = callerMemberships[0].organizationId;
      }
      if (!targetOrgId) {
        const defaultOrg = await FirebaseAdminService.ensureDefaultOrganization();
        targetOrgId = defaultOrg.id;
      }

      const orgDoc = await FirebaseAdminService.getOrganizationDoc(targetOrgId);
      const orgName = orgDoc?.name || 'Default Organization';
      const orgCode = orgDoc?.code || 'default';

      // Step 1: Provision in Firebase Auth via Firebase Admin SDK (Generates Real Firebase UID)
      const fbUser = password 
        ? await FirebaseAdminService.createAuthUser(cleanEmail, password, name.trim())
        : await FirebaseAdminService.createAuthUserWithoutPassword(cleanEmail, name.trim());
      
      const uid = (fbUser as any).uid;
      const initialStatus = password ? (status || 'active') : 'invited';

      // Step 2: Atomic Creation of Firestore users/{UID} document
      try {
        await FirebaseAdminService.setFirestoreUserDoc(uid, {
          uid,
          name: name.trim(),
          email: cleanEmail,
          role: 'teamLeader',
          roleCode: Role.ROLE_MANAGER,
          organizationId: targetOrgId,
          organizationName: orgName,
          organizationCode: orgCode,
          status: initialStatus,
          designation: designation || 'Team Leader / Project Lead',
          department: department || 'Engineering',
          gender: gender || 'Male',
          profilePhoto: profilePhoto || null,
          createdBy: req.firebaseUid,
          createdAt: FieldValue.serverTimestamp(),
        });
      } catch (fsErr) {
        console.error('Firestore creation failed, performing atomic rollback on Firebase Auth user:', fsErr);
        await FirebaseAdminService.deleteAuthUser(uid);
        return res.status(500).json({ message: 'Failed to create user profile in Firestore. Account creation rolled back.' });
      }

      // Step 3: Add newly provisioned Team Leader to the caller's active organization
      try {
        await FirebaseAdminService.addOrgMemberDoc(targetOrgId, {
          userId: uid,
          userEmail: cleanEmail,
          userName: name.trim(),
          role: 'teamLeader',
          roleCode: Role.ROLE_MANAGER,
          status: initialStatus,
          department: department || 'Engineering',
          designation: designation || 'Team Leader / Project Lead',
        });
      } catch (_orgErr) {
        console.warn('Notice: Could not assign team leader to organization:', _orgErr);
      }

      // Step 4: Create secure invitation record
      const invitationToken = crypto.randomBytes(32).toString('hex');
      try {
        await FirebaseAdminService.createInvitationDoc(invitationToken, {
          token: invitationToken,
          uid,
          email: cleanEmail,
          name: name.trim(),
          role: 'teamLeader',
          roleCode: Role.ROLE_MANAGER,
          organizationId: targetOrgId,
          organizationName: orgName,
          organizationCode: orgCode,
          status: initialStatus === 'active' ? 'accepted' : 'pending',
          expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000, // 7 days
          createdBy: req.firebaseUid,
        });
      } catch (invErr) {
        console.warn('Notice: Could not create invitation document:', invErr);
      }

      // Step 5: Dispatch Invitation Email with TaskFlow branding and workspace code
      const frontendBase = process.env.FRONTEND_URL || 'http://localhost:5174';
      const inviteLink = `${frontendBase}/accept-invitation?token=${invitationToken}`;
      try {
        await EmailService.sendInvitationEmail(cleanEmail, orgName, orgCode, inviteLink);
      } catch (emailErr) {
        console.warn('Notice: Could not dispatch invitation email:', emailErr);
      }

      const resetLink = await FirebaseAdminService.generatePasswordResetLink(cleanEmail);

      // Local DB sync (authoritative for OTP & local fallback login)
      const rawPass = password || crypto.randomBytes(24).toString('hex');
      const hashedPassword = await bcrypt.hash(rawPass, 10);
      let localUser: any = null;
      try {
        localUser = await User.create({
          name: name.trim(),
          email: cleanEmail,
          password: hashedPassword,
          role: Role.ROLE_MANAGER,
          designation: designation || 'Team Leader / Project Lead',
          department: department || 'Engineering',
          experience: 3,
          skills: 'Project Management',
          status: initialStatus,
          gender: gender || 'Male',
          profilePhoto: profilePhoto || null,
        });
      } catch (dbErr) {
        console.warn('Local database sync skipped, Firestore user created successfully:', dbErr);
      }

      const userObj = localUser ? localUser.toJSON() : {};
      delete userObj.password;

      // Log organizational activity in Firestore audit logs
      try {
        await FirebaseAdminService.createFirestoreAuditLog({
          user: req.user?.name || 'Administrator',
          action: 'MEMBER_CREATED',
          activity: `${req.user?.name || 'Admin'} created Team Leader ${name.trim()}`,
          status: 'VERIFIED',
          organizationId: targetOrgId,
          userId: req.user?.id,
        });
      } catch (logErr) {
        console.warn('Audit log write error:', logErr);
      }

      return res.status(201).json({
        ...userObj,
        id: uid,
        uid,
        name: name.trim(),
        email: cleanEmail,
        role: 'teamLeader',
        roleCode: Role.ROLE_MANAGER,
        organizationId: targetOrgId,
        organizationName: orgName,
        organizationCode: orgCode,
        status: initialStatus,
        createdBy: req.firebaseUid,
        resetLink,
        inviteLink,
        message: 'Team Leader account provisioned permanently in Firestore and Firebase Auth.',
      });
    } catch (err: any) {
      console.error('Error in createTeamLeader:', err);
      const message = err.message || 'Failed to create Team Leader account.';
      return res.status(err.status || 500).json({ message });
    }
  }

  public static async createEmployee(req: AuthRequest, res: Response) {
    try {
      if (!req.user) {
        return res.status(401).json({ message: 'Unauthorized: Authentication required.' });
      }

      const requesterRoleNorm = normalizeRole(String(req.user.role));
      if (requesterRoleNorm !== 'ROLE_MANAGER' && requesterRoleNorm !== 'ROLE_ADMIN') {
        return res.status(403).json({ message: 'Forbidden: Only Team Leaders or Admins can provision Employees.' });
      }

      const requestedRole = (req.body.role || '').toLowerCase();
      if (requestedRole.includes('admin') || requestedRole.includes('manager') || requestedRole.includes('teamleader') || requestedRole.includes('lead')) {
        if (requesterRoleNorm !== 'ROLE_ADMIN') {
          return res.status(403).json({ message: 'Forbidden: Team Leaders cannot provision Team Leaders or Administrators.' });
        }
      }

      const { name, email, password, designation, department, status, teamLeaderId, gender, profilePhoto, phone, contactNumber } = req.body;
      if (!email || !name) {
        return res.status(400).json({ message: 'Name and Email are required.' });
      }

      const cleanEmail = email.trim().toLowerCase();
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(cleanEmail)) {
        return res.status(400).json({ message: 'Please provide a valid email address format.' });
      }
      const cleanPhone = (phone || contactNumber || '').trim();

      // Check duplicate email in Firebase Auth or Firestore
      const existingFirestoreUser = await FirebaseAdminService.getUserByEmailFromFirestore(cleanEmail);
      if (existingFirestoreUser) {
        return res.status(400).json({ message: 'An account with this email already exists.' });
      }

      const existingSqlUser = await User.findOne({ where: { email: cleanEmail } });
      if (existingSqlUser) {
        return res.status(400).json({ message: 'An account with this email already exists.' });
      }

      // Resolve caller's active organization context automatically
      const callerUid = req.firebaseUid || String(req.user?.uid || req.user?.id || '');
      const callerMemberships = await FirebaseAdminService.getUserOrgMemberships(callerUid, req.user.email);
      let targetOrgId: string = req.organizationId || (req.user as any)?.organizationId || '';
      if (!targetOrgId && callerMemberships.length > 0) {
        targetOrgId = callerMemberships[0].organizationId;
      }
      if (!targetOrgId) {
        const defaultOrg = await FirebaseAdminService.ensureDefaultOrganization();
        targetOrgId = defaultOrg.id;
      }

      const orgDoc = await FirebaseAdminService.getOrganizationDoc(targetOrgId);
      const orgName = orgDoc?.name || 'Default Organization';
      const orgCode = orgDoc?.code || 'default';

      // Step 1: Provision in Firebase Auth via Admin SDK (Generates Real Firebase UID)
      const fbUser = password
        ? await FirebaseAdminService.createAuthUser(cleanEmail, password, name.trim())
        : await FirebaseAdminService.createAuthUserWithoutPassword(cleanEmail, name.trim());
      
      const uid = (fbUser as any).uid;
      const initialStatus = password ? (status || 'active') : 'invited';

      // Determine teamLeaderId
      const assignedTL = requesterRoleNorm === 'ROLE_MANAGER' 
        ? callerUid 
        : (teamLeaderId || null);

      const requestedRoleNorm = normalizeRole(req.body.role || '');
      const assignedRole = (requestedRoleNorm === 'ROLE_ADMIN' && requesterRoleNorm === 'ROLE_ADMIN') 
        ? 'admin' 
        : 'employee';
      const assignedRoleCode = assignedRole === 'admin' ? Role.ROLE_ADMIN : Role.ROLE_EMPLOYEE;

      // Step 2: Atomic Creation of Firestore users/{UID} document
      try {
        await FirebaseAdminService.setFirestoreUserDoc(uid, {
          uid,
          name: name.trim(),
          email: cleanEmail,
          phone: cleanPhone || null,
          role: assignedRole,
          roleCode: assignedRoleCode,
          organizationId: targetOrgId,
          organizationName: orgName,
          organizationCode: orgCode,
          status: initialStatus,
          invitationExpiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000,
          teamLeaderId: assignedTL,
          designation: designation || (assignedRole === 'admin' ? 'System Administrator' : 'Software Engineer'),
          department: department || 'Engineering',
          gender: gender || 'Male',
          profilePhoto: profilePhoto || null,
          createdBy: req.firebaseUid,
          createdAt: FieldValue.serverTimestamp(),
        });
      } catch (fsErr) {
        console.error('Firestore creation failed, performing atomic rollback on Firebase Auth user:', fsErr);
        await FirebaseAdminService.deleteAuthUser(uid);
        return res.status(500).json({ message: 'Failed to create user profile in Firestore. Account creation rolled back.' });
      }

      // Step 3: Add newly provisioned Employee to caller's active organization
      try {
        await FirebaseAdminService.addOrgMemberDoc(targetOrgId, {
          userId: uid,
          userEmail: cleanEmail,
          userName: name.trim(),
          role: assignedRole,
          roleCode: assignedRoleCode,
          status: initialStatus,
          department: department || 'Engineering',
          designation: designation || (assignedRole === 'admin' ? 'System Administrator' : 'Software Engineer'),
        });
      } catch (_orgErr) {
        console.warn('Notice: Could not assign employee to organization:', _orgErr);
      }

      // Step 4: Create secure invitation record
      const invitationToken = crypto.randomBytes(32).toString('hex');
      try {
        await FirebaseAdminService.createInvitationDoc(invitationToken, {
          token: invitationToken,
          uid,
          email: cleanEmail,
          name: name.trim(),
          role: assignedRole,
          roleCode: assignedRoleCode,
          organizationId: targetOrgId,
          organizationName: orgName,
          organizationCode: orgCode,
          status: initialStatus === 'active' ? 'accepted' : 'pending',
          expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000, // 7 days
          createdBy: req.firebaseUid,
        });
      } catch (invErr) {
        console.warn('Notice: Could not create invitation document:', invErr);
      }

      // Step 5: Dispatch Invitation Email with TaskFlow branding and workspace code
      const frontendBase = process.env.FRONTEND_URL || 'http://localhost:5174';
      const inviteLink = `${frontendBase}/accept-invitation?token=${invitationToken}`;
      try {
        await EmailService.sendInvitationEmail(cleanEmail, orgName, orgCode, inviteLink);
      } catch (emailErr) {
        console.warn('Notice: Could not dispatch invitation email:', emailErr);
      }

      const resetLink = await FirebaseAdminService.generatePasswordResetLink(cleanEmail);

      // Local DB sync (authoritative for OTP & local fallback login)
      const rawPass = password || crypto.randomBytes(24).toString('hex');
      const hashedPassword = await bcrypt.hash(rawPass, 10);
      let localUser: any = null;
      try {
        localUser = await User.create({
          name: name.trim(),
          email: cleanEmail,
          password: hashedPassword,
          role: Role.ROLE_EMPLOYEE,
          designation: designation || 'Software Engineer',
          department: department || 'Engineering',
          phone: cleanPhone || null,
          experience: 1,
          skills: 'Software Engineering',
          status: initialStatus,
          gender: gender || 'Male',
          profilePhoto: profilePhoto || null,
        });
      } catch (dbErr) {
        console.warn('Local database sync skipped, Firestore user created successfully:', dbErr);
      }

      const userObj = localUser ? localUser.toJSON() : {};
      delete userObj.password;

      // Log organizational activity in Firestore audit logs
      try {
        await FirebaseAdminService.createFirestoreAuditLog({
          user: req.user?.name || 'Administrator',
          action: 'MEMBER_CREATED',
          activity: `${req.user?.name || 'Admin'} created Employee ${name.trim()}`,
          status: 'VERIFIED',
          organizationId: targetOrgId,
          userId: req.user?.id,
        });
      } catch (logErr) {
        console.warn('Audit log write error:', logErr);
      }

      return res.status(201).json({
        ...userObj,
        id: uid,
        uid,
        name: name.trim(),
        email: cleanEmail,
        phone: cleanPhone || null,
        role: assignedRole,
        roleCode: assignedRoleCode,
        organizationId: targetOrgId,
        organizationName: orgName,
        organizationCode: orgCode,
        status: initialStatus,
        invitationExpiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000,
        teamLeaderId: assignedTL,
        createdBy: req.firebaseUid,
        resetLink,
        inviteLink,
        message: initialStatus === 'invited'
          ? `Employee invitation created. Activation email sent to ${cleanEmail}.`
          : 'Employee account provisioned permanently in Firestore and Firebase Auth.',
      });
    } catch (err: any) {
      console.error('Error in createEmployee:', err);
      const message = err.message || 'Failed to create Employee account.';
      return res.status(err.status || 500).json({ message });
    }
  }

  // Unified Provision Member endpoint
  public static async createMember(req: AuthRequest, res: Response) {
    if (!req.user) {
      return res.status(401).json({ message: 'Unauthorized: Authentication required.' });
    }

    const requesterRoleNorm = normalizeRole(req.user.role);
    if (requesterRoleNorm === 'ROLE_EMPLOYEE') {
      return res.status(403).json({ message: 'Forbidden: Employees cannot provision accounts.' });
    }

    const requestedRole = (req.body.role || '').toLowerCase();
    if (requestedRole.includes('manager') || requestedRole.includes('lead') || requestedRole.includes('teamleader')) {
      return TeamController.createTeamLeader(req, res);
    }

    return TeamController.createEmployee(req, res);
  }

  // Get All Members directly from Firestore (Source of Truth) with database fallback
  public static async getAllMembers(req: AuthRequest, res: Response) {
    try {
      if (!req.user) {
        return res.status(401).json({ message: 'Unauthorized: Authentication required.' });
      }

      const callerUid = req.firebaseUid || String(req.user.uid || req.user.id || '');
      const requesterRoleNorm = normalizeRole(String(req.user.role));
      const targetOrgId = req.organizationId || (req.user as any)?.organizationId || 'org_default';

      let firestoreUsers: any[] = [];
      if (targetOrgId) {
        // Multi-tenant: filter users strictly belonging to this organization
        const orgUsers = await FirebaseAdminService.getFirestoreUsersByOrganization(targetOrgId);
        if (requesterRoleNorm === 'ROLE_ADMIN') {
          firestoreUsers = orgUsers;
        } else {
          // Team Leader or Employee: only users belonging to their team within this organization
          firestoreUsers = orgUsers.filter(u => u.teamLeaderId === callerUid || u.uid === callerUid || u.id === callerUid);
        }
      }

      // SQLite Fallback if firestoreUsers is empty
      if (!firestoreUsers || firestoreUsers.length === 0) {
        const sqlUsers = await User.findAll({
          where: { organizationId: targetOrgId },
          attributes: { exclude: ['password', 'otp', 'otpExpiresAt'] },
        });
        firestoreUsers = sqlUsers.map(u => ({
          id: u.id,
          uid: String(u.id),
          name: u.name,
          email: u.email,
          role: u.role === Role.ROLE_ADMIN ? 'admin' : u.role === Role.ROLE_MANAGER ? 'teamLeader' : 'employee',
          roleCode: u.role,
          designation: u.designation || 'Teammate',
          department: u.department || 'Engineering',
          status: u.status || 'active',
          experience: u.experience,
          skills: u.skills,
          gender: u.gender,
          profilePhoto: u.profilePhoto,
        }));
      }

      const safeUsers = (firestoreUsers || []).map((u: any) => {
        if (!u || typeof u !== 'object') return u;
        const { password: _p, rawPassword: _rp, plainPassword: _pp, otp: _o, otpExpiresAt: _oe, ...rest } = u;
        return rest;
      });

      return res.json(safeUsers);
    } catch (err: any) {
      console.error('Error in getAllMembers:', err);
      return res.status(500).json({ error: err.message });
    }
  }

  // Get organization invitations
  public static async getInvitations(req: AuthRequest, res: Response) {
    try {
      if (!req.user || !req.firebaseUid) {
        return res.status(401).json({ message: 'Unauthorized' });
      }
      const targetOrgId = req.organizationId || (req.headers['x-organization-id'] as string);
      if (!targetOrgId) {
        return res.json([]);
      }
      const invitations = await FirebaseAdminService.getOrgInvitations(targetOrgId);
      return res.json(invitations);
    } catch (err: any) {
      console.error('Error in getInvitations:', err);
      return res.json([]);
    }
  }

  public static async updateMemberRole(req: AuthRequest, res: Response) {
    const callerOrgId = req.organizationId || 'org_default';
    const targetId = String(req.params.id || '').trim();
    const roleParam = req.query.role || req.body?.role;

    const recordRoleAudit = async (status: 'SUCCESS' | 'FAILED', previousRole: string, nextRole: string, reason?: string) => {
      try {
        await ActivityLog.create({
          action: 'ROLE_CHANGE',
          details: JSON.stringify({
            adminId: req.user?.id,
            targetId,
            previousRole,
            newRole: nextRole,
            organizationId: callerOrgId,
            status,
            ...(reason ? { reason } : {}),
            timestamp: new Date().toISOString(),
          }),
          userId: req.user?.id || 0,
        });
      } catch {}
      try {
        await FirebaseAdminService.createFirestoreAuditLog({
          user: req.user?.name || 'Administrator',
          action: 'ROLE_CHANGE',
          activity: `Role change ${status}: ${targetId} (${previousRole} -> ${nextRole})${reason ? ` [${reason}]` : ''}`,
          status,
          organizationId: callerOrgId,
          userId: req.user?.id,
        });
      } catch {}
    };

    try {
      if (!req.user) return res.status(401).json({ message: 'Unauthorized: Authentication required.' });

      const requesterRoleNorm = normalizeRole(req.orgRole || req.user.role);
      if (requesterRoleNorm !== 'ROLE_ADMIN') {
        await recordRoleAudit('FAILED', 'UNKNOWN', String(roleParam || ''), 'FORBIDDEN_NON_ADMIN');
        return res.status(403).json({ message: 'Forbidden: Only Administrators can modify roles.' });
      }

      if (!targetId) {
        return res.status(400).json({ message: 'Target user ID is required.' });
      }

      if (targetId === String(req.user.id) || (req.firebaseUid && targetId === req.firebaseUid)) {
        await recordRoleAudit('FAILED', requesterRoleNorm, String(roleParam || ''), 'SELF_ROLE_MODIFICATION_BLOCKED');
        return res.status(400).json({ message: 'Administrators cannot modify their own role.' });
      }

      // Strictly validate target role against supported roles (never fall back silently on invalid values)
      const rawRoleStr = String(roleParam || '').trim();
      const rawRoleLower = rawRoleStr.toLowerCase();
      const VALID_ROLE_INPUTS = new Set([
        'role_employee',
        'employee',
        'role_manager',
        'manager',
        'teamleader',
        'team_leader',
        'role_team_lead',
        'role_admin',
        'admin',
      ]);
      if (!rawRoleStr || !VALID_ROLE_INPUTS.has(rawRoleLower)) {
        return res.status(400).json({ message: `Unsupported role value: "${rawRoleStr}".` });
      }

      const roleCode = normalizeRole(rawRoleStr) as Role;
      if (!roleCode || ![Role.ROLE_EMPLOYEE, Role.ROLE_MANAGER, Role.ROLE_ADMIN].includes(roleCode)) {
        return res.status(400).json({ message: `Unsupported role value: "${rawRoleStr}".` });
      }
      const canonicalRole = roleCode === Role.ROLE_ADMIN ? 'admin' : roleCode === Role.ROLE_MANAGER ? 'teamLeader' : 'employee';

      // Resolve target user across Firestore & SQLite without recreating or deleting account
      const fsUser = await FirebaseAdminService.getFirestoreUserDoc(targetId).catch(() => null);
      let sqlUser: User | null = !isNaN(Number(targetId)) ? await User.findByPk(parseInt(targetId, 10)) : null;
      if (!sqlUser && fsUser?.email) {
        sqlUser = await User.findOne({ where: { email: String(fsUser.email).trim().toLowerCase() } });
      }
      if (!sqlUser && targetId.includes('@')) {
        sqlUser = await User.findOne({ where: { email: targetId.toLowerCase() } });
      }

      if (!fsUser && !sqlUser) {
        await recordRoleAudit('FAILED', 'UNKNOWN', roleCode, 'USER_NOT_FOUND');
        return res.status(404).json({ message: 'Target employee account not found.' });
      }

      const targetEmail = String(fsUser?.email || sqlUser?.email || '').trim().toLowerCase();
      const resolvedUid = String(fsUser?.uid || (!isNaN(Number(targetId)) ? '' : targetId) || sqlUser?.id || targetId);
      const previousRole = normalizeRole(fsUser?.roleCode || fsUser?.role || sqlUser?.role) || 'ROLE_EMPLOYEE';

      // Prevent self-modification by email
      if (targetEmail && req.user.email && targetEmail === req.user.email.toLowerCase()) {
        await recordRoleAudit('FAILED', previousRole, roleCode, 'SELF_ROLE_MODIFICATION_BLOCKED');
        return res.status(400).json({ message: 'Administrators cannot modify their own role.' });
      }

      // Enforce organization isolation
      if (callerOrgId !== 'org_default') {
        const targetMemberships = await FirebaseAdminService.getUserOrgMemberships(resolvedUid, targetEmail).catch(() => [] as any[]);
        const inOrg =
          targetMemberships.some((m: any) => String(m.organizationId) === callerOrgId) ||
          (fsUser?.organizationId && String(fsUser.organizationId) === callerOrgId);
        if (!inOrg && targetMemberships.length > 0) {
          await recordRoleAudit('FAILED', previousRole, roleCode, 'CROSS_ORGANIZATION_BLOCKED');
          return res.status(403).json({ message: 'Forbidden: Cannot modify role of a member in another organization.' });
        }
        if (!inOrg && fsUser?.organizationId && String(fsUser.organizationId) !== callerOrgId) {
          await recordRoleAudit('FAILED', previousRole, roleCode, 'CROSS_ORGANIZATION_BLOCKED');
          return res.status(403).json({ message: 'Forbidden: Cannot modify role of a member in another organization.' });
        }
      }

      // 1. Update SQLite User record (preserving ID, credentials, tasks, projects, messages) and revoke prior sessions
      if (sqlUser) {
        sqlUser.role = roleCode;
        sqlUser.tokenVersion = (sqlUser.tokenVersion ?? 0) + 1;
        await sqlUser.save();
      }

      // 2. Synchronize Firestore users/{uid} & organizationMembers/{orgId}_{uid} atomically where available
      if (firebaseFirestore) {
        const batch = firebaseFirestore.batch();
        const userRef = firebaseFirestore.collection('users').doc(resolvedUid);
        batch.set(
          userRef,
          {
            role: canonicalRole,
            roleCode,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );

        const memberRef = firebaseFirestore.collection('organizationMembers').doc(`${callerOrgId}_${resolvedUid}`);
        const memberSnap = await memberRef.get();
        if (memberSnap.exists) {
          batch.set(
            memberRef,
            {
              role: canonicalRole,
              roleCode,
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true }
          );
        } else if (targetEmail) {
          const emailMembersSnap = await firebaseFirestore
            .collection('organizationMembers')
            .where('organizationId', '==', callerOrgId)
            .where('userEmail', '==', targetEmail)
            .get();
          emailMembersSnap.docs.forEach((docSnap) => {
            batch.set(
              docSnap.ref,
              {
                role: canonicalRole,
                roleCode,
                updatedAt: FieldValue.serverTimestamp(),
              },
              { merge: true }
            );
          });
        }

        await batch.commit();
      }

      // 3. Synchronize Firebase Auth Custom Claims & revoke prior refresh tokens
      if (firebaseAdminAuth && resolvedUid && isNaN(Number(resolvedUid))) {
        try {
          await firebaseAdminAuth.setCustomUserClaims(resolvedUid, {
            role: canonicalRole,
            roleCode,
          });
          await firebaseAdminAuth.revokeRefreshTokens(resolvedUid).catch(() => {});
        } catch (claimsErr) {
          console.warn('Notice: Custom claims sync skipped:', (claimsErr as any)?.message || claimsErr);
        }
      }

      await recordRoleAudit('SUCCESS', previousRole, roleCode);

      // 4. Broadcast real-time role update to affected user's active sessions & org team directory
      const notifyIds = Array.from(
        new Set([resolvedUid, sqlUser ? String(sqlUser.id) : '', targetEmail].filter(Boolean))
      );
      const rolePayload = {
        userId: resolvedUid,
        sqlUserId: sqlUser?.id || null,
        email: targetEmail,
        organizationId: callerOrgId,
        previousRole,
        role: canonicalRole,
        roleCode,
      };
      emitToUser(notifyIds, 'role:updated', rolePayload);
      getSocketServer()?.to(`org:${callerOrgId}`).emit('team:member_updated', rolePayload);

      return res.json({
        message: 'Role updated and synchronized successfully.',
        userId: resolvedUid,
        sqlUserId: sqlUser?.id || null,
        previousRole,
        role: canonicalRole,
        roleCode,
      });
    } catch (err: any) {
      console.error('Error in updateMemberRole:', err);
      await recordRoleAudit('FAILED', 'UNKNOWN', String(roleParam || ''), err?.message || 'INTERNAL_ERROR');
      return res.status(500).json({ message: err?.message || 'Failed to update employee role.' });
    }
  }

  public static async updateMemberDetails(req: AuthRequest, res: Response) {
    try {
      const targetId = String(req.params.id || '');
      const callerOrgId = req.organizationId || 'org_default';
      const callerRole = normalizeRole(String(req.orgRole || req.user?.role || ''));
      const { name, email, designation, department, skills, experience, profilePhoto, status, role, roleCode } = req.body;

      // Verify target belongs to caller's organization and prevent Managers from modifying Admins
      const targetFsUser = await FirebaseAdminService.getFirestoreUserDoc(targetId).catch(() => null);
      let sqlUser = !isNaN(Number(targetId)) ? await User.findByPk(parseInt(targetId, 10)) : null;
      if (!sqlUser && targetFsUser?.email) {
        sqlUser = await User.findOne({ where: { email: String(targetFsUser.email).trim().toLowerCase() } });
      }

      // Protect role fields from manipulation via general profile/details endpoint
      const existingRoleNorm = normalizeRole(targetFsUser?.roleCode || targetFsUser?.role || sqlUser?.role);
      if (role !== undefined || roleCode !== undefined) {
        const requestedRoleNorm = normalizeRole(String(roleCode || role));
        if (requestedRoleNorm && existingRoleNorm && requestedRoleNorm !== existingRoleNorm) {
          return res.status(403).json({
            message: 'Role changes must use the dedicated role management endpoint.',
          });
        }
      }

      if (callerOrgId !== 'org_default') {
        const targetMemberships = await FirebaseAdminService.getUserOrgMemberships(
          targetId,
          targetFsUser?.email || sqlUser?.email
        ).catch(() => [] as any[]);
        const inOrg =
          targetMemberships.some((m: any) => String(m.organizationId) === callerOrgId) ||
          (targetFsUser?.organizationId && String(targetFsUser.organizationId) === callerOrgId);
        if (targetMemberships.length > 0 && !inOrg) {
          return res.status(403).json({ message: 'Access denied: member belongs to another organization.' });
        }
      }

      const targetRole = String(targetFsUser?.roleCode || targetFsUser?.role || sqlUser?.role || '').toUpperCase();
      if (callerRole !== Role.ROLE_ADMIN && (targetRole === 'ROLE_ADMIN' || targetRole === 'ADMIN')) {
        return res.status(403).json({ message: 'Only Administrators can modify Administrator profiles.' });
      }

      const updateData: any = {};
      if (name !== undefined) updateData.name = name;
      if (email !== undefined) updateData.email = email;
      if (designation !== undefined) updateData.designation = designation;
      if (department !== undefined) updateData.department = department;
      if (skills !== undefined) updateData.skills = skills;
      if (experience !== undefined) updateData.experience = Number(experience);
      if (profilePhoto !== undefined) updateData.profilePhoto = profilePhoto;
      if (status !== undefined) updateData.status = status;

      if (firebaseFirestore) {
        await FirebaseAdminService.setFirestoreUserDoc(targetId, updateData);
      }

      if (sqlUser) {
        if (name !== undefined) sqlUser.name = name;
        if (email !== undefined) sqlUser.email = email;
        if (designation !== undefined) sqlUser.designation = designation;
        if (department !== undefined) sqlUser.department = department;
        if (skills !== undefined) sqlUser.skills = skills;
        if (experience !== undefined) sqlUser.experience = Number(experience);
        if (profilePhoto !== undefined) sqlUser.profilePhoto = profilePhoto;
        await sqlUser.save();
      }

      return res.json({ message: 'Member details updated cleanly in Firestore', ...updateData });
    } catch (err: any) {
      console.error('Error in updateMemberDetails:', err);
      return res.status(500).json({ error: err.message });
    }
  }

  /**
   * POST /api/teams/resend-invitation
   * Resends an activation invitation email with a fresh 7-day token to a pending/expired employee.
   */
  public static async resendInvitation(req: AuthRequest, res: Response) {
    try {
      if (!req.user) {
        return res.status(401).json({ message: 'Unauthorized: Authentication required.' });
      }

      const requesterRoleNorm = normalizeRole(String(req.user.role));
      if (requesterRoleNorm !== 'ROLE_ADMIN' && requesterRoleNorm !== 'ROLE_MANAGER') {
        return res.status(403).json({ message: 'Forbidden: Only Administrators and Team Leaders can resend invitations.' });
      }

      const callerUid = req.firebaseUid || String(req.user?.uid || req.user?.id || '');
      const targetId = String(req.body.id || req.body.uid || req.body.employeeId || req.params?.id || '').trim();
      const targetEmail = (req.body.email || '').trim().toLowerCase();

      if (!targetId && !targetEmail) {
        return res.status(400).json({ message: 'Target Employee ID or Email is required.' });
      }

      // Fetch target user from Firestore or SQLite
      let targetUser: any = null;
      if (targetId) {
        targetUser = await FirebaseAdminService.getFirestoreUserDoc(targetId);
      }
      if (!targetUser && targetEmail) {
        targetUser = await FirebaseAdminService.getUserByEmailFromFirestore(targetEmail);
      }
      if (!targetUser) {
        try {
          const sqlUser = targetId && !isNaN(Number(targetId))
            ? await User.findByPk(Number(targetId))
            : await User.findOne({ where: { email: targetEmail || targetId } });
          if (sqlUser) {
            targetUser = {
              uid: String(sqlUser.id),
              id: String(sqlUser.id),
              name: sqlUser.name,
              email: sqlUser.email,
              role: sqlUser.role === Role.ROLE_ADMIN ? 'admin' : sqlUser.role === Role.ROLE_MANAGER ? 'teamLeader' : 'employee',
              roleCode: sqlUser.role,
              status: sqlUser.status,
            };
          }
        } catch (_dbErr) {}
      }

      if (!targetUser) {
        return res.status(404).json({ message: 'Employee record not found.' });
      }

      const targetRoleNorm = normalizeRole(String(targetUser.role || targetUser.roleCode || ''));
      if (requesterRoleNorm === 'ROLE_MANAGER') {
        if (targetRoleNorm === 'ROLE_ADMIN' || targetRoleNorm === 'ROLE_MANAGER') {
          return res.status(403).json({ message: 'Forbidden: Team Leaders cannot manage other Team Leaders or Administrators.' });
        }
        if (targetUser.teamLeaderId && targetUser.teamLeaderId !== callerUid) {
          return res.status(403).json({ message: 'Forbidden: You can only resend invitations to employees in your team.' });
        }
      }

      if (targetUser.status === 'active') {
        return res.status(400).json({ message: 'This employee account is already active. No invitation needed.' });
      }

      if (targetUser.status === 'deactivated') {
        return res.status(400).json({ message: 'This employee account is deactivated. Please reactivate the account first.' });
      }

      const cleanEmail = String(targetUser.email).trim().toLowerCase();
      const targetOrgId = targetUser.organizationId || req.organizationId || (req.user as any)?.organizationId || 'org_default';
      const orgDoc = await FirebaseAdminService.getOrganizationDoc(targetOrgId);
      const orgName = orgDoc?.name || targetUser.organizationName || 'Default Organization';
      const orgCode = orgDoc?.code || targetUser.organizationCode || 'default';

      // Generate a new secure single-use 32-byte hex crypto token
      const newToken = crypto.randomBytes(32).toString('hex');
      const expiresAt = Date.now() + 7 * 24 * 60 * 60 * 1000; // 7 days

      await FirebaseAdminService.createInvitationDoc(newToken, {
        token: newToken,
        uid: targetUser.uid || targetUser.id,
        email: cleanEmail,
        name: targetUser.name || cleanEmail.split('@')[0],
        role: targetUser.role || 'employee',
        roleCode: targetUser.roleCode || Role.ROLE_EMPLOYEE,
        organizationId: targetOrgId,
        organizationName: orgName,
        organizationCode: orgCode,
        status: 'pending',
        expiresAt,
        createdBy: callerUid,
        resendAt: FieldValue.serverTimestamp(),
      });

      // Update user document in Firestore
      await FirebaseAdminService.setFirestoreUserDoc(targetUser.uid || targetUser.id, {
        status: 'invited',
        invitationToken: newToken,
        invitationExpiresAt: expiresAt,
        updatedAt: FieldValue.serverTimestamp(),
      });

      // Local DB sync
      try {
        const sqlUser = await User.findOne({ where: { email: cleanEmail } });
        if (sqlUser) {
          sqlUser.status = 'invited';
          await sqlUser.save();
        }
      } catch (_e) {}

      // Dispatch invitation email
      const frontendBase = process.env.FRONTEND_URL || 'http://localhost:5173';
      const inviteLink = `${frontendBase}/accept-invitation?token=${newToken}`;
      try {
        await EmailService.sendInvitationEmail(cleanEmail, orgName, orgCode, inviteLink);
      } catch (emailErr) {
        console.warn('Notice: Email dispatch error on resend:', emailErr);
      }

      // Log organizational audit log
      try {
        await FirebaseAdminService.createFirestoreAuditLog({
          user: req.user.name || 'Manager',
          action: 'INVITATION_RESENT',
          activity: `${req.user.name || 'Manager'} resent invitation to ${cleanEmail}`,
          status: 'VERIFIED',
          organizationId: targetOrgId,
          userId: req.user.id,
        });
      } catch (_logErr) {}

      return res.status(200).json({
        success: true,
        message: `Invitation email resent successfully to ${cleanEmail}.`,
        email: cleanEmail,
        inviteLink,
        expiresAt,
      });
    } catch (err: any) {
      console.error('Error in resendInvitation:', err);
      return res.status(500).json({ message: err.message || 'Failed to resend invitation.' });
    }
  }

  /**
   * PUT /api/teams/:id/status
   * Updates an employee's status (e.g. 'deactivated' or 'active').
   */
  public static async updateMemberStatus(req: AuthRequest, res: Response) {
    try {
      if (!req.user) {
        return res.status(401).json({ message: 'Unauthorized: Authentication required.' });
      }

      const requesterRoleNorm = normalizeRole(String(req.user.role));
      if (requesterRoleNorm !== 'ROLE_ADMIN' && requesterRoleNorm !== 'ROLE_MANAGER') {
        return res.status(403).json({ message: 'Forbidden: Only Administrators and Team Leaders can update member status.' });
      }

      const callerUid = req.firebaseUid || String(req.user?.uid || req.user?.id || '');
      const targetId = String(req.params.id || '').trim();
      const newStatus = (req.body.status || 'deactivated').toLowerCase().trim();

      if (!targetId) {
        return res.status(400).json({ message: 'Target ID is required.' });
      }

      if (targetId === callerUid || targetId === String(req.user.id)) {
        return res.status(400).json({ message: 'Cannot deactivate or change the status of your own account.' });
      }

      let targetDoc = await FirebaseAdminService.getFirestoreUserDoc(targetId);
      if (!targetDoc) {
        try {
          if (!isNaN(Number(targetId))) {
            const sqlU = await User.findByPk(Number(targetId));
            if (sqlU) {
              targetDoc = {
                uid: String(sqlU.id),
                id: String(sqlU.id),
                name: sqlU.name,
                email: sqlU.email,
                role: sqlU.role === Role.ROLE_ADMIN ? 'admin' : sqlU.role === Role.ROLE_MANAGER ? 'teamLeader' : 'employee',
                roleCode: sqlU.role,
                status: sqlU.status,
              };
            }
          }
        } catch (_dbE) {}
      }

      if (!targetDoc) {
        return res.status(404).json({ message: 'Member not found.' });
      }

      const callerOrgId = req.organizationId || 'org_default';
      const targetOrgId = targetDoc.organizationId || callerOrgId;
      if (callerOrgId !== 'org_default' && targetOrgId !== callerOrgId) {
        return res.status(403).json({ message: 'Forbidden: Cannot modify member status across organizations.' });
      }

      const targetRoleNorm = normalizeRole(String(targetDoc.role || targetDoc.roleCode || ''));
      if (requesterRoleNorm === 'ROLE_MANAGER') {
        if (targetRoleNorm === 'ROLE_ADMIN' || targetRoleNorm === 'ROLE_MANAGER') {
          return res.status(403).json({ message: 'Forbidden: Team Leaders cannot modify Administrators or other Team Leaders.' });
        }
        if (targetDoc.teamLeaderId && targetDoc.teamLeaderId !== callerUid) {
          return res.status(403).json({ message: 'Forbidden: You can only update employees assigned to your team.' });
        }
      }

      const updateData: any = {
        status: newStatus,
        updatedAt: FieldValue.serverTimestamp(),
      };
      if (newStatus === 'deactivated') {
        updateData.deactivatedAt = FieldValue.serverTimestamp();
      } else if (newStatus === 'active') {
        updateData.activatedAt = FieldValue.serverTimestamp();
      }

      // 1. Update Firestore users collection (when Firestore is available)
      if (firebaseFirestore) {
        try {
          await FirebaseAdminService.setFirestoreUserDoc(targetId, updateData);
        } catch (_fsErr) {}
      }

      // 2. Update Firestore organizationMembers collection
      const memberDocId = `${targetOrgId}_${targetId}`;
      if (firebaseFirestore) {
        try {
          await firebaseFirestore.collection('organizationMembers').doc(memberDocId).set({
            status: newStatus,
            active: newStatus === 'active',
            updatedAt: FieldValue.serverTimestamp(),
          }, { merge: true });
        } catch (_mErr) {}
      }

      // 3. Update SQLite if present and revoke sessions on non-active status
      try {
        if (!isNaN(Number(targetId))) {
          const sqlUser = await User.findByPk(Number(targetId));
          if (sqlUser) {
            sqlUser.status = newStatus;
            if (newStatus !== 'active') {
              sqlUser.tokenVersion = (sqlUser.tokenVersion ?? 0) + 1;
            }
            await sqlUser.save();
          }
        }
        if (targetDoc.email) {
          const sqlUserByEmail = await User.findOne({ where: { email: targetDoc.email.toLowerCase().trim() } });
          if (sqlUserByEmail) {
            sqlUserByEmail.status = newStatus;
            if (newStatus !== 'active') {
              sqlUserByEmail.tokenVersion = (sqlUserByEmail.tokenVersion ?? 0) + 1;
            }
            await sqlUserByEmail.save();
          }
        }
      } catch (_sErr) {}

      if (newStatus !== 'active' && firebaseAdminAuth && isNaN(Number(targetId))) {
        await firebaseAdminAuth.revokeRefreshTokens(targetId).catch(() => {});
      }

      // Log organizational activity
      try {
        await FirebaseAdminService.createFirestoreAuditLog({
          user: req.user.name || 'Manager',
          action: newStatus === 'deactivated' ? 'MEMBER_DEACTIVATED' : 'MEMBER_ACTIVATED',
          activity: `${req.user.name || 'Manager'} marked ${targetDoc.name || targetDoc.email} as ${newStatus}`,
          status: 'VERIFIED',
          organizationId: targetOrgId,
          userId: req.user.id,
        });
      } catch (_logErr) {}

      return res.status(200).json({
        success: true,
        message: `Employee "${targetDoc.name || targetDoc.email}" has been marked as ${newStatus}.`,
        id: targetId,
        status: newStatus,
      });
    } catch (err: any) {
      console.error('Error in updateMemberStatus:', err);
      return res.status(500).json({ message: err.message || 'Failed to update member status.' });
    }
  }

  /**
   * POST /api/teams/:id/deactivate
   * Deactivates an employee account.
   */
  public static async deactivateMember(req: AuthRequest, res: Response) {
    req.body.status = 'deactivated';
    return TeamController.updateMemberStatus(req, res);
  }

  private static async executeMemberDeletion(
    req: AuthRequest,
    rawTargetId: string,
    clientEmailHint?: string
  ): Promise<{ status: number; payload: any }> {
    const correlationId = `del_${crypto.randomBytes(6).toString('hex')}`;
    const stages: DeletionStageTiming[] = [];
    const totalStartMs = Date.now();
    const recordStage = (stage: string, startMs: number, status: 'ok' | 'skipped' | 'timeout' | 'error', detail?: string) => {
      const durationMs = Date.now() - startMs;
      stages.push({ stage, durationMs, status, ...(detail ? { detail } : {}) });
      console.log(`[DELETE:${correlationId}] stage=${stage} status=${status} durationMs=${durationMs}${detail ? ` detail=${detail}` : ''}`);
    };

    const withBound = <T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> =>
      Promise.race([
        promise.catch(() => fallback),
        new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms)),
      ]);

    const tVerify = Date.now();
    if (!req.user || normalizeRole(String(req.user.role)) !== 'ROLE_ADMIN') {
      recordStage('verify_permissions', tVerify, 'error', 'Non-admin caller');
      return { status: 403, payload: { correlationId, message: 'Forbidden: Only Administrators can delete members.' } };
    }

    const callerOrgId = req.organizationId;
    if (!callerOrgId) {
      recordStage('verify_permissions', tVerify, 'error', 'Missing organizationId');
      return { status: 400, payload: { correlationId, message: 'Organization context required.' } };
    }

    const targetId = String(rawTargetId || '').trim();
    if (!targetId) {
      recordStage('verify_permissions', tVerify, 'error', 'Missing targetId');
      return { status: 400, payload: { correlationId, message: 'Target user ID is required.' } };
    }
    recordStage('verify_permissions', tVerify, 'ok');

    const callerUid = req.firebaseUid || String(req.user.uid || req.user.id || '');
    const callerEmail = (req.user.email || '').toLowerCase().trim();
    const primaryAdminEmail = (process.env.ADMIN_EMAIL || '').toLowerCase().trim();

    // 1. Single parallel bounded identity resolution (no sequential hangs)
    const tResolve = Date.now();
    const isNumericTarget = !isNaN(Number(targetId));
    const [sqlById, fsById, fbAuthById] = await Promise.all([
      isNumericTarget ? User.findByPk(Number(targetId)) : Promise.resolve(null),
      firebaseFirestore ? withBound(FirebaseAdminService.getFirestoreUserDoc(targetId), 3500, null) : Promise.resolve(null),
      firebaseAdminAuth && !isNumericTarget
        ? withBound(firebaseAdminAuth.getUser(targetId).catch(() => null), 3500, null)
        : Promise.resolve(null),
    ]);

    let sqlUser: User | null = sqlById;
    let fsUser: Record<string, any> | null = fsById;
    let fbAuthUser: any = fbAuthById;

    const cleanHint = clientEmailHint ? clientEmailHint.toLowerCase().trim() : '';
    const lookupEmail = String(sqlUser?.email || fsUser?.email || fbAuthUser?.email || cleanHint || '').toLowerCase().trim();

    if (lookupEmail && (!sqlUser || (!fsUser && firebaseFirestore) || (!fbAuthUser && firebaseAdminAuth))) {
      const [sqlByEmail, fsByEmail, fbByEmail] = await Promise.all([
        !sqlUser ? User.findOne({ where: { email: lookupEmail } }) : Promise.resolve(sqlUser),
        !fsUser && firebaseFirestore ? withBound(FirebaseAdminService.getUserByEmailFromFirestore(lookupEmail), 3500, null) : Promise.resolve(fsUser),
        !fbAuthUser && firebaseAdminAuth ? withBound(firebaseAdminAuth.getUserByEmail(lookupEmail).catch(() => null), 3500, null) : Promise.resolve(fbAuthUser),
      ]);
      // Only adopt email-matched SQL user if targetId wasn't a mismatched numeric SQL ID
      if (!sqlUser && (!isNumericTarget || (sqlByEmail && String(sqlByEmail.id) === targetId))) {
        sqlUser = sqlByEmail;
      }
      if (!fsUser) fsUser = fsByEmail;
      if (!fbAuthUser) fbAuthUser = fbByEmail;
    }

    if (!sqlUser && !fsUser && !fbAuthUser) {
      recordStage('resolve_identity', tResolve, 'ok', 'Already deleted');
      return {
        status: 200,
        payload: {
          success: true,
          alreadyDeleted: true,
          status: 'COMPLETED',
          id: targetId,
          correlationId,
          stages,
          totalDurationMs: Date.now() - totalStartMs,
          message: 'Account was already deleted.',
        },
      };
    }

    const resolvedUid = String(fsUser?.uid || fbAuthUser?.uid || (isNumericTarget ? sqlUser?.id || targetId : targetId));
    const finalEmail = String(sqlUser?.email || fsUser?.email || fbAuthUser?.email || '').toLowerCase().trim();
    recordStage('resolve_identity', tResolve, 'ok', `uid=${resolvedUid}`);

    // 2. Self-deletion & primary administrator protection
    if (
      (sqlUser && sqlUser.id === req.user.id) ||
      (resolvedUid && resolvedUid === callerUid) ||
      (finalEmail && finalEmail === callerEmail) ||
      (finalEmail && primaryAdminEmail && finalEmail === primaryAdminEmail)
    ) {
      return {
        status: 400,
        payload: {
          correlationId,
          stages,
          message: 'Cannot delete the primary administrator or your own active account.',
        },
      };
    }

    // 3. Enforce strict organization isolation
    const tOrg = Date.now();
    const targetOrgId = String(fsUser?.organizationId || sqlUser?.organizationId || '').trim();
    if (callerOrgId !== 'org_default' && targetOrgId && targetOrgId !== callerOrgId) {
      let isMemberOfCallerOrg = false;
      if (firebaseFirestore) {
        const memberships = await withBound(
          FirebaseAdminService.getUserOrgMemberships(resolvedUid, finalEmail),
          3500,
          [] as any[]
        );
        isMemberOfCallerOrg = memberships.some((m) => String(m.organizationId) === callerOrgId);
      }
      if (!isMemberOfCallerOrg) {
        recordStage('verify_org_isolation', tOrg, 'error', `targetOrg=${targetOrgId}`);
        return {
          status: 403,
          payload: {
            correlationId,
            stages,
            message: 'Forbidden: Cannot delete a member belonging to another organization.',
          },
        };
      }
    }
    recordStage('verify_org_isolation', tOrg, 'ok');

    // Create durable DeletionJob record
    const jobId = crypto.randomUUID();
    const job = await DeletionJob.create({
      id: jobId,
      correlationId,
      organizationId: callerOrgId,
      targetId,
      targetUid: resolvedUid,
      targetEmail: finalEmail || null,
      requestedById: req.user.id,
      status: 'DELETING_LOCAL',
      attempts: 0,
      stagesJson: JSON.stringify(stages),
    });

    // 4. Disable account and revoke active sessions BEFORE destructive cleanup
    const tDisable = Date.now();
    if (sqlUser) {
      sqlUser.status = 'deactivated';
      sqlUser.tokenVersion = (sqlUser.tokenVersion ?? 0) + 1;
      await sqlUser.save();
    }
    if (firebaseAdminAuth && fbAuthUser?.uid) {
      await withBound(
        Promise.all([
          firebaseAdminAuth.updateUser(fbAuthUser.uid, { disabled: true }).catch(() => {}),
          firebaseAdminAuth.revokeRefreshTokens(fbAuthUser.uid).catch(() => {}),
        ]),
        2500,
        undefined
      );
    }
    recordStage('disable_and_revoke', tDisable, 'ok');

    // 5. SQLite transactional cleanup preserving project history & audit logs
    const tSql = Date.now();
    if (sqlUser) {
      try {
        const sqlId = sqlUser.id;
        await sequelize.transaction(async (t) => {
          await Project.update({ ownerId: req.user!.id }, { where: { ownerId: sqlId }, transaction: t });
          await sequelize.query('DELETE FROM project_members WHERE userId = :uid', {
            replacements: { uid: sqlId },
            transaction: t,
          });
          await Task.update({ assigneeId: null }, { where: { assigneeId: sqlId }, transaction: t });
          await Task.update({ reviewerId: null }, { where: { reviewerId: sqlId }, transaction: t });
          await Task.update({ creatorId: req.user!.id }, { where: { creatorId: sqlId }, transaction: t });
          await Attachment.update({ uploadedById: req.user!.id }, { where: { uploadedById: sqlId }, transaction: t });
          await ActivityLog.update({ userId: req.user!.id }, { where: { userId: sqlId }, transaction: t });
          await Comment.destroy({ where: { userId: sqlId }, transaction: t });
          await Notification.destroy({ where: { recipientId: sqlId }, transaction: t });
          await DirectMessage.destroy({
            where: { [Op.or]: [{ senderId: sqlId }, { recipientId: sqlId }] },
            transaction: t,
          });
          await ChatMessage.destroy({ where: { senderId: sqlId }, transaction: t });
          await UserPresence.destroy({ where: { userId: String(sqlId) }, transaction: t });
          if (finalEmail) {
            await PasswordResetOtp.destroy({ where: { email: finalEmail }, transaction: t });
          }
          await sqlUser!.destroy({ transaction: t });
        });
        recordStage('sqlite_cleanup', tSql, 'ok');
      } catch (sqlErr: any) {
        recordStage('sqlite_cleanup', tSql, 'error', sqlErr?.message || 'SQLite transaction failed');
        await job.update({
          status: 'FAILED',
          stagesJson: JSON.stringify(stages),
          lastError: sqlErr?.message || 'SQLite transaction failed',
        });
        return {
          status: 500,
          payload: {
            success: false,
            status: 'FAILED',
            jobId,
            correlationId,
            stages,
            message: 'Database cleanup failed safely. No partial deletion was committed.',
          },
        };
      }
    } else {
      recordStage('sqlite_cleanup', tSql, 'skipped', 'No SQLite record');
    }

    // 6. Bounded fast-path Firebase cleanup; fall back to durable background retry (202) instead of 502 timeout
    await job.update({
      status: 'CLEANING_FIREBASE',
      stagesJson: JSON.stringify(stages),
    });

    const fbAttempt = await DeletionJobService.executeCleanupAttempt(jobId);

    // Record audit log & broadcast real-time deletion event
    try {
      await ActivityLog.create({
        action: 'MEMBER_DELETED',
        details: `${req.user.name || 'Administrator'} deleted member ${finalEmail || resolvedUid} (ref: ${correlationId})`,
        userId: req.user.id,
      });
      if (firebaseFirestore) {
        withBound(
          FirebaseAdminService.createFirestoreAuditLog({
            user: req.user.name || 'Administrator',
            action: 'MEMBER_DELETED',
            activity: `${req.user.name || 'Administrator'} deleted member ${finalEmail || resolvedUid}`,
            status: 'VERIFIED',
            organizationId: callerOrgId,
            userId: req.user.id,
          }),
          2000,
          null
        ).catch(() => {});
      }
    } catch {}

    getSocketServer()?.to(`org:${callerOrgId}`).emit('team:member_deleted', {
      id: targetId,
      uid: resolvedUid,
      email: finalEmail,
      organizationId: callerOrgId,
      correlationId,
    });

    const updatedJob = await DeletionJob.findByPk(jobId);
    const finalStages = updatedJob?.stagesJson ? JSON.parse(updatedJob.stagesJson) : stages;

    if (fbAttempt.completed) {
      return {
        status: 200,
        payload: {
          success: true,
          status: 'COMPLETED',
          jobId,
          correlationId,
          id: targetId,
          email: finalEmail,
          stages: finalStages,
          totalDurationMs: Date.now() - totalStartMs,
          message: 'User permanently deleted across all databases and authentication providers.',
        },
      };
    }

    // Schedule durable exponential-backoff retry and return 202 Accepted (never HTTP 502!)
    DeletionJobService.scheduleBackgroundRetry(jobId, updatedJob?.attempts || 1);
    return {
      status: 202,
      payload: {
        success: true,
        status: 'CLEANING_FIREBASE',
        jobId,
        correlationId,
        id: targetId,
        email: finalEmail,
        stages: finalStages,
        totalDurationMs: Date.now() - totalStartMs,
        message: 'Account disabled and removed from workspace. Cloud cleanup is continuing in the background.',
      },
    };
  }

  public static async getDeletionJobStatus(req: AuthRequest, res: Response) {
    try {
      if (!req.user || normalizeRole(String(req.user.role)) !== 'ROLE_ADMIN') {
        return res.status(403).json({ message: 'Forbidden: Only Administrators can inspect deletion jobs.' });
      }
      const job = await DeletionJob.findByPk(String(req.params.jobId || ''));
      if (!job) {
        return res.status(404).json({ message: 'Deletion job not found.' });
      }
      if (req.organizationId && job.organizationId !== req.organizationId) {
        return res.status(403).json({ message: 'Forbidden: Deletion job belongs to another organization.' });
      }
      let stages = [];
      try {
        stages = job.stagesJson ? JSON.parse(job.stagesJson) : [];
      } catch {}
      return res.json({
        jobId: job.id,
        correlationId: job.correlationId,
        status: job.status,
        attempts: job.attempts,
        lastError: job.lastError,
        stages,
        completedAt: job.completedAt,
      });
    } catch (err: any) {
      return res.status(500).json({ message: err?.message || 'Failed to retrieve deletion job status.' });
    }
  }

  public static async deleteMember(req: AuthRequest, res: Response) {
    try {
      const targetId = String(req.params.id || '');
      const clientEmail = (req.query.email as string) || (req.body?.email as string) || '';
      const result = await TeamController.executeMemberDeletion(req, targetId, clientEmail);
      return res.status(result.status).json(result.payload);
    } catch (err: any) {
      console.error('Error in deleteMember:', err);
      return res.status(500).json({ message: err.message || 'Failed to delete user account.' });
    }
  }

  public static async bulkDeleteMembers(req: AuthRequest, res: Response) {
    try {
      const items: Array<{ id: string; email?: string }> = Array.isArray(req.body?.users)
        ? req.body.users
        : Array.isArray(req.body?.ids)
        ? req.body.ids.map((id: any) => ({ id: String(id) }))
        : [];

      if (items.length === 0) {
        return res.status(400).json({ message: 'At least one user ID is required for bulk deletion.' });
      }
      if (items.length > 50) {
        return res.status(400).json({ message: 'Cannot delete more than 50 users in a single request.' });
      }

      const results: Array<{ id: string; email?: string; success: boolean; status: number; message: string }> = [];
      for (const item of items) {
        try {
          const outcome = await TeamController.executeMemberDeletion(req, String(item.id || ''), item.email);
          results.push({
            id: String(item.id || ''),
            email: item.email,
            success: outcome.status >= 200 && outcome.status < 300,
            status: outcome.status,
            message: outcome.payload?.message || (outcome.status < 300 ? 'Deleted' : 'Failed'),
          });
        } catch (itemErr: any) {
          results.push({
            id: String(item.id || ''),
            email: item.email,
            success: false,
            status: 500,
            message: itemErr?.message || 'Unexpected deletion error',
          });
        }
      }

      const deletedCount = results.filter((r) => r.success).length;
      const failedCount = results.length - deletedCount;
      const overallStatus = failedCount === 0 ? 200 : deletedCount > 0 ? 207 : results[0]?.status || 500;

      return res.status(overallStatus).json({
        success: failedCount === 0,
        deletedCount,
        failedCount,
        results,
        message:
          failedCount === 0
            ? `${deletedCount} account(s) deleted successfully.`
            : `${deletedCount} deleted, ${failedCount} failed.`,
      });
    } catch (err: any) {
      console.error('Error in bulkDeleteMembers:', err);
      return res.status(500).json({ message: err.message || 'Bulk deletion failed.' });
    }
  }

  // =========================================================================
  // TEAM LEADER -> INVITE TEAMMATE ENDPOINTS
  // =========================================================================

  /**
   * GET /api/teams/eligible-teammates
   * Returns active employees created by Admin who can be invited by the Team Leader.
   * Filters out employees already assigned to the requesting Team Leader.
   * Annotates employees assigned to other teams with their current team name.
   */
  public static async getEligibleTeammates(req: AuthRequest, res: Response) {
    try {
      const leaderUid = req.firebaseUid || String(req.user?.uid || req.user?.id || '');
      if (!req.user) {
        return res.status(401).json({ message: 'Unauthorized: Authentication required.' });
      }

      const requesterRoleNorm = normalizeRole(String(req.user.role));
      if (requesterRoleNorm !== 'ROLE_MANAGER' && requesterRoleNorm !== 'ROLE_ADMIN') {
        return res.status(403).json({ message: 'Forbidden: Only authorized Team Leaders can access eligible teammates.' });
      }

      // Retrieve all users directly from Firestore scoped to active organization (Requirement 20)
      const targetOrgId = req.organizationId || (req.user as any)?.organizationId || 'org_default';
      let allUsers = await FirebaseAdminService.getFirestoreUsersByOrganization(targetOrgId);

      // Fallback to SQLite if Firestore has no users
      if (!allUsers || allUsers.length === 0) {
        const sqlUsers = await User.findAll({ attributes: { exclude: ['password'] } });
        allUsers = sqlUsers.map(u => ({
          id: u.id,
          uid: String(u.id),
          name: u.name,
          email: u.email,
          role: u.role === Role.ROLE_ADMIN ? 'admin' : u.role === Role.ROLE_MANAGER ? 'teamLeader' : 'employee',
          roleCode: u.role,
          designation: u.designation || 'Teammate',
          department: u.department || 'Engineering',
          status: u.status || 'active',
          experience: u.experience,
          skills: u.skills,
          gender: u.gender,
          profilePhoto: u.profilePhoto,
        }));
      }

      // Map Team Leaders (uid -> name) to provide current team assignment labels
      const teamLeaderMap = new Map<string, string>();
      for (const u of allUsers) {
        const r = normalizeRole(String(u.role || u.roleCode || ''));
        if (r === 'ROLE_MANAGER') {
          teamLeaderMap.set(u.uid, u.name || 'Team Leader');
        }
      }

      // Read existing invitations for this leader from Firestore team_invitations
      const currentTeamMemberUids = new Set<string>();
      if (firebaseFirestore) {
        try {
          const invSnap = await firebaseFirestore.collection('team_invitations')
            .where('teamLeaderId', '==', leaderUid)
            .get();
          invSnap.forEach(d => {
            const data = d.data();
            if (data.employeeId) currentTeamMemberUids.add(String(data.employeeId));
          });
        } catch (_invQueryErr) {
          console.warn('Notice: could not query team_invitations:', _invQueryErr);
        }
      }

      const eligibleEmployees: any[] = [];

      for (const userDoc of allUsers) {
        const userRoleNorm = normalizeRole(String(userDoc.role || userDoc.roleCode || ''));

        // Only include users whose role is employee
        if (userRoleNorm !== 'ROLE_EMPLOYEE') continue;

        const uid = String(userDoc.uid || userDoc.id);

        // Do NOT show employees already assigned to the current Team Leader
        if (userDoc.teamLeaderId === leaderUid || currentTeamMemberUids.has(uid)) {
          continue;
        }

        const isInactive = userDoc.status && String(userDoc.status).toLowerCase() === 'inactive';
        
        let isAssignedToOtherTeam = false;
        let currentTeam = 'Unassigned';
        let currentTeamLeaderId: string | null = null;
        let currentTeamLeaderName: string | null = null;

        // If assigned to another actual Team Leader
        if (userDoc.teamLeaderId && userDoc.teamLeaderId !== leaderUid && teamLeaderMap.has(userDoc.teamLeaderId)) {
          isAssignedToOtherTeam = true;
          currentTeamLeaderId = userDoc.teamLeaderId;
          currentTeamLeaderName = teamLeaderMap.get(userDoc.teamLeaderId) || 'Another Team';
          currentTeam = `${currentTeamLeaderName}'s Team`;
        }

        eligibleEmployees.push({
          id: uid,
          uid,
          name: userDoc.name || 'Teammate',
          email: userDoc.email || '',
          department: userDoc.department || 'Engineering',
          designation: userDoc.designation || 'Software Engineer',
          status: userDoc.status || 'active',
          gender: userDoc.gender || 'Male',
          profilePhoto: userDoc.profilePhoto || null,
          skills: userDoc.skills || '',
          experience: userDoc.experience || 1,
          currentTeam,
          currentTeamLeaderId,
          currentTeamLeaderName,
          isAssignedToOtherTeam,
          isAssignedToCurrentTeam: false,
          canInvite: !isInactive && !isAssignedToOtherTeam,
          createdAt: userDoc.createdAt || null,
        });
      }

      // Sort: Available (unassigned) first, then alphabetical by name
      eligibleEmployees.sort((a, b) => {
        if (a.canInvite && !b.canInvite) return -1;
        if (!a.canInvite && b.canInvite) return 1;
        return (a.name || '').localeCompare(b.name || '');
      });

      return res.json(eligibleEmployees);
    } catch (err: any) {
      console.error('Error in getEligibleTeammates:', err);
      return res.status(500).json({ message: err.message || 'Failed to fetch eligible teammates from Firestore.' });
    }
  }

  /**
   * POST /api/teams/invite-teammates
   * Accepts { employeeIds: string[] } or { employeeId: string }
   * Validates Team Leader authorization from Firestore.
   * Atomically updates Firestore users/{empId} and team_invitations collection.
   */
  public static async inviteTeammates(req: AuthRequest, res: Response) {
    try {
      const leaderUid = req.firebaseUid || String(req.user?.uid || '');
      if (!leaderUid || !req.user) {
        return res.status(401).json({ message: 'Unauthorized: Authentication required.' });
      }

      // 1. Backend authorization validation: never trust client-supplied roles
      const leaderProfile = await FirebaseAdminService.getFirestoreUserDoc(leaderUid);
      const requesterRoleNorm = normalizeRole(String(leaderProfile?.role || leaderProfile?.roleCode || req.user.role));
      if (requesterRoleNorm !== 'ROLE_MANAGER' && requesterRoleNorm !== 'ROLE_ADMIN') {
        return res.status(403).json({ message: 'Forbidden: Only authorized Team Leaders can invite teammates.' });
      }

      // 2. Validate employeeIds
      const rawIds = req.body.employeeIds || (req.body.employeeId ? [req.body.employeeId] : []);
      if (!Array.isArray(rawIds) || rawIds.length === 0) {
        return res.status(400).json({ message: 'Please select at least one eligible employee to invite.' });
      }

      const employeeIds: string[] = rawIds.map(id => String(id).trim()).filter(Boolean);
      if (employeeIds.length === 0) {
        return res.status(400).json({ message: 'Invalid employee selection.' });
      }

      const leaderName = leaderProfile?.name || req.user.name || 'Team Leader';
      const teamId = `team_${leaderUid}`;
      const invitedResults: any[] = [];
      const errors: string[] = [];

      for (const empId of employeeIds) {
        // Fetch employee document directly from Firestore or fallback to SQLite
        let empDoc = await FirebaseAdminService.getFirestoreUserDoc(empId);
        if (!empDoc) {
          let sqlUser: any = null;
          try {
            if (!isNaN(Number(empId))) {
              sqlUser = await User.findByPk(Number(empId));
            } else {
              sqlUser = await User.findOne({ where: { email: empId.toLowerCase() } });
            }
          } catch (_dbErr) {}

          if (sqlUser) {
            empDoc = {
              uid: String(sqlUser.id),
              id: String(sqlUser.id),
              name: sqlUser.name,
              email: sqlUser.email,
              role: sqlUser.role,
              roleCode: sqlUser.role,
              status: sqlUser.status || 'active',
              department: sqlUser.department || 'Engineering',
              designation: sqlUser.designation || 'Software Engineer',
            };
          } else {
            errors.push(`Employee record (${empId}) was not found.`);
            continue;
          }
        }

        // Validate that user is indeed an employee
        const empRoleNorm = normalizeRole(String(empDoc.role || empDoc.roleCode || ''));
        if (empRoleNorm !== 'ROLE_EMPLOYEE') {
          errors.push(`${empDoc.name || empDoc.email} is not registered as an employee.`);
          continue;
        }

        // Validate active status
        if (empDoc.status && String(empDoc.status).toLowerCase() === 'inactive') {
          errors.push(`${empDoc.name || empDoc.email} is inactive and cannot join a team.`);
          continue;
        }

        // Prevent duplicate assignment to the same team
        if (empDoc.teamLeaderId === leaderUid) {
          errors.push(`${empDoc.name || empDoc.email} is already in your team.`);
          continue;
        }

        // 3. Atomically update relationship in Firestore
        // A. Update users/{empId}
        const updatedFields = {
          teamLeaderId: leaderUid,
          teamId,
          invitedBy: leaderUid,
          invitationStatus: 'ACCEPTED',
          assignedAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        };
        await FirebaseAdminService.setFirestoreUserDoc(empId, updatedFields);

        // B. Store permanent membership record in team_invitations collection
        if (firebaseFirestore) {
          try {
            const inviteDocId = `${leaderUid}_${empId}`;
            await firebaseFirestore.collection('team_invitations').doc(inviteDocId).set({
              id: inviteDocId,
              teamLeaderId: leaderUid,
              teamLeaderName: leaderName,
              teamId,
              employeeId: empId,
              employeeName: empDoc.name || '',
              employeeEmail: empDoc.email || '',
              invitedBy: leaderUid,
              invitationStatus: 'ACCEPTED',
              createdAt: FieldValue.serverTimestamp(),
              updatedAt: FieldValue.serverTimestamp(),
            }, { merge: true });
          } catch (invErr) {
            console.warn('Notice: Writing to team_invitations collection error:', invErr);
          }
        }

        invitedResults.push({
          id: empId,
          uid: empId,
          name: empDoc.name,
          email: empDoc.email,
          teamLeaderId: leaderUid,
          teamId,
          invitationStatus: 'ACCEPTED',
        });
      }

      if (invitedResults.length === 0) {
        return res.status(400).json({
          message: errors.join(' ') || 'No eligible teammates could be invited.',
          errors,
        });
      }

      return res.status(200).json({
        success: true,
        message: `Successfully invited ${invitedResults.length} teammate(s) to your team.`,
        invited: invitedResults,
        warnings: errors.length > 0 ? errors : undefined,
      });
    } catch (err: any) {
      console.error('Error in inviteTeammates:', err);
      return res.status(500).json({ message: err.message || 'Failed to process team invitation in Firestore.' });
    }
  }

  /**
   * POST /api/teams/remove-teammate
   * Releases an employee from the Team Leader's team back to unassigned.
   */
  public static async removeTeammate(req: AuthRequest, res: Response) {
    try {
      const leaderUid = req.firebaseUid || String(req.user?.uid || '');
      if (!leaderUid || !req.user) {
        return res.status(401).json({ message: 'Unauthorized: Authentication required.' });
      }

      const leaderProfile = await FirebaseAdminService.getFirestoreUserDoc(leaderUid);
      const requesterRoleNorm = normalizeRole(String(leaderProfile?.role || leaderProfile?.roleCode || req.user.role));
      if (requesterRoleNorm !== 'ROLE_MANAGER' && requesterRoleNorm !== 'ROLE_ADMIN') {
        return res.status(403).json({ message: 'Forbidden: Only authorized Team Leaders can release teammates.' });
      }

      const empId = req.params.employeeId || req.body.employeeId;
      if (!empId) {
        return res.status(400).json({ message: 'Employee ID is required.' });
      }

      const empDoc = await FirebaseAdminService.getFirestoreUserDoc(empId);
      if (!empDoc) {
        return res.status(404).json({ message: 'Employee not found.' });
      }

      if (empDoc.teamLeaderId !== leaderUid && requesterRoleNorm !== 'ROLE_ADMIN') {
        return res.status(403).json({ message: 'You can only release teammates from your own team.' });
      }

      // Reset teamLeaderId to null in Firestore
      await FirebaseAdminService.setFirestoreUserDoc(empId, {
        teamLeaderId: null,
        teamId: null,
        invitationStatus: 'UNASSIGNED',
        updatedAt: FieldValue.serverTimestamp(),
      });

      // Remove from team_invitations
      if (firebaseFirestore) {
        try {
          await firebaseFirestore.collection('team_invitations').doc(`${leaderUid}_${empId}`).delete();
        } catch (_delErr) {}
      }

      return res.json({ success: true, message: `${empDoc.name} has been removed from your team.` });
    } catch (err: any) {
      console.error('Error in removeTeammate:', err);
      return res.status(500).json({ message: err.message || 'Failed to release teammate.' });
    }
  }
}

