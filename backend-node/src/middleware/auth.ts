import { Request, Response, NextFunction } from 'express';
import { Role } from '../models/User';
import { User } from '../models/User';
import { FirebaseAdminService } from '../config/firebaseAdmin';

export interface AuthenticatedUser {
  id: number;
  email: string;
  role: Role;
  name?: string;
  uid?: string;
  organizationId?: string;
  platformAdmin?: boolean;
}

export interface AuthRequest extends Request {
  user?: AuthenticatedUser;
  firebaseUid?: string;
  organizationId?: string;
  orgRole?: string;
  orgMembership?: any;
  allMemberships?: any[];
}

import { getJwtSecret } from '../config/secrets';

const JWT_SECRET = getJwtSecret();

import jwt from 'jsonwebtoken';

const BLOCKED_ACCOUNT_STATUSES = new Set([
  'deactivated',
  'disabled',
  'inactive',
  'suspended',
  'deleted',
  'revoked',
  'banned',
]);

const isBlockedAccountStatus = (status?: unknown): boolean => {
  if (!status) return false;
  return BLOCKED_ACCOUNT_STATUSES.has(String(status).trim().toLowerCase());
};

export interface VerifiedTokenResult {
  user: AuthenticatedUser;
  firebaseUid?: string;
}

export const verifyAuthToken = async (token: string): Promise<VerifiedTokenResult | null> => {
  if (!token) return null;

  try {
    const decodedJwt = jwt.verify(token, JWT_SECRET) as any;
    if (decodedJwt && (decodedJwt.id || decodedJwt.email)) {
      let databaseUser = null;
      try {
        if (decodedJwt.id && typeof decodedJwt.id === 'number') {
          databaseUser = await User.findByPk(decodedJwt.id);
        } else if (decodedJwt.email) {
          databaseUser = await User.findOne({ where: { email: decodedJwt.email.toLowerCase() } });
        }
      } catch (_dbErr) {}

      if (!databaseUser && typeof decodedJwt.id === 'number') {
        return null;
      }

      if (databaseUser) {
        if (isBlockedAccountStatus(databaseUser.status) || String(databaseUser.status || '').toLowerCase() === 'invited') {
          return null;
        }
        const dbTokenVersion = databaseUser.tokenVersion ?? 0;
        if (
          (typeof decodedJwt.tokenVersion === 'number' && decodedJwt.tokenVersion !== dbTokenVersion) ||
          (dbTokenVersion > 0 && typeof decodedJwt.tokenVersion !== 'number')
        ) {
          return null;
        }
      }

      const rawRole = databaseUser?.role || decodedJwt.role;
      const role = normalizeRole(rawRole) as Role;
      if (!role) return null;

      let resolvedUid = String(decodedJwt.id || '');
      if ((!resolvedUid || resolvedUid === '900000' || !isNaN(Number(resolvedUid))) && (decodedJwt.email || databaseUser?.email)) {
        try {
          const emailToLook = decodedJwt.email || databaseUser?.email;
          const fsUser = await FirebaseAdminService.getUserByEmailFromFirestore(emailToLook);
          if (fsUser?.uid) resolvedUid = fsUser.uid;
        } catch (_fsLookupErr) {}
      }

      return {
        firebaseUid: resolvedUid || undefined,
        user: {
          id: databaseUser ? databaseUser.id : (typeof decodedJwt.id === 'number' ? decodedJwt.id : 900000),
          email: decodedJwt.email || databaseUser?.email || '',
          role,
          name: databaseUser?.name || decodedJwt.name || (decodedJwt.email ? decodedJwt.email.split('@')[0] : 'User'),
          uid: resolvedUid || String(decodedJwt.id || ''),
          organizationId: databaseUser?.organizationId || decodedJwt.organizationId,
          platformAdmin: Boolean(decodedJwt.platformAdmin === true),
        },
      };
    }
  } catch (_jwtErr) {}

  try {
    const decoded = await FirebaseAdminService.verifyIdToken(token);
    let profile: any = null;
    try {
      profile = await FirebaseAdminService.getFirestoreUserDoc(decoded.uid);
    } catch (_fsErr) {}

    let databaseUser = null;
    try {
      const emailLookup = decoded.email || profile?.email;
      if (emailLookup) {
        databaseUser = await User.findOne({ where: { email: emailLookup.toLowerCase() } });
      }
    } catch (_dbErr) {}

    if (!profile && !databaseUser) return null;
    if (
      profile?.active === false ||
      (process.env.NODE_ENV === 'production' && profile && profile.active !== true) ||
      isBlockedAccountStatus(databaseUser?.status) ||
      isBlockedAccountStatus(profile?.status) ||
      (String(databaseUser?.status || '').toLowerCase() === 'invited' && String(profile?.status || '').toLowerCase() !== 'active' && profile?.active !== true) ||
      (!databaseUser && String(profile?.status || '').toLowerCase() === 'invited' && profile?.active !== true)
    ) {
      return null;
    }

    const rawRole = profile?.role || profile?.roleCode || databaseUser?.role;
    const role = normalizeRole(String(rawRole || '')) as Role;
    if (!role) return null;

    return {
      firebaseUid: decoded.uid,
      user: {
        id: databaseUser ? databaseUser.id : 900000,
        email: decoded.email || String(profile?.email || ''),
        role,
        name: String(profile?.name || decoded.name || databaseUser?.name || decoded.email?.split('@')[0] || 'User'),
        uid: decoded.uid,
        organizationId: String(profile?.organizationId || databaseUser?.organizationId || ''),
        platformAdmin: decoded?.platformAdmin === true || profile?.platformAdmin === true,
      },
    };
  } catch (_err) {
    return null;
  }
};

export const authenticateToken = async (req: AuthRequest, res: Response, next: NextFunction) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ message: 'Access Token Required' });
  }

  // 1. First attempt verification as a local Backend JWT
  try {
    const decodedJwt = jwt.verify(token, JWT_SECRET) as any;
    if (decodedJwt && (decodedJwt.id || decodedJwt.email)) {
      let databaseUser = null;
      try {
        if (decodedJwt.id && typeof decodedJwt.id === 'number') {
          databaseUser = await User.findByPk(decodedJwt.id);
        } else if (decodedJwt.email) {
          databaseUser = await User.findOne({ where: { email: decodedJwt.email.toLowerCase() } });
        }
      } catch (dbErr) {
        console.warn('Database user lookup warning for JWT user:', dbErr);
      }

      if (!databaseUser && typeof decodedJwt.id === 'number') {
        return res.status(401).json({
          message: 'Account no longer exists or session has been revoked. Please sign in again.',
        });
      }

      if (databaseUser) {
        if (isBlockedAccountStatus(databaseUser.status) || String(databaseUser.status || '').toLowerCase() === 'invited') {
          return res.status(403).json({
            message: 'Access Denied: Your account is currently inactive or deactivated. Please contact your administrator.',
          });
        }
        const dbTokenVersion = databaseUser.tokenVersion ?? 0;
        if (
          (typeof decodedJwt.tokenVersion === 'number' && decodedJwt.tokenVersion !== dbTokenVersion) ||
          (dbTokenVersion > 0 && typeof decodedJwt.tokenVersion !== 'number')
        ) {
          return res.status(401).json({
            message: 'Session has been revoked or expired. Please sign in again.',
          });
        }
      }

      const rawRole = databaseUser?.role || decodedJwt.role;
      const role = normalizeRole(rawRole) as Role;
      if (!role) {
        return res.status(403).json({
          message: 'Your account role could not be verified. Please contact your administrator.'
        });
      }
      let resolvedUid = String(decodedJwt.id || '');
      if ((!resolvedUid || resolvedUid === '900000' || !isNaN(Number(resolvedUid))) && (decodedJwt.email || databaseUser?.email)) {
        try {
          const emailToLook = decodedJwt.email || databaseUser?.email;
          const fsUser = await FirebaseAdminService.getUserByEmailFromFirestore(emailToLook);
          if (fsUser?.uid) {
            resolvedUid = fsUser.uid;
          }
        } catch (_fsLookupErr) {}
      }

      req.firebaseUid = resolvedUid || undefined;
      req.user = {
        id: databaseUser ? databaseUser.id : (typeof decodedJwt.id === 'number' ? decodedJwt.id : 900000),
        email: decodedJwt.email || databaseUser?.email || '',
        role,
        name: databaseUser?.name || decodedJwt.name || (decodedJwt.email ? decodedJwt.email.split('@')[0] : 'User'),
        uid: resolvedUid || String(decodedJwt.id || ''),
        organizationId: databaseUser?.organizationId || decodedJwt.organizationId,
        platformAdmin: Boolean(decodedJwt.platformAdmin === true),
      };
      return next();
    }
  } catch (_jwtErr) {
    // Not a valid local JWT, proceed to verify as a Firebase ID token
  }

  // 2. Attempt verification as a Google Firebase ID token
  try {
    const decoded = await FirebaseAdminService.verifyIdToken(token);
    req.firebaseUid = decoded.uid;

    let profile: any = null;
    try {
      profile = await FirebaseAdminService.getFirestoreUserDoc(decoded.uid);
    } catch (fsErr) {
      console.warn('Firestore user doc lookup warning:', fsErr);
    }

    let databaseUser = null;
    try {
      const emailLookup = decoded.email || profile?.email;
      if (emailLookup) {
        databaseUser = await User.findOne({ where: { email: emailLookup.toLowerCase() } });
      }
    } catch (dbErr) {
      console.warn('Database user lookup warning for Firebase user:', dbErr);
    }

    const rawRole = profile?.role || profile?.roleCode || databaseUser?.role;
    const role = normalizeRole(String(rawRole || ''));

    // Strictly deny access if the account has not been provisioned by an admin
    if (!profile && !databaseUser) {
      return res.status(403).json({
        message: 'Access Denied: Your email account has not been authorized by an administrator.'
      });
    }

    if (
      profile?.active === false ||
      isBlockedAccountStatus(databaseUser?.status) ||
      isBlockedAccountStatus(profile?.status) ||
      (String(databaseUser?.status || '').toLowerCase() === 'invited' && String(profile?.status || '').toLowerCase() !== 'active' && profile?.active !== true) ||
      (!databaseUser && String(profile?.status || '').toLowerCase() === 'invited' && profile?.active !== true)
    ) {
      return res.status(403).json({
        message: 'Access Denied: Your account is inactive or has been disabled. Please contact your administrator.'
      });
    }

    if (!role) {
      return res.status(403).json({
        message: 'Access Denied: No authorized role assigned to this account.'
      });
    }

    req.user = {
      id: databaseUser ? databaseUser.id : 900000,
      email: decoded.email || String(profile?.email || ''),
      role: role as Role,
      name: String(profile?.name || decoded.name || databaseUser?.name || decoded.email?.split('@')[0] || 'User'),
      uid: decoded.uid,
      organizationId: String(profile?.organizationId || databaseUser?.organizationId || ''),
      platformAdmin: decoded?.platformAdmin === true || profile?.platformAdmin === true,
    };
    return next();
  } catch (err: any) {
    console.error('Authentication token verification failed:', err?.message || err);
    return res.status(401).json({ message: 'Invalid or expired access token.' });
  }
};

export const normalizeRole = (roleStr: string): string => {
  if (!roleStr) return '';
  const r = roleStr.toUpperCase().replace(/\s+/g, '_');
  if (r === 'ROLE_ADMIN' || r === 'ADMIN') return 'ROLE_ADMIN';
  if (r === 'ROLE_MANAGER' || r === 'TEAMLEADER' || r === 'TEAM_LEADER' || r === 'ROLE_TEAM_LEAD' || r === 'ROLE_TEAM_LEADER' || r === 'MANAGER' || r === 'LEAD' || r === 'TEAM_LEAD' || r === 'TEAMLEAD') return 'ROLE_MANAGER';
  if (r === 'ROLE_EMPLOYEE' || r === 'EMPLOYEE') return 'ROLE_EMPLOYEE';
  return roleStr;
};

export const requireRole = (...allowedRoles: (Role | string)[]) => {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ message: 'Unauthorized: Authentication required.' });
    }

    const userRoleNorm = normalizeRole(req.user.role);
    const allowedNorm = allowedRoles.map(r => normalizeRole(r));

    if (!allowedNorm.includes(userRoleNorm)) {
      return res.status(403).json({ message: 'Forbidden: Insufficient privileges. Account authorized role required.' });
    }

    next();
  };
};

export const optionalAuthenticateToken = async (req: AuthRequest, res: Response, next: NextFunction) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];
  if (!token) return next();

  const verified = await verifyAuthToken(token);
  if (verified) {
    req.user = verified.user;
    req.firebaseUid = verified.firebaseUid;
  }
  return next();
};
