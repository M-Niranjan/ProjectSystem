import { Response } from 'express';
import { DirectMessage, User, Task, CommMessage, CommConversationMeta, UserPresence } from '../models';
import { AuthRequest } from '../middleware/auth';
import { Op } from 'sequelize';
import { firebaseFirestore, FieldValue } from '../config/firebaseAdmin';
import { NotificationService } from '../services/notificationService';
import {
  buildUserIdSet,
  createAndPersistMessage,
  getUserPrivacyPreferences,
  hasVerifiedMembership,
  loadOrHydrateCommMessage,
  loadOrHydrateConversationMeta,
  markConversationMessagesRead,
  markMessageDelivered,
  mirrorConversationPatchToFirestore,
  mirrorMessagePatchToFirestore,
  safeJsonParse,
  sanitizeMessageText,
  serializeCommMessage,
  serializeConversationMeta,
} from '../services/commService';
import {
  emitToConversation,
  emitToConversationAndUsers,
  emitToUser,
  getSocketServer,
  isUserConnected,
  resolveConnectedUserName,
} from '../services/socketService';

const hasMessageAccess = (msg: CommMessage, callerIds: string[], orgId: string): boolean => {
  if (msg.organizationId && orgId && msg.organizationId !== orgId) return false;
  if (msg.conversationType !== 'dm') return true;
  const participants = safeJsonParse<string[]>(msg.participantIds, []);
  return (
    callerIds.includes(msg.senderId) ||
    Boolean(msg.recipientId && callerIds.includes(msg.recipientId)) ||
    participants.some((p) => callerIds.includes(String(p)))
  );
};

const hasConversationMetaAccess = (meta: CommConversationMeta, callerIds: string[], orgId: string): boolean => {
  if (meta.organizationId && orgId && meta.organizationId !== orgId) return false;
  if (meta.type !== 'dm') return true;
  const participants = safeJsonParse<string[]>(meta.participantIds, []);
  return hasVerifiedMembership(callerIds, participants);
};

const isAuthorizedConversationAccess = (
  conversationId: string,
  callerIds: string[],
  orgId: string
): boolean => {
  const cid = String(conversationId || '').trim();
  if (!cid) return false;
  if (cid.startsWith('ch_') || cid.startsWith('team_')) {
    const cleanOrg = String(orgId || '').trim();
    if (!cleanOrg) return false;
    if (cid.startsWith(`ch_${cleanOrg}_`) || cid.startsWith(`team_${cleanOrg}_`)) {
      return true;
    }
    if (/^(?:ch|team)_org_/.test(cid)) {
      return false;
    }
    return true;
  }
  if (cid.startsWith('ai_')) {
    return callerIds.some((c) => cid.endsWith(`_${c}`));
  }
  const participants = cid.split('_');
  return participants.some((p) => callerIds.some((c) => c.toLowerCase() === p.toLowerCase()));
};

const isDirectConversationParticipant = (
  conversationId: string,
  callerIds: string[],
  orgId?: string
): boolean => {
  return isAuthorizedConversationAccess(conversationId, callerIds, orgId || '');
};

export class MessageController {
  /**
   * GET /api/messages/conversations/:conversationId/messages
   * Returns conversation-isolated messages strictly scoped by organizationId and conversationId.
   */
  public static async getConversationMessages(req: AuthRequest, res: Response) {
    try {
      if (!req.user) return res.status(401).json({ message: 'Unauthorized' });

      const { conversationId } = req.params;
      if (!conversationId) {
        return res.status(400).json({ message: 'Conversation ID is required.' });
      }

      const orgId = req.organizationId || (req.user as any)?.organizationId || (req.headers['x-organization-id'] as string) || 'org_default';
      const callerUid = req.firebaseUid || String((req.user as any).uid || req.user.id);
      const callerIds = buildUserIdSet({
        id: req.user.id,
        uid: (req.user as any).uid,
        firebaseUid: req.firebaseUid,
        email: req.user.email,
      });

      // Validate conversation participation and organization scoping
      if (!isAuthorizedConversationAccess(conversationId, callerIds, orgId)) {
        return res.status(403).json({ message: 'Access denied: You are not a participant in this conversation.' });
      }
      const existingMeta = await CommConversationMeta.findByPk(conversationId);
      if (existingMeta && !hasConversationMetaAccess(existingMeta, callerIds, orgId)) {
        return res.status(403).json({ message: 'Access denied: You are not authorized for this conversation.' });
      }

      const limit = Math.min(150, Math.max(1, Number(req.query.limit) || 60));
      const beforeIso = typeof req.query.before === 'string' ? req.query.before : null;
      const beforeMs = beforeIso && !isNaN(new Date(beforeIso).getTime()) ? new Date(beforeIso).getTime() : null;

      const whereClause: any = {
        conversationId,
        organizationId: orgId,
      };
      if (beforeMs !== null) {
        whereClause.sentAt = { [Op.lt]: new Date(beforeMs) };
      }

      const sqlRows = await CommMessage.findAll({
        where: whereClause,
        order: [['sentAt', 'DESC']],
        limit: limit + 1,
      });

      const sqlOrdered = sqlRows
        .slice(0, limit)
        .reverse()
        .map((m) => serializeCommMessage(m, callerIds))
        .filter((m) => !(m.deletedFor || []).some((id) => callerIds.includes(String(id))));

      if (firebaseFirestore && sqlRows.length < limit) {
        const snap = await firebaseFirestore
          .collection('messages')
          .where('conversationId', '==', conversationId)
          .where('organizationId', '==', orgId)
          .limit(limit + 50)
          .get();

        const fsMessages = snap.docs
          .map((d) => ({ id: d.id, messageId: d.id, ...d.data() } as any))
          .filter((m: any) => {
            const deletedFor = Array.isArray(m.deletedFor) ? m.deletedFor : [];
            if (deletedFor.some((id: any) => callerIds.includes(String(id)))) return false;
            if (beforeMs !== null) {
              const t = new Date(m.sentAt || m.createdAt || m.timestamp || 0).getTime();
              if (!Number.isFinite(t) || t >= beforeMs) return false;
            }
            return true;
          })
          .sort((a: any, b: any) => {
            const tA = new Date(a.sentAt || a.createdAt || a.timestamp || 0).getTime();
            const tB = new Date(b.sentAt || b.createdAt || b.timestamp || 0).getTime();
            return tA - tB;
          });

        const byId = new Map<string, any>();
        for (const fm of fsMessages) byId.set(String(fm.id), fm);
        for (const sm of sqlOrdered) byId.set(String(sm.id), sm);

        const combined = Array.from(byId.values()).sort((a: any, b: any) => {
          const tA = new Date(a.sentAt || a.createdAt || a.timestamp || 0).getTime();
          const tB = new Date(b.sentAt || b.createdAt || b.timestamp || 0).getTime();
          return tA - tB;
        });

        const hasMore = combined.length > limit || sqlRows.length > limit;
        const page = combined.length > limit ? combined.slice(-limit) : combined;
        res.setHeader('X-Has-More', hasMore ? 'true' : 'false');
        return res.json(page);
      }

      if (sqlRows.length > 0) {
        const hasMore = sqlRows.length > limit;
        res.setHeader('X-Has-More', hasMore ? 'true' : 'false');
        return res.json(sqlOrdered);
      }

      return res.json([]);
    } catch (err: any) {
      console.error('Error in getConversationMessages:', err);
      return res.status(500).json({ error: err.message });
    }
  }

  public static async getConversation(req: AuthRequest, res: Response) {
    try {
      if (!req.user) return res.status(401).send('Unauthorized');

      const currentUserId = req.user.id;
      const contactParam = req.params.contactId;
      const contactId = parseInt(contactParam);

      if (isNaN(contactId)) {
        // String UID: if Firestore is active, compute deterministic conversationId
        const callerUid = req.firebaseUid || String((req.user as any).uid || req.user.id);
        const convId = [callerUid, contactParam].sort().join('_');
        req.params.conversationId = convId;
        return MessageController.getConversationMessages(req, res);
      }

      const orgId = req.organizationId || (req.headers['x-organization-id'] as string) || 'org_default';
      const targetUser = await User.findByPk(contactId);
      if (targetUser && targetUser.organizationId && orgId && targetUser.organizationId !== orgId) {
        return res.status(403).json({ message: 'Forbidden: Contact belongs to another organization.' });
      }

      const messages = await DirectMessage.findAll({
        where: {
          [Op.or]: [
            { senderId: currentUserId, recipientId: contactId },
            { senderId: contactId, recipientId: currentUserId },
          ],
        },
        include: [
          { model: User, as: 'sender', attributes: { exclude: ['password'] } },
          { model: User, as: 'recipient', attributes: { exclude: ['password'] } },
          { model: Task, as: 'task' },
        ],
        order: [['createdAt', 'ASC']],
      });

      // Mark messages received from contact as read
      await DirectMessage.update(
        { isRead: true },
        {
          where: {
            recipientId: currentUserId,
            senderId: contactId,
            isRead: false,
          },
        }
      );

      return res.json(messages);
    } catch (err: any) {
      console.error('Error in getConversation:', err);
      return res.status(500).json({ error: err.message });
    }
  }

  public static async sendMessage(req: AuthRequest, res: Response) {
    try {
      if (!req.user) return res.status(401).send('Unauthorized');

      const senderId = req.user.id;
      const { content, recipient, recipientId, taskId } = req.body;

      const targetRecipientId = recipientId || (recipient ? recipient.id : null);
      if (!targetRecipientId) {
        return res.status(400).send('Recipient ID is required');
      }

      const targetOrgId = req.organizationId || (req.headers['x-organization-id'] as string) || (req.user as any)?.organizationId || 'org_default';
      const recipientUser = await User.findByPk(Number(targetRecipientId));
      if (recipientUser && recipientUser.organizationId && targetOrgId && recipientUser.organizationId !== targetOrgId) {
        return res.status(403).json({ message: 'Forbidden: Recipient belongs to another organization.' });
      }

      const dm = await DirectMessage.create({
        content: sanitizeMessageText(content || ''),
        senderId,
        recipientId: targetRecipientId,
        taskId: taskId ? Number(taskId) : null,
        isRead: false,
      });

      const savedDm = await DirectMessage.findByPk(dm.id, {
        include: [
          { model: User, as: 'sender', attributes: { exclude: ['password'] } },
          { model: User, as: 'recipient', attributes: { exclude: ['password'] } },
          { model: Task, as: 'task' },
        ],
      });

      // Dispatch targeted notification to recipient
      const senderName = req.user.name || 'User';

      // Check for mentions (strictly scoped to the current organization)
      const mentionMatches = (content || '').match(/@([\w.-]+)/g);
      if (mentionMatches && mentionMatches.length > 0) {
        for (const match of mentionMatches) {
          const mentionName = match.replace('@', '').toLowerCase();
          const mentionedUser = await User.findOne({
            where: {
              name: { [Op.like]: `%${mentionName}%` },
              organizationId: targetOrgId,
            }
          });
          if (mentionedUser && mentionedUser.id !== req.user.id) {
            await NotificationService.sendNotification({
              recipientUid: (mentionedUser as any).uid || String(mentionedUser.id),
              recipientId: mentionedUser.id,
              recipientEmail: mentionedUser.email,
              senderUid: req.firebaseUid || String(req.user.id),
              senderName,
              organizationId: targetOrgId,
              type: 'MENTION',
              title: 'New Mention in Chat',
              message: `${senderName} mentioned you in a message: "${content.slice(0, 80)}"`,
              entityId: targetRecipientId,
              entityType: 'conversation',
              actionUrl: `/messages?contactId=${req.user.id}`,
            });
          }
        }
      }

      // Send Direct Message Notification
      await NotificationService.sendNotification({
        recipientId: targetRecipientId,
        senderUid: req.firebaseUid || String(req.user.id),
        senderName,
        organizationId: targetOrgId,
        type: 'NEW_MESSAGE',
        title: `New message from ${senderName}`,
        message: content ? (content.length > 100 ? `${content.slice(0, 97)}...` : content) : 'Sent an attachment',
        entityId: targetRecipientId,
        entityType: 'conversation',
        actionUrl: `/messages?contactId=${req.user.id}`,
      });

      return res.json(savedDm);
    } catch (err: any) {
      console.error('Error in sendMessage:', err);
      return res.status(500).json({ error: err.message });
    }
  }

  public static async getUnread(req: AuthRequest, res: Response) {
    try {
      if (!req.user) return res.status(401).send('Unauthorized');

      const unread = await DirectMessage.findAll({
        where: {
          recipientId: req.user.id,
          isRead: false,
        },
        include: [
          { model: User, as: 'sender', attributes: { exclude: ['password'] } },
        ],
        order: [['createdAt', 'DESC']],
      });

      return res.json(unread);
    } catch (err: any) {
      console.error('Error in getUnread:', err);
      return res.status(500).json({ error: err.message });
    }
  }

  public static async getPresenceList(req: AuthRequest, res: Response) {
    try {
      if (!req.user) return res.status(401).json({ message: 'Unauthorized' });
      const orgId = req.organizationId || (req.headers['x-organization-id'] as string) || 'org_default';
      const rows = await UserPresence.findAll({ where: { organizationId: orgId } });

      const result = await Promise.all(
        rows.map(async (r) => {
          const privacy = await getUserPrivacyPreferences(r.sqlUserId);
          const connected = isUserConnected(r.userId) || (r.sqlUserId ? isUserConnected(String(r.sqlUserId)) : false);
          const effectiveOnline = privacy.onlineStatus ? (connected || r.isOnline) : false;
          return {
            userId: r.userId,
            sqlUserId: r.sqlUserId,
            isOnline: effectiveOnline,
            status: effectiveOnline ? (r.status === 'offline' ? 'online' : r.status) : 'offline',
            lastSeen: privacy.lastSeenPrivacy === 'nobody' ? null : r.lastSeen?.toISOString(),
          };
        })
      );

      return res.json(result);
    } catch (err: any) {
      if (err?.message === 'Invalid read acknowledgement' || err?.message === 'Invalid message read position') {
        return res.status(400).json({ message: err.message });
      }
      return res.status(500).json({ error: err.message });
    }
  }

  public static async getConversations(req: AuthRequest, res: Response) {
    try {
      if (!req.user) return res.status(401).json({ message: 'Unauthorized' });
      const orgId = req.organizationId || (req.headers['x-organization-id'] as string) || 'org_default';
      const callerIds = buildUserIdSet({
        id: req.user.id,
        uid: (req.user as any).uid,
        firebaseUid: req.firebaseUid,
        email: req.user.email,
      });

      const rows = await CommConversationMeta.findAll({
        where: { organizationId: orgId },
        order: [['lastMessageAt', 'DESC']],
      });

      let fsConvs: any[] = [];
      if (firebaseFirestore && callerIds.length > 0) {
        const fsSnap = await firebaseFirestore
          .collection('conversations')
          .where('organizationId', '==', orgId)
          .where('participantIds', 'array-contains-any', callerIds.slice(0, 10))
          .limit(100)
          .get();

        fsConvs = fsSnap.docs
          .map((d) => {
            const data = d.data() || {};
            const participants: string[] = Array.isArray(data.participantIds)
              ? data.participantIds.map(String)
              : Array.isArray(data.participants)
                ? data.participants.map(String)
                : [];
            const convType = String(data.type || 'dm');
            if (convType === 'dm' && participants.length > 0 && !hasVerifiedMembership(callerIds, participants)) {
              return null;
            }
            let lastAtIso: string | null = null;
            if (data.lastMessageAt?.toDate) {
              lastAtIso = data.lastMessageAt.toDate().toISOString();
            } else if (data.lastMessageAt?.seconds) {
              lastAtIso = new Date(data.lastMessageAt.seconds * 1000).toISOString();
            } else if (typeof data.lastMessageAt === 'string') {
              lastAtIso = data.lastMessageAt;
            }

            const rawUnreads = data.unreadCounts && typeof data.unreadCounts === 'object' ? data.unreadCounts : {};
            let authCount = 0;
            let foundNested = false;
            callerIds.forEach((id) => {
              const safeId = id.replace(/\./g, '_');
              if (typeof rawUnreads[id] === 'number') {
                authCount = Math.max(authCount, rawUnreads[id]);
                foundNested = true;
              }
              if (typeof rawUnreads[safeId] === 'number') {
                authCount = Math.max(authCount, rawUnreads[safeId]);
                foundNested = true;
              }
            });
            if (!foundNested) {
              callerIds.forEach((id) => {
                const safeId = id.replace(/\./g, '_');
                if (typeof data[`unreadCounts.${id}`] === 'number') authCount = Math.max(authCount, data[`unreadCounts.${id}`]);
                if (typeof data[`unreadCounts.${safeId}`] === 'number') authCount = Math.max(authCount, data[`unreadCounts.${safeId}`]);
              });
            }
            const normalizedCounts: Record<string, number> = { ...rawUnreads };
            callerIds.forEach((id) => {
              normalizedCounts[id] = authCount;
            });

            return {
              id: d.id,
              conversationId: String(data.conversationId || d.id),
              organizationId: String(data.organizationId || orgId),
              type: convType,
              title: String(data.title || 'Conversation'),
              participantIds: participants,
              lastMessageId: data.lastMessageId || null,
              lastMessageText: data.lastMessageText || '',
              lastMessageAt: lastAtIso,
              lastSenderId: data.lastSenderId || null,
              lastSenderName: data.lastSenderName || null,
              lastMessageStatus: data.lastMessageStatus || 'sent',
              unreadCount: authCount,
              unreadCounts: normalizedCounts,
              revision: Number(data.unreadRevision || data.revision || 0),
              directKey: data.directKey || null,
              mutedBy: Array.isArray(data.mutedBy) ? data.mutedBy : [],
              archivedBy: Array.isArray(data.archivedBy) ? data.archivedBy : [],
              pinnedBy: Array.isArray(data.pinnedBy) ? data.pinnedBy : [],
            };
          })
          .filter((item): item is NonNullable<typeof item> => Boolean(item))
          .sort((a, b) => new Date(b.lastMessageAt || 0).getTime() - new Date(a.lastMessageAt || 0).getTime());

        if (rows.length === 0) {
          return res.json(fsConvs);
        }
      }

      const authorizedConvs = rows
        .map(serializeConversationMeta)
        .filter((c) => {
          if (c.type !== 'dm') return true;
          if (c.participantIds && c.participantIds.length > 0) {
            return c.participantIds.some((pid) => callerIds.includes(String(pid)));
          }
          return c.conversationId.split('_').some((p) => callerIds.some((id) => id.toLowerCase() === p.toLowerCase()));
        });

      const readPosByConv = new Map<string, number>();
      rows.forEach((r) => {
        const rp = safeJsonParse<Record<string, number>>(r.readPositions, {});
        let maxPos = 0;
        callerIds.forEach((id) => {
          if (typeof rp[id] === 'number' && rp[id] > maxPos) maxPos = rp[id];
        });
        readPosByConv.set(r.conversationId, maxPos);
      });

      const convIds = authorizedConvs.map((c) => c.conversationId);
      const unreadByConv: Record<string, number> = {};
      if (convIds.length > 0) {
        const incomingRows = await CommMessage.findAll({
          where: {
            organizationId: orgId,
            conversationId: { [Op.in]: convIds },
            senderId: { [Op.notIn]: callerIds },
            isDeleted: false,
          },
          attributes: ['id', 'conversationId', 'readBy', 'deletedFor', 'sentAt', 'createdAt'],
        });

        for (const msg of incomingRows) {
          const deletedFor = safeJsonParse<string[]>(msg.deletedFor, []);
          if (deletedFor.some((id) => callerIds.includes(String(id)))) continue;
          const privateReadPos = readPosByConv.get(msg.conversationId) || 0;
          const msgSeq = (msg.sentAt || msg.createdAt || new Date(0)).getTime();
          if (privateReadPos > 0 && msgSeq <= privateReadPos) continue;
          const readBy = safeJsonParse<Array<{ userId?: string }>>(msg.readBy, []);
          const hasRead = readBy.some((r) => callerIds.includes(String(r?.userId || '')));
          if (!hasRead) {
            unreadByConv[msg.conversationId] = (unreadByConv[msg.conversationId] || 0) + 1;
          }
        }
      }

      const filtered = authorizedConvs.map((c) => {
        const authCount = unreadByConv[c.conversationId] || 0;
        const normalizedCounts = { ...(c.unreadCounts || {}) };
        callerIds.forEach((id) => {
          normalizedCounts[id] = authCount;
        });
        return {
          ...c,
          unreadCount: authCount,
          unreadCounts: normalizedCounts,
        };
      });

      if (fsConvs.length > 0) {
        const byConvId = new Map<string, any>();
        for (const fc of fsConvs) {
          byConvId.set(fc.conversationId, fc);
        }
        for (const sc of filtered) {
          const existing = byConvId.get(sc.conversationId);
          if (!existing) {
            byConvId.set(sc.conversationId, sc);
          } else {
            const scRev = Number(sc.revision || 0);
            const fsRev = Number(existing.revision || 0);
            const scTime = sc.lastMessageAt ? new Date(sc.lastMessageAt).getTime() : 0;
            const fsTime = existing.lastMessageAt ? new Date(existing.lastMessageAt).getTime() : 0;
            if (scRev > fsRev || (scRev === fsRev && scTime > fsTime)) {
              const mergedUnread =
                scRev === fsRev
                  ? Math.max(Number(sc.unreadCount || 0), Number(existing.unreadCount || 0))
                  : Number(sc.unreadCount || 0);
              const normalizedCounts = { ...(sc.unreadCounts || {}) };
              callerIds.forEach((id) => {
                normalizedCounts[id] = mergedUnread;
              });
              byConvId.set(sc.conversationId, {
                ...sc,
                unreadCount: mergedUnread,
                unreadCounts: normalizedCounts,
              });
            }
          }
        }
        const mergedConvs = Array.from(byConvId.values()).sort(
          (a, b) => new Date(b.lastMessageAt || 0).getTime() - new Date(a.lastMessageAt || 0).getTime()
        );
        return res.json(mergedConvs);
      }

      return res.json(filtered);
    } catch (err: any) {
      if (err?.message === 'Invalid read acknowledgement' || err?.message === 'Invalid message read position') {
        return res.status(400).json({ message: err.message });
      }
      return res.status(500).json({ error: err.message });
    }
  }

  public static async sendCommMessage(req: AuthRequest, res: Response) {
    try {
      if (!req.user) return res.status(401).json({ message: 'Unauthorized' });
      const orgId = req.organizationId || (req.headers['x-organization-id'] as string) || 'org_default';
      const callerUid = req.firebaseUid || String((req.user as any).uid || req.user.id);
      const callerIds = buildUserIdSet({
        id: req.user.id,
        uid: (req.user as any).uid,
        firebaseUid: req.firebaseUid,
        email: req.user.email,
      });

      const {
        clientTempId,
        conversationId,
        conversationType = 'dm',
        recipientId,
        participantIds = [],
        content = '',
        messageType = 'text',
        fileUrl,
        fileName,
        fileType,
        fileSize,
        replyTo,
        forwardedFrom,
        title,
      } = req.body || {};

      if (!conversationId) {
        return res.status(400).json({ message: 'conversationId is required.' });
      }
      if (!String(content).trim() && !fileUrl) {
        return res.status(400).json({ message: 'Message content or attachment is required.' });
      }
      if (!isDirectConversationParticipant(String(conversationId), callerIds, orgId)) {
        return res.status(403).json({ message: 'Access denied: You are not a participant in this conversation.' });
      }
      if (
        conversationType === 'dm' &&
        Array.isArray(participantIds) &&
        participantIds.length > 0 &&
        !participantIds.some((p: any) => callerIds.includes(String(p)))
      ) {
        return res.status(403).json({ message: 'Access denied: Invalid DM participant list.' });
      }

      const result = await createAndPersistMessage({
        clientTempId,
        conversationId: String(conversationId),
        organizationId: orgId,
        conversationType,
        senderId: callerUid,
        senderName: req.user.name || 'User',
        senderRole: req.user.role,
        senderIds: callerIds,
        recipientId: recipientId ? String(recipientId) : null,
        participantIds: Array.isArray(participantIds) ? participantIds.map(String) : [],
        content: String(content || ''),
        messageType,
        fileUrl: fileUrl || null,
        fileName: fileName || null,
        fileType: fileType || null,
        fileSize: fileSize ? Number(fileSize) : null,
        replyTo: replyTo || null,
        forwardedFrom: forwardedFrom || null,
        title,
        isUserOnline: isUserConnected,
        resolveUserName: resolveConnectedUserName,
      });

      const serializedMsg = serializeCommMessage(result.message, callerIds);
      const serializedConv = result.conversation ? serializeConversationMeta(result.conversation) : null;

      if (!result.deduped) {
        const notifyIds = Array.from(
          new Set([
            ...(Array.isArray(participantIds) ? participantIds.map(String) : []),
            recipientId ? String(recipientId) : '',
            ...callerIds,
          ].filter(Boolean))
        );
        emitToConversationAndUsers(String(conversationId), notifyIds, 'message:new', serializedMsg);
        if (serializedConv) {
          emitToUser(notifyIds, 'conversation:update', serializedConv);
          if (conversationType !== 'dm') {
            getSocketServer()?.to(`org:${orgId}`).emit('conversation:update', serializedConv);
          }
          // Emit revision-aware unread update to non-sender recipients
          const recipientNotifyIds = notifyIds.filter((id) => !callerIds.includes(String(id)));
          if (recipientNotifyIds.length > 0) {
            const firstRecip = recipientNotifyIds[0];
            const recipUnread = Number(serializedConv.unreadCounts?.[firstRecip] ?? 1);
            emitToUser(recipientNotifyIds, 'conversation:unread:update', {
              conversationId: String(conversationId),
              count: recipUnread,
              revision: Number(serializedConv.revision || 0),
            });
          }
        }
      }

      return res.status(201).json({ message: serializedMsg, conversation: serializedConv });
    } catch (err: any) {
      if (err?.message === 'Invalid read acknowledgement' || err?.message === 'Invalid message read position') {
        return res.status(400).json({ message: err.message });
      }
      return res.status(500).json({ error: err.message });
    }
  }

  public static async markConversationRead(req: AuthRequest, res: Response) {
    try {
      if (!req.user) return res.status(401).json({ message: 'Unauthorized' });
      const { conversationId } = req.params;
      const orgId = req.organizationId || (req.headers['x-organization-id'] as string) || 'org_default';
      const callerIds = buildUserIdSet({
        id: req.user.id,
        uid: (req.user as any).uid,
        firebaseUid: req.firebaseUid,
        email: req.user.email,
      });
      if (!isDirectConversationParticipant(conversationId, callerIds, orgId)) {
        return res.status(403).json({ message: 'Access denied: You are not a participant in this conversation.' });
      }
      const existingMeta = await CommConversationMeta.findByPk(conversationId);
      if (existingMeta && !hasConversationMetaAccess(existingMeta, callerIds, orgId)) {
        return res.status(403).json({ message: 'Access denied' });
      }
      const lastReadMessageId = typeof req.body?.lastReadMessageId === 'string' ? req.body.lastReadMessageId : undefined;
      const privacy = await getUserPrivacyPreferences(req.user.id, req.user.email);
      const { updated, conversation, unreadCount, revision, lastReadSequence } = await markConversationMessagesRead(
        conversationId,
        callerIds,
        req.user.name || 'User',
        privacy.readReceipts,
        lastReadMessageId
      );

      for (const upd of updated) {
        emitToUser(upd.senderId, 'message:status', upd);
        emitToConversation(conversationId, 'message:status', upd);
      }
      if (conversation) {
        const notifyIds = Array.from(
          new Set([...(conversation.participantIds || []), ...callerIds].filter(Boolean))
        );
        emitToUser(notifyIds, 'conversation:update', conversation);
        emitToConversation(conversationId, 'conversation:update', conversation);
      }
      emitToUser(callerIds, 'conversation:unread:update', {
        conversationId,
        count: unreadCount,
        revision,
      });

      return res.json({
        ok: true,
        conversationId,
        unreadCount,
        revision,
        lastReadSequence,
        updatedCount: updated.length,
        conversation,
      });
    } catch (err: any) {
      if (err?.message === 'Invalid read acknowledgement' || err?.message === 'Invalid message read position') {
        return res.status(400).json({ message: err.message });
      }
      return res.status(500).json({ error: err.message });
    }
  }

  public static async markMessagesDelivered(req: AuthRequest, res: Response) {
    try {
      if (!req.user) return res.status(401).json({ message: 'Unauthorized' });
      const orgId = req.organizationId || (req.headers['x-organization-id'] as string) || 'org_default';
      const callerIds = buildUserIdSet({
        id: req.user.id,
        uid: (req.user as any).uid,
        firebaseUid: req.firebaseUid,
        email: req.user.email,
      });

      const rawIds: string[] = Array.isArray(req.body?.messageIds)
        ? req.body.messageIds.map(String)
        : req.body?.messageId
          ? [String(req.body.messageId)]
          : [];

      const results: any[] = [];
      for (const messageId of rawIds.filter(Boolean)) {
        const ackRes = await markMessageDelivered(messageId, callerIds, req.user.name || 'User');
        if (!ackRes) continue;
        results.push(ackRes);

        if (ackRes.conversation) {
          getSocketServer()?.to(`org:${orgId}`).emit('conversation:update', ackRes.conversation);
          if (ackRes.conversation.participantIds?.length) {
            emitToUser(ackRes.conversation.participantIds, 'conversation:update', ackRes.conversation);
          }
          emitToConversation(ackRes.conversationId, 'conversation:update', ackRes.conversation);
        }

        const statusPayload = {
          messageId: ackRes.messageId,
          conversationId: ackRes.conversationId,
          senderId: ackRes.senderId,
          status: ackRes.status,
          deliveredAt: ackRes.deliveredAt,
          deliveredTo: ackRes.deliveredTo,
        };
        emitToUser(ackRes.senderId, 'message:status', statusPayload);
        emitToConversation(ackRes.conversationId, 'message:status', statusPayload);
      }

      return res.json({ ok: true, updatedCount: results.length });
    } catch (err: any) {
      if (err?.message === 'Invalid read acknowledgement' || err?.message === 'Invalid message read position') {
        return res.status(400).json({ message: err.message });
      }
      return res.status(500).json({ error: err.message });
    }
  }

  public static async getMessageInfo(req: AuthRequest, res: Response) {
    try {
      if (!req.user) return res.status(401).json({ message: 'Unauthorized' });
      const orgId = req.organizationId || (req.headers['x-organization-id'] as string) || 'org_default';
      const callerIds = buildUserIdSet({
        id: req.user.id,
        uid: (req.user as any).uid,
        firebaseUid: req.firebaseUid,
        email: req.user.email,
      });

      const msg = await CommMessage.findByPk(req.params.id);
      if (!msg) {
        if (firebaseFirestore) {
          const fsSnap = await firebaseFirestore.collection('messages').doc(String(req.params.id)).get();
          if (fsSnap.exists) {
            const d = fsSnap.data() || {};
            if (d.organizationId && orgId && d.organizationId !== orgId) {
              return res.status(403).json({ message: 'Access denied' });
            }
            const fsParticipants: string[] = Array.isArray(d.participantIds) ? d.participantIds.map(String) : [];
            if (
              d.conversationType === 'dm' &&
              !callerIds.includes(String(d.senderId || '')) &&
              !(d.recipientId && callerIds.includes(String(d.recipientId))) &&
              !fsParticipants.some((p) => callerIds.includes(p))
            ) {
              return res.status(403).json({ message: 'Access denied' });
            }
            return res.json({
              messageId: fsSnap.id,
              conversationId: d.conversationId,
              conversationType: d.conversationType || 'dm',
              status: d.status || 'sent',
              sentAt: d.sentAt || d.createdAt || null,
              deliveredAt: d.deliveredAt || null,
              readAt: d.readAt || null,
              deliveredTo: Array.isArray(d.deliveredTo) ? d.deliveredTo : [],
              readBy: Array.isArray(d.readBy) ? d.readBy : [],
              participantIds: fsParticipants.filter((p) => p !== String(d.senderId || '')),
            });
          }
        }
        return res.status(404).json({ message: 'Message not found' });
      }

      const participants = safeJsonParse<string[]>(msg.participantIds, []);
      if (!hasMessageAccess(msg, callerIds, orgId)) {
        return res.status(403).json({ message: 'Access denied' });
      }

      return res.json({
        messageId: msg.id,
        conversationId: msg.conversationId,
        conversationType: msg.conversationType,
        status: msg.status,
        sentAt: msg.sentAt?.toISOString() || msg.createdAt?.toISOString(),
        deliveredAt: msg.deliveredAt?.toISOString() || null,
        readAt: msg.readAt?.toISOString() || null,
        deliveredTo: safeJsonParse(msg.deliveredTo, []),
        readBy: safeJsonParse(msg.readBy, []),
        participantIds: participants.filter((p) => p !== msg.senderId),
      });
    } catch (err: any) {
      if (err?.message === 'Invalid read acknowledgement' || err?.message === 'Invalid message read position') {
        return res.status(400).json({ message: err.message });
      }
      return res.status(500).json({ error: err.message });
    }
  }

  public static async editCommMessage(req: AuthRequest, res: Response) {
    try {
      if (!req.user) return res.status(401).json({ message: 'Unauthorized' });
      const msg = await loadOrHydrateCommMessage(req.params.id);
      if (!msg) return res.status(404).json({ message: 'Message not found' });

      const orgId = req.organizationId || (req.headers['x-organization-id'] as string) || 'org_default';
      const callerIds = buildUserIdSet({
        id: req.user.id,
        uid: (req.user as any).uid,
        firebaseUid: req.firebaseUid,
        email: req.user.email,
      });
      if (!hasMessageAccess(msg, callerIds, orgId) || !callerIds.includes(msg.senderId)) {
        return res.status(403).json({ message: 'Only the sender can edit this message.' });
      }
      if (msg.isDeleted) {
        return res.status(400).json({ message: 'Deleted messages cannot be edited.' });
      }
      const editWindowMs = Number(process.env.MESSAGE_EDIT_WINDOW_MS || 15 * 60 * 1000);
      if (editWindowMs > 0 && Date.now() - new Date(msg.sentAt).getTime() > editWindowMs) {
        return res.status(403).json({ message: 'Edit window has expired for this message.' });
      }

      const cleanContent = sanitizeMessageText(req.body?.content || '');
      if (!cleanContent) return res.status(400).json({ message: 'Content cannot be empty.' });

      const editedAt = new Date();
      await msg.update({ content: cleanContent, isEdited: true, editedAt });
      await mirrorMessagePatchToFirestore(msg.id, {
        content: cleanContent,
        text: cleanContent,
        isEdited: true,
        editedAt: editedAt.toISOString(),
      });
      const serialized = serializeCommMessage(msg, callerIds);
      emitToConversationAndUsers(
        msg.conversationId,
        safeJsonParse<string[]>(msg.participantIds, []),
        'message:updated',
        serialized
      );
      return res.json(serialized);
    } catch (err: any) {
      if (err?.message === 'Invalid read acknowledgement' || err?.message === 'Invalid message read position') {
        return res.status(400).json({ message: err.message });
      }
      return res.status(500).json({ error: err.message });
    }
  }

  public static async deleteCommMessage(req: AuthRequest, res: Response) {
    try {
      if (!req.user) return res.status(401).json({ message: 'Unauthorized' });
      const msg = await loadOrHydrateCommMessage(req.params.id);
      if (!msg) return res.status(404).json({ message: 'Message not found' });

      const orgId = req.organizationId || (req.headers['x-organization-id'] as string) || 'org_default';
      const callerUid = req.firebaseUid || String((req.user as any).uid || req.user.id);
      const callerIds = buildUserIdSet({
        id: req.user.id,
        uid: (req.user as any).uid,
        firebaseUid: req.firebaseUid,
        email: req.user.email,
      });
      if (!hasMessageAccess(msg, callerIds, orgId)) {
        return res.status(403).json({ message: 'Access denied' });
      }

      const mode = req.query.mode === 'everyone' ? 'everyone' : 'me';
      if (mode === 'everyone') {
        const isOrgAdmin = String(req.user.role) === 'ROLE_ADMIN';
        if (!callerIds.includes(msg.senderId) && !isOrgAdmin) {
          return res.status(403).json({ message: 'Only the sender or an administrator can delete for everyone.' });
        }
        const deleteWindowMs = Number(process.env.MESSAGE_DELETE_WINDOW_MS || 24 * 60 * 60 * 1000);
        if (!isOrgAdmin && deleteWindowMs > 0 && Date.now() - new Date(msg.sentAt).getTime() > deleteWindowMs) {
          return res.status(403).json({ message: 'Delete-for-everyone retention window has expired.' });
        }
        await msg.update({
          isDeleted: true,
          content: 'This message was deleted',
          fileUrl: null,
          fileName: null,
        });
        await mirrorMessagePatchToFirestore(msg.id, {
          isDeleted: true,
          content: 'This message was deleted',
          text: 'This message was deleted',
          fileUrl: null,
          fileName: null,
        });
        const serialized = serializeCommMessage(msg, callerIds);
        emitToConversationAndUsers(
          msg.conversationId,
          safeJsonParse<string[]>(msg.participantIds, []),
          'message:updated',
          serialized
        );
        return res.json(serialized);
      }

      const deletedFor = safeJsonParse<string[]>(msg.deletedFor, []);
      if (!deletedFor.some((id) => callerIds.includes(String(id)))) {
        deletedFor.push(callerUid);
        await msg.update({ deletedFor: JSON.stringify(deletedFor) });
        await mirrorMessagePatchToFirestore(msg.id, { deletedFor });
      }
      emitToUser(callerIds, 'message:deleted_for_me', {
        messageId: msg.id,
        conversationId: msg.conversationId,
      });
      return res.json({ ok: true, id: msg.id, mode: 'me' });
    } catch (err: any) {
      if (err?.message === 'Invalid read acknowledgement' || err?.message === 'Invalid message read position') {
        return res.status(400).json({ message: err.message });
      }
      return res.status(500).json({ error: err.message });
    }
  }

  public static async toggleReaction(req: AuthRequest, res: Response) {
    try {
      if (!req.user) return res.status(401).json({ message: 'Unauthorized' });
      const msg = await loadOrHydrateCommMessage(req.params.id);
      if (!msg) return res.status(404).json({ message: 'Message not found' });

      const emoji = String(req.body?.emoji || '').trim();
      if (!emoji || emoji.length > 16) return res.status(400).json({ message: 'Emoji is required.' });

      const orgId = req.organizationId || (req.headers['x-organization-id'] as string) || 'org_default';
      const callerUid = req.firebaseUid || String((req.user as any).uid || req.user.id);
      const callerIds = buildUserIdSet({
        id: req.user.id,
        uid: (req.user as any).uid,
        firebaseUid: req.firebaseUid,
        email: req.user.email,
      });
      if (!hasMessageAccess(msg, callerIds, orgId) || msg.isDeleted) {
        return res.status(403).json({ message: 'Access denied' });
      }

      const reactions = safeJsonParse<Record<string, string[]>>(msg.reactions, {});
      const list = Array.isArray(reactions[emoji]) ? reactions[emoji] : [];
      const has = list.some((u) => callerIds.includes(String(u)));
      const next = has ? list.filter((u) => !callerIds.includes(String(u))) : [...list, callerUid];
      if (next.length === 0) delete reactions[emoji];
      else reactions[emoji] = next;

      await msg.update({ reactions: JSON.stringify(reactions) });
      await mirrorMessagePatchToFirestore(msg.id, { reactions });
      const serialized = serializeCommMessage(msg, callerIds);
      emitToConversationAndUsers(
        msg.conversationId,
        safeJsonParse<string[]>(msg.participantIds, []),
        'message:updated',
        serialized
      );
      return res.json(serialized);
    } catch (err: any) {
      if (err?.message === 'Invalid read acknowledgement' || err?.message === 'Invalid message read position') {
        return res.status(400).json({ message: err.message });
      }
      return res.status(500).json({ error: err.message });
    }
  }

  public static async togglePinMessage(req: AuthRequest, res: Response) {
    try {
      if (!req.user) return res.status(401).json({ message: 'Unauthorized' });
      const msg = await loadOrHydrateCommMessage(req.params.id);
      if (!msg) return res.status(404).json({ message: 'Message not found' });

      const orgId = req.organizationId || (req.headers['x-organization-id'] as string) || 'org_default';
      const callerUid = req.firebaseUid || String((req.user as any).uid || req.user.id);
      const callerIds = buildUserIdSet({
        id: req.user.id,
        uid: (req.user as any).uid,
        firebaseUid: req.firebaseUid,
        email: req.user.email,
      });
      if (!hasMessageAccess(msg, callerIds, orgId)) {
        return res.status(403).json({ message: 'Access denied' });
      }
      const nextPinned = !msg.isPinned;
      await msg.update({ isPinned: nextPinned, pinnedBy: nextPinned ? callerUid : null });
      await mirrorMessagePatchToFirestore(msg.id, {
        isPinned: nextPinned,
        pinnedBy: nextPinned ? callerUid : null,
      });
      const serialized = serializeCommMessage(msg, callerIds);
      emitToConversation(msg.conversationId, 'message:updated', serialized);
      return res.json(serialized);
    } catch (err: any) {
      if (err?.message === 'Invalid read acknowledgement' || err?.message === 'Invalid message read position') {
        return res.status(400).json({ message: err.message });
      }
      return res.status(500).json({ error: err.message });
    }
  }

  public static async toggleStarMessage(req: AuthRequest, res: Response) {
    try {
      if (!req.user) return res.status(401).json({ message: 'Unauthorized' });
      const msg = await loadOrHydrateCommMessage(req.params.id);
      if (!msg) return res.status(404).json({ message: 'Message not found' });

      const orgId = req.organizationId || (req.headers['x-organization-id'] as string) || 'org_default';
      const callerUid = req.firebaseUid || String((req.user as any).uid || req.user.id);
      const callerIds = buildUserIdSet({
        id: req.user.id,
        uid: (req.user as any).uid,
        firebaseUid: req.firebaseUid,
        email: req.user.email,
      });
      if (!hasMessageAccess(msg, callerIds, orgId)) {
        return res.status(403).json({ message: 'Access denied' });
      }

      const starred = safeJsonParse<string[]>(msg.starredBy, []);
      const has = starred.some((id) => callerIds.includes(id));
      const next = has ? starred.filter((id) => !callerIds.includes(id)) : [...starred, callerUid];
      await msg.update({ starredBy: JSON.stringify(next) });
      await mirrorMessagePatchToFirestore(msg.id, { starredBy: next });
      return res.json(serializeCommMessage(msg, callerIds));
    } catch (err: any) {
      if (err?.message === 'Invalid read acknowledgement' || err?.message === 'Invalid message read position') {
        return res.status(400).json({ message: err.message });
      }
      return res.status(500).json({ error: err.message });
    }
  }

  public static async toggleMuteConversation(req: AuthRequest, res: Response) {
    try {
      if (!req.user) return res.status(401).json({ message: 'Unauthorized' });
      const { conversationId } = req.params;
      const orgId = req.organizationId || (req.headers['x-organization-id'] as string) || 'org_default';
      const callerUid = req.firebaseUid || String((req.user as any).uid || req.user.id);
      const callerIds = buildUserIdSet({
        id: req.user.id,
        uid: (req.user as any).uid,
        firebaseUid: req.firebaseUid,
        email: req.user.email,
      });

      if (!isDirectConversationParticipant(conversationId, callerIds, orgId)) {
        return res.status(403).json({ message: 'Access denied: You are not a participant in this conversation.' });
      }

      const duration = typeof req.body?.duration === 'string' ? req.body.duration : 'always';
      let meta = await loadOrHydrateConversationMeta(conversationId);
      if (!meta) {
        meta = await CommConversationMeta.create({
          conversationId,
          organizationId: orgId,
          type: conversationId.startsWith('ch_') ? 'channel' : 'dm',
          mutedBy: JSON.stringify([callerUid]),
          archivedBy: JSON.stringify([]),
        });
        await mirrorConversationPatchToFirestore(conversationId, { mutedBy: [callerUid] });
        return res.json({ ...serializeConversationMeta(meta), muteDuration: duration });
      }
      if (!hasConversationMetaAccess(meta, callerIds, orgId)) {
        return res.status(403).json({ message: 'Access denied' });
      }

      const mutedBy = safeJsonParse<string[]>(meta.mutedBy, []);
      const isCurrentlyMuted = mutedBy.some((u) => callerIds.includes(String(u)));
      const next = isCurrentlyMuted
        ? mutedBy.filter((u) => !callerIds.includes(String(u)))
        : [...mutedBy, callerUid];
      await meta.update({ mutedBy: JSON.stringify(next) });
      await mirrorConversationPatchToFirestore(conversationId, { mutedBy: next });
      return res.json({ ...serializeConversationMeta(meta), muteDuration: isCurrentlyMuted ? null : duration });
    } catch (err: any) {
      if (err?.message === 'Invalid read acknowledgement' || err?.message === 'Invalid message read position') {
        return res.status(400).json({ message: err.message });
      }
      return res.status(500).json({ error: err.message });
    }
  }

  public static async toggleArchiveConversation(req: AuthRequest, res: Response) {
    try {
      if (!req.user) return res.status(401).json({ message: 'Unauthorized' });
      const { conversationId } = req.params;
      const orgId = req.organizationId || (req.headers['x-organization-id'] as string) || 'org_default';
      const callerUid = req.firebaseUid || String((req.user as any).uid || req.user.id);
      const callerIds = buildUserIdSet({
        id: req.user.id,
        uid: (req.user as any).uid,
        firebaseUid: req.firebaseUid,
        email: req.user.email,
      });

      if (!isDirectConversationParticipant(conversationId, callerIds, orgId)) {
        return res.status(403).json({ message: 'Access denied: You are not a participant in this conversation.' });
      }

      let meta = await loadOrHydrateConversationMeta(conversationId);
      if (!meta) {
        meta = await CommConversationMeta.create({
          conversationId,
          organizationId: orgId,
          type: conversationId.startsWith('ch_') ? 'channel' : 'dm',
          mutedBy: JSON.stringify([]),
          archivedBy: JSON.stringify([callerUid]),
        });
        await mirrorConversationPatchToFirestore(conversationId, { archivedBy: [callerUid] });
        return res.json(serializeConversationMeta(meta));
      }
      if (!hasConversationMetaAccess(meta, callerIds, orgId)) {
        return res.status(403).json({ message: 'Access denied' });
      }

      const archivedBy = safeJsonParse<string[]>(meta.archivedBy, []);
      const isArchived = archivedBy.some((u) => callerIds.includes(String(u)));
      const next = isArchived
        ? archivedBy.filter((u) => !callerIds.includes(String(u)))
        : [...archivedBy, callerUid];
      await meta.update({ archivedBy: JSON.stringify(next) });
      await mirrorConversationPatchToFirestore(conversationId, { archivedBy: next });
      return res.json(serializeConversationMeta(meta));
    } catch (err: any) {
      if (err?.message === 'Invalid read acknowledgement' || err?.message === 'Invalid message read position') {
        return res.status(400).json({ message: err.message });
      }
      return res.status(500).json({ error: err.message });
    }
  }

  public static async togglePinConversation(req: AuthRequest, res: Response) {
    try {
      if (!req.user) return res.status(401).json({ message: 'Unauthorized' });
      const { conversationId } = req.params;
      const orgId = req.organizationId || 'org_default';
      const callerUid = req.firebaseUid || String((req.user as any).uid || req.user.id);
      const callerIds = buildUserIdSet({
        id: req.user.id,
        uid: (req.user as any).uid,
        firebaseUid: req.firebaseUid,
        email: req.user.email,
      });

      if (!isDirectConversationParticipant(conversationId, callerIds, orgId)) {
        return res.status(403).json({ message: 'Access denied: You are not a participant in this conversation.' });
      }

      let meta = await loadOrHydrateConversationMeta(conversationId);
      if (!meta) {
        meta = await CommConversationMeta.create({
          conversationId,
          organizationId: orgId,
          type: conversationId.startsWith('ch_') ? 'channel' : 'dm',
          mutedBy: JSON.stringify([]),
          archivedBy: JSON.stringify([]),
          pinnedBy: JSON.stringify([callerUid]),
        });
        await mirrorConversationPatchToFirestore(conversationId, { pinnedBy: [callerUid] });
        return res.json(serializeConversationMeta(meta));
      }
      if (!hasConversationMetaAccess(meta, callerIds, orgId)) {
        return res.status(403).json({ message: 'Access denied' });
      }

      const pinnedBy = safeJsonParse<string[]>(meta.pinnedBy, []);
      const isPinned = pinnedBy.some((u) => callerIds.includes(String(u)));
      const next = isPinned
        ? pinnedBy.filter((u) => !callerIds.includes(String(u)))
        : [...pinnedBy, callerUid];
      await meta.update({ pinnedBy: JSON.stringify(next) });
      await mirrorConversationPatchToFirestore(conversationId, { pinnedBy: next });
      return res.json(serializeConversationMeta(meta));
    } catch (err: any) {
      if (err?.message === 'Invalid read acknowledgement' || err?.message === 'Invalid message read position') {
        return res.status(400).json({ message: err.message });
      }
      return res.status(500).json({ error: err.message });
    }
  }

  public static async markConversationUnread(req: AuthRequest, res: Response) {
    try {
      if (!req.user) return res.status(401).json({ message: 'Unauthorized' });
      const { conversationId } = req.params;
      const orgId = req.organizationId || 'org_default';
      const callerUid = req.firebaseUid || String((req.user as any).uid || req.user.id);
      const callerIds = buildUserIdSet({
        id: req.user.id,
        uid: (req.user as any).uid,
        firebaseUid: req.firebaseUid,
        email: req.user.email,
      });

      if (!isDirectConversationParticipant(conversationId, callerIds, orgId)) {
        return res.status(403).json({ message: 'Access denied: You are not a participant in this conversation.' });
      }

      const meta = await loadOrHydrateConversationMeta(conversationId);
      if (!meta) return res.status(404).json({ message: 'Conversation not found' });
      if (!hasConversationMetaAccess(meta, callerIds, orgId)) {
        return res.status(403).json({ message: 'Access denied' });
      }

      const unreadMap = safeJsonParse<Record<string, number>>(meta.unreadCounts, {});
      const nextCount = Math.max(1, Number(unreadMap[callerUid] || 0));
      callerIds.forEach((id) => {
        unreadMap[id] = nextCount;
      });
      const nextRev = Number(meta.unreadRevision || 0) + 1;
      await meta.update({ unreadCounts: JSON.stringify(unreadMap), unreadRevision: nextRev });
      await mirrorConversationPatchToFirestore(conversationId, {
        unreadCounts: unreadMap,
        unreadRevision: nextRev,
        revision: nextRev,
      });
      emitToUser(callerIds, 'conversation:unread:update', {
        conversationId,
        count: nextCount,
        revision: nextRev,
      });
      return res.json({ ok: true, conversationId, unreadCount: nextCount, revision: nextRev });
    } catch (err: any) {
      if (err?.message === 'Invalid read acknowledgement' || err?.message === 'Invalid message read position') {
        return res.status(400).json({ message: err.message });
      }
      return res.status(500).json({ error: err.message });
    }
  }

  public static async clearChat(req: AuthRequest, res: Response) {
    try {
      if (!req.user) return res.status(401).json({ message: 'Unauthorized' });
      const { conversationId } = req.params;
      const orgId = req.organizationId || (req.headers['x-organization-id'] as string) || 'org_default';
      const callerUid = req.firebaseUid || String((req.user as any).uid || req.user.id);
      const callerIds = buildUserIdSet({
        id: req.user.id,
        uid: (req.user as any).uid,
        firebaseUid: req.firebaseUid,
        email: req.user.email,
      });

      if (!isDirectConversationParticipant(conversationId, callerIds, orgId)) {
        return res.status(403).json({ message: 'Access denied: You are not a participant in this conversation.' });
      }

      const meta = await loadOrHydrateConversationMeta(conversationId);
      if (meta && !hasConversationMetaAccess(meta, callerIds, orgId)) {
        return res.status(403).json({ message: 'Access denied' });
      }

      const rows = await CommMessage.findAll({
        where: { conversationId, organizationId: orgId },
      });

      for (const msg of rows) {
        const deletedFor = safeJsonParse<string[]>(msg.deletedFor, []);
        if (!deletedFor.some((id) => callerIds.includes(String(id)))) {
          deletedFor.push(callerUid);
          await msg.update({ deletedFor: JSON.stringify(deletedFor) });
        }
      }

      let clearedCount = rows.length;
      if (firebaseFirestore) {
        try {
          const fsMsgs = await firebaseFirestore
            .collection('messages')
            .where('conversationId', '==', conversationId)
            .where('organizationId', '==', orgId)
            .get();
          const batch = firebaseFirestore.batch();
          let fsOps = 0;
          for (const dSnap of fsMsgs.docs) {
            const dData = dSnap.data() || {};
            const delFor: string[] = Array.isArray(dData.deletedFor) ? [...dData.deletedFor] : [];
            if (!delFor.some((id) => callerIds.includes(String(id)))) {
              delFor.push(callerUid);
              batch.set(
                dSnap.ref,
                { deletedFor: delFor, updatedAt: FieldValue.serverTimestamp() },
                { merge: true }
              );
              fsOps++;
            }
          }
          if (fsOps > 0) {
            await batch.commit();
            clearedCount = Math.max(clearedCount, fsOps);
          }
        } catch (fsClearErr) {
          console.warn('Firestore clearChat mirror warning:', fsClearErr);
        }
      }

      if (meta) {
        const unreads = safeJsonParse<Record<string, number>>(meta.unreadCounts, {});
        callerIds.forEach((id) => {
          unreads[id] = 0;
        });
        const nextRev = Number(meta.unreadRevision || 0) + 1;
        await meta.update({ unreadCounts: JSON.stringify(unreads), unreadRevision: nextRev });
        await mirrorConversationPatchToFirestore(conversationId, {
          unreadCounts: unreads,
          unreadRevision: nextRev,
          revision: nextRev,
        });
        emitToUser(callerIds, 'conversation:update', serializeConversationMeta(meta));
      }

      emitToUser(callerIds, 'conversation:cleared', { conversationId });
      return res.json({ success: true, conversationId, clearedCount });
    } catch (err: any) {
      if (err?.message === 'Invalid read acknowledgement' || err?.message === 'Invalid message read position') {
        return res.status(400).json({ message: err.message });
      }
      return res.status(500).json({ error: err.message });
    }
  }
}
