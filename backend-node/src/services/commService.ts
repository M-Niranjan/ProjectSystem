import { Op } from 'sequelize';
import { sequelize } from '../config/database';
import { signUploadPath } from '../utils/signedUrls';
import { firebaseFirestore, FieldValue } from '../config/firebaseAdmin';
import {
  CommMessage,
  CommConversationMeta,
  UserPresence,
  User,
  CommReceiptEntry,
} from '../models';

function normalizeStoredUploadUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  const trimmed = String(rawUrl).trim();
  const match = trimmed.match(/^(?:https?:\/\/[^/]+)?(\/uploads\/([^?#]+))/i);
  if (match && match[2]) {
    return `/uploads/${match[2]}`;
  }
  return trimmed;
}

function resolveFreshUploadUrl(rawUrl: string | null | undefined, orgId: string): string | undefined {
  if (!rawUrl) return undefined;
  const trimmed = String(rawUrl).trim();
  const match = trimmed.match(/^(?:https?:\/\/[^/]+)?(\/uploads\/([^?#]+))/i);
  if (match && match[2]) {
    return signUploadPath(decodeURIComponent(match[2]), orgId || 'org_default');
  }
  return trimmed;
}

function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value as Record<string, any>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

export function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function sanitizeMessageText(input: unknown): string {
  const str = typeof input === 'string' ? input : '';
  return str
    .replace(/<\s*(script|iframe|object|embed|svg)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*(script|iframe|object|embed)\b[^>]*>/gi, '')
    .replace(/(?:javascript|vbscript)\s*:/gi, '')
    .replace(/data\s*:\s*(?:text\/html|image\/svg\+xml)/gi, '')
    .replace(/on\w+\s*=/gi, '')
    .trim();
}

export function sanitizeAttachmentUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  const trimmed = String(rawUrl).trim();
  if (!trimmed) return null;
  if (/^(?:javascript|vbscript)\s*:/i.test(trimmed)) {
    throw new Error('Unsupported attachment URL protocol');
  }
  if (/^data\s*:\s*(?:text\/html|image\/svg\+xml|application\/javascript)/i.test(trimmed)) {
    throw new Error('Unsupported attachment MIME type');
  }
  return trimmed;
}

export function buildUserIdSet(user: {
  id?: number | string;
  uid?: string;
  firebaseUid?: string;
  email?: string;
}): string[] {
  return Array.from(
    new Set(
      [
        user.uid ? String(user.uid) : '',
        user.firebaseUid ? String(user.firebaseUid) : '',
        user.id !== undefined && user.id !== null ? String(user.id) : '',
        user.email ? String(user.email).toLowerCase() : '',
      ].filter(Boolean)
    )
  );
}

export interface PrivacyPreferences {
  onlineStatus: boolean;
  lastSeenPrivacy: 'everyone' | 'team' | 'contacts' | 'nobody' | string;
  readReceipts: boolean;
}

export async function getUserPrivacyPreferences(
  sqlUserId?: number | null,
  email?: string
): Promise<PrivacyPreferences> {
  const defaults: PrivacyPreferences = {
    onlineStatus: true,
    lastSeenPrivacy: 'everyone',
    readReceipts: true,
  };
  try {
    let dbUser: User | null = null;
    if (sqlUserId && Number.isFinite(Number(sqlUserId)) && Number(sqlUserId) !== 900000) {
      dbUser = await User.findByPk(Number(sqlUserId));
    }
    if (!dbUser && email) {
      dbUser = await User.findOne({ where: { email: email.toLowerCase() } });
    }
    if (!dbUser?.preferences) return defaults;
    const prefs = safeJsonParse<Record<string, any>>(dbUser.preferences, {});
    return {
      onlineStatus: prefs.onlineStatus !== 'offline' && prefs.onlineStatusVisible !== false,
      lastSeenPrivacy: String(prefs.lastSeenPrivacy || 'everyone'),
      readReceipts: prefs.readReceipts !== false,
    };
  } catch {
    return defaults;
  }
}

export function serializeCommMessage(msg: CommMessage, callerIds: string[] = []) {
  const deliveredTo = safeJsonParse<CommReceiptEntry[]>(msg.deliveredTo, []);
  const readBy = safeJsonParse<CommReceiptEntry[]>(msg.readBy, []);
  const reactions = safeJsonParse<Record<string, string[]>>(msg.reactions, {});
  const replyTo = safeJsonParse<{ id: string | number; senderName: string; content: string } | null>(
    msg.replyTo,
    null
  );
  const forwardedFrom = safeJsonParse<{ messageId: string; senderName: string } | null>(
    msg.forwardedFrom,
    null
  );
  const participantIds = safeJsonParse<string[]>(msg.participantIds, []);
  const deletedFor = safeJsonParse<string[]>(msg.deletedFor, []);
  const starredBy = safeJsonParse<string[]>(msg.starredBy, []);

  const isRead = msg.status === 'read' || readBy.some((r) => !callerIds.includes(r.userId) && r.userId !== msg.senderId);
  const isStarred = callerIds.some((id) => starredBy.includes(id));

  return {
    id: msg.id,
    messageId: msg.id,
    clientTempId: msg.clientTempId || undefined,
    conversationId: msg.conversationId,
    organizationId: msg.organizationId,
    conversationType: msg.conversationType,
    senderId: msg.senderId,
    receiverId: msg.recipientId || undefined,
    recipientId: msg.recipientId || undefined,
    participantIds,
    content: msg.isDeleted ? 'This message was deleted' : msg.content,
    text: msg.isDeleted ? 'This message was deleted' : msg.content,
    status: msg.status || 'sent',
    sentAt: msg.sentAt ? msg.sentAt.toISOString() : msg.createdAt?.toISOString(),
    deliveredAt: msg.deliveredAt ? msg.deliveredAt.toISOString() : null,
    readAt: msg.readAt ? msg.readAt.toISOString() : null,
    deliveredTo,
    readBy,
    type: msg.messageType || 'text',
    messageType: msg.messageType || 'text',
    sender: {
      id: msg.senderId,
      name: msg.senderName,
      profilePhoto: msg.senderPhoto || undefined,
      role: msg.senderRole || undefined,
    },
    createdAt: msg.sentAt ? msg.sentAt.toISOString() : msg.createdAt?.toISOString(),
    fileUrl: msg.isDeleted ? undefined : resolveFreshUploadUrl(msg.fileUrl, msg.organizationId || 'org_default'),
    fileName: msg.isDeleted ? undefined : msg.fileName || undefined,
    fileType: msg.isDeleted ? undefined : msg.fileType || undefined,
    fileSize: msg.isDeleted ? undefined : msg.fileSize || undefined,
    replyTo,
    forwardedFrom,
    reactions,
    isRead: msg.status === 'read' || isRead,
    isEdited: Boolean(msg.isEdited),
    editedAt: msg.editedAt ? msg.editedAt.toISOString() : null,
    isDeleted: Boolean(msg.isDeleted),
    deletedFor,
    isPinned: Boolean(msg.isPinned),
    pinnedBy: msg.pinnedBy || null,
    starredBy,
    isStarred,
  };
}

export function serializeConversationMeta(meta: CommConversationMeta) {
  return {
    id: meta.conversationId,
    conversationId: meta.conversationId,
    organizationId: meta.organizationId,
    type: meta.type,
    title: meta.title || 'Conversation',
    participantIds: safeJsonParse<string[]>(meta.participantIds, []),
    lastMessageId: meta.lastMessageId || null,
    lastMessageText: meta.lastMessageText || '',
    lastMessageAt: meta.lastMessageAt ? meta.lastMessageAt.toISOString() : null,
    lastSenderId: meta.lastSenderId || null,
    lastSenderName: meta.lastSenderName || null,
    lastMessageStatus: meta.lastMessageStatus || 'sent',
    unreadCounts: safeJsonParse<Record<string, number>>(meta.unreadCounts, {}),
    revision: Number(meta.unreadRevision || 0),
    directKey: meta.directKey || null,
    mutedBy: safeJsonParse<string[]>(meta.mutedBy, []),
    archivedBy: safeJsonParse<string[]>(meta.archivedBy, []),
    pinnedBy: safeJsonParse<string[]>(meta.pinnedBy, []),
  };
}

export function getDirectConversationKey(
  organizationId: string,
  firstUid: string,
  secondUid: string
): string {
  if (!organizationId || !firstUid || !secondUid || firstUid === secondUid) {
    throw new Error('Invalid conversation participants');
  }
  const participants = [String(firstUid), String(secondUid)].sort();
  return JSON.stringify([organizationId, ...participants]);
}

export function hasVerifiedMembership(callerIds: string[], participantIds: string[]): boolean {
  if (!Array.isArray(callerIds) || !Array.isArray(participantIds) || participantIds.length === 0) {
    return false;
  }
  const allowed = new Set(participantIds.map(String));
  return callerIds.some((id) => allowed.has(String(id)));
}

export function advanceReadPosition(previous: number, incoming: number): number {
  if (
    !Number.isSafeInteger(previous) ||
    previous < 0 ||
    !Number.isSafeInteger(incoming) ||
    incoming < 0
  ) {
    throw new Error('Invalid read position');
  }
  return Math.max(previous, incoming);
}

export function resolveReadPosition(previousPosition: number, requestedPosition: number): number {
  return advanceReadPosition(previousPosition, requestedPosition);
}

export interface CreateMessageInput {
  clientTempId?: string;
  conversationId: string;
  organizationId: string;
  conversationType: 'dm' | 'channel' | 'team' | string;
  senderId: string;
  senderName: string;
  senderPhoto?: string | null;
  senderRole?: string | null;
  senderIds: string[];
  recipientId?: string | null;
  participantIds?: string[];
  content: string;
  messageType?: string;
  fileUrl?: string | null;
  fileName?: string | null;
  fileType?: string | null;
  fileSize?: number | null;
  replyTo?: { id: string | number; senderName: string; content: string } | null;
  forwardedFrom?: { messageId: string; senderName: string } | null;
  title?: string;
  isUserOnline: (userId: string) => boolean;
  resolveUserName?: (userId: string) => string;
}

export async function createAndPersistMessage(input: CreateMessageInput) {
  const cleanContent = sanitizeMessageText(input.content);
  const now = new Date();

  // Prevent duplicate sends on retries using clientTempId scoped by senderId (SQLite + Firestore)
  if (input.clientTempId) {
    const existing = await CommMessage.findOne({
      where: {
        organizationId: input.organizationId || 'org_default',
        conversationId: input.conversationId,
        senderId: input.senderId,
        clientTempId: input.clientTempId,
      },
    });
    if (existing) {
      const meta = await CommConversationMeta.findByPk(existing.conversationId);
      return {
        message: existing,
        conversation: meta,
        deduped: true,
      };
    }

    if (firebaseFirestore) {
      try {
        const fsExistingSnap = await firebaseFirestore
          .collection('messages')
          .where('conversationId', '==', input.conversationId)
          .where('clientTempId', '==', input.clientTempId)
          .limit(5)
          .get();

        const targetOrg = input.organizationId || 'org_default';
        const matchedDoc = fsExistingSnap.docs.find((d) => {
          const data = d.data() || {};
          const docOrg = String(data.organizationId || 'org_default');
          const docSender = String(data.senderId || '');
          return docOrg === targetOrg && (docSender === input.senderId || input.senderIds.includes(docSender));
        });

        if (matchedDoc) {
          const data = matchedDoc.data() || {};
          const [hydratedMsg] = await CommMessage.findOrCreate({
            where: { id: matchedDoc.id },
            defaults: {
              id: matchedDoc.id,
              clientTempId: input.clientTempId,
              conversationId: input.conversationId,
              organizationId: targetOrg,
              conversationType: String(data.conversationType || input.conversationType || 'dm'),
              senderId: String(data.senderId || input.senderId),
              senderName: String(data.senderName || input.senderName),
              senderPhoto: data.senderPhoto || null,
              senderRole: data.senderRole || null,
              recipientId: data.recipientId || data.receiverId || null,
              participantIds: JSON.stringify(Array.isArray(data.participantIds) ? data.participantIds : []),
              content: String(data.content || data.text || ''),
              messageType: String(data.messageType || data.type || 'text'),
              fileUrl: normalizeStoredUploadUrl(data.fileUrl),
              fileName: data.fileName || null,
              fileType: data.fileType || null,
              fileSize: data.fileSize || null,
              replyTo: data.replyTo ? JSON.stringify(data.replyTo) : null,
              forwardedFrom: data.forwardedFrom ? JSON.stringify(data.forwardedFrom) : null,
              status: String(data.status || 'sent'),
              sentAt: data.sentAt ? new Date(data.sentAt) : now,
              deliveredAt: data.deliveredAt ? new Date(data.deliveredAt) : null,
              readAt: data.readAt ? new Date(data.readAt) : null,
              deliveredTo: JSON.stringify(Array.isArray(data.deliveredTo) ? data.deliveredTo : []),
              readBy: JSON.stringify(Array.isArray(data.readBy) ? data.readBy : []),
              reactions: JSON.stringify(data.reactions && typeof data.reactions === 'object' ? data.reactions : {}),
              isEdited: Boolean(data.isEdited),
              isDeleted: Boolean(data.isDeleted),
              deletedFor: JSON.stringify(Array.isArray(data.deletedFor) ? data.deletedFor : []),
              isPinned: Boolean(data.isPinned),
              starredBy: JSON.stringify(Array.isArray(data.starredBy) ? data.starredBy : []),
            },
          });
          const meta = await CommConversationMeta.findByPk(input.conversationId);
          return {
            message: hydratedMsg,
            conversation: meta,
            deduped: true,
          };
        }
      } catch (fsDedupErr) {
        console.warn('Firestore clientTempId dedup check warning:', fsDedupErr);
      }
    }
  }

  const uniqueParticipants = Array.from(
    new Set([input.senderId, ...(input.participantIds || []), input.recipientId || ''].filter(Boolean))
  );

  const nonSenderRecipients = uniqueParticipants.filter((id) => !input.senderIds.includes(id));
  const deliveredEntries: CommReceiptEntry[] = [];
  const initialStatus: 'sent' | 'delivered' = 'sent';
  const deliveredAt: Date | null = null;
  const sanitizedFileUrl = sanitizeAttachmentUrl(input.fileUrl);
  const stableFileUrl = normalizeStoredUploadUrl(sanitizedFileUrl);
  const cleanReplyTo = input.replyTo
    ? {
        id: input.replyTo.id,
        senderName: sanitizeMessageText(input.replyTo.senderName || 'Member').slice(0, 80),
        content: sanitizeMessageText(input.replyTo.content || '').slice(0, 300),
      }
    : null;
  const cleanForwardedFrom = input.forwardedFrom
    ? {
        messageId: String(input.forwardedFrom.messageId || '').slice(0, 120),
        senderName: sanitizeMessageText(input.forwardedFrom.senderName || 'Member').slice(0, 80),
      }
    : null;

  const msgId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

  let fsMetaSeed: Record<string, any> | null = null;
  if (firebaseFirestore) {
    try {
      const fsConvSnap = await firebaseFirestore
        .collection('conversations')
        .doc(String(input.conversationId))
        .get();
      if (fsConvSnap.exists) {
        fsMetaSeed = fsConvSnap.data() || null;
      }
    } catch {}
  }

  try {
    const result = await sequelize.transaction(async (transaction) => {
      let meta = await CommConversationMeta.findByPk(input.conversationId, { transaction });
      if (meta && meta.organizationId && meta.organizationId !== (input.organizationId || 'org_default')) {
        throw new Error('Unauthorized organization conversation access');
      }
      if (meta && meta.type === 'dm') {
        const existingParticipants = safeJsonParse<string[]>(meta.participantIds, []);
        if (
          existingParticipants.length > 0 &&
          !existingParticipants.some((pid) => input.senderIds.includes(String(pid)))
        ) {
          throw new Error('Unauthorized DM conversation access');
        }
      }

      const created = await CommMessage.create(
        {
          id: msgId,
          clientTempId: input.clientTempId || null,
          conversationId: input.conversationId,
          organizationId: input.organizationId || 'org_default',
          conversationType: input.conversationType || 'dm',
          senderId: input.senderId,
          senderName: input.senderName,
          senderPhoto: input.senderPhoto || null,
          senderRole: input.senderRole || null,
          recipientId: input.recipientId || null,
          participantIds: JSON.stringify(uniqueParticipants),
          content: cleanContent,
          messageType: input.messageType || 'text',
          fileUrl: stableFileUrl,
          fileName: input.fileName || null,
          fileType: input.fileType || null,
          fileSize: input.fileSize || null,
          replyTo: cleanReplyTo ? JSON.stringify(cleanReplyTo) : null,
          forwardedFrom: cleanForwardedFrom ? JSON.stringify(cleanForwardedFrom) : null,
          status: initialStatus,
          sentAt: now,
          deliveredAt,
          readAt: null,
          deliveredTo: JSON.stringify(deliveredEntries),
          readBy: JSON.stringify([]),
          reactions: JSON.stringify({}),
          isEdited: false,
          isDeleted: false,
          deletedFor: JSON.stringify([]),
          isPinned: false,
          starredBy: JSON.stringify([]),
        },
        { transaction }
      );

      const sqlRevision = meta ? Number(meta.unreadRevision || 0) : -1;
      const fsRevision = fsMetaSeed
        ? Number(fsMetaSeed.unreadRevision ?? fsMetaSeed.revision ?? 0)
        : -1;
      const fsUnreads =
        fsMetaSeed?.unreadCounts && typeof fsMetaSeed.unreadCounts === 'object'
          ? (fsMetaSeed.unreadCounts as Record<string, number>)
          : {};
      const sqlUnreads = meta
        ? safeJsonParse<Record<string, number>>(meta.unreadCounts, {})
        : {};
      // Prefer Firestore unreads whenever SQLite has no meta or Firestore holds a newer/equal cross-container revision
      const existingUnreads =
        fsMetaSeed && (!meta || fsRevision >= sqlRevision)
          ? fsUnreads
          : sqlUnreads;
      const nextUnreads: Record<string, number> = { ...existingUnreads };

      nonSenderRecipients.forEach((rid) => {
        nextUnreads[rid] = (Number(nextUnreads[rid]) || 0) + 1;
      });

      const previewText =
        cleanContent ||
        (input.messageType === 'audio'
          ? 'Voice message'
          : input.messageType === 'image'
            ? 'Photo'
            : input.fileName
              ? `Attachment: ${input.fileName}`
              : 'Message');

      const baseRevision = Math.max(0, sqlRevision, fsRevision);
      const nextRevision = baseRevision + 1;
      const computedDirectKey =
        (input.conversationType || 'dm') === 'dm' && uniqueParticipants.length >= 2
          ? (() => {
              const sorted = [...new Set(uniqueParticipants)].sort();
              return sorted.length >= 2
                ? getDirectConversationKey(input.organizationId || 'org_default', sorted[0], sorted[1])
                : null;
            })()
          : null;

      if (!meta) {
        const seededParticipants = Array.isArray(fsMetaSeed?.participantIds)
          ? fsMetaSeed.participantIds.map(String)
          : [];
        const combinedParticipants = Array.from(new Set([...seededParticipants, ...uniqueParticipants]));
        meta = await CommConversationMeta.create(
          {
            conversationId: input.conversationId,
            organizationId: input.organizationId || 'org_default',
            type: input.conversationType || 'dm',
            title: input.title || String(fsMetaSeed?.title || '') || 'Conversation',
            participantIds: JSON.stringify(combinedParticipants),
            lastMessageId: created.id,
            lastMessageText: previewText,
            lastMessageAt: now,
            lastSenderId: input.senderId,
            lastSenderName: input.senderName,
            lastMessageStatus: initialStatus,
            unreadCounts: JSON.stringify(nextUnreads),
            unreadRevision: nextRevision,
            readPositions: JSON.stringify({}),
            directKey: computedDirectKey,
            mutedBy: JSON.stringify(Array.isArray(fsMetaSeed?.mutedBy) ? fsMetaSeed.mutedBy : []),
            archivedBy: JSON.stringify(Array.isArray(fsMetaSeed?.archivedBy) ? fsMetaSeed.archivedBy : []),
            pinnedBy: JSON.stringify(Array.isArray(fsMetaSeed?.pinnedBy) ? fsMetaSeed.pinnedBy : []),
          },
          { transaction }
        );
      } else {
        const mergedParticipants = Array.from(
          new Set([...safeJsonParse<string[]>(meta.participantIds, []), ...uniqueParticipants])
        );
        await meta.update(
          {
            participantIds: JSON.stringify(mergedParticipants),
            lastMessageId: created.id,
            lastMessageText: previewText,
            lastMessageAt: now,
            lastSenderId: input.senderId,
            lastSenderName: input.senderName,
            lastMessageStatus: initialStatus,
            unreadCounts: JSON.stringify(nextUnreads),
            unreadRevision: nextRevision,
            ...(computedDirectKey && !meta.directKey ? { directKey: computedDirectKey } : {}),
          },
          { transaction }
        );
      }

      return {
        message: created,
        conversation: meta,
        deduped: false,
      };
    });

    // Mirror persisted message & canonical conversation participantIds to Firestore for Vercel / cross-device sync
    if (firebaseFirestore && result.message && result.conversation) {
      try {
        const msgObj = serializeCommMessage(result.message);
        const convObj = serializeConversationMeta(result.conversation);
        const msgDoc = stripUndefinedDeep({
          ...msgObj,
          messageId: msgObj.id,
          receiverId: msgObj.receiverId || null,
          recipientId: msgObj.recipientId || null,
          createdAt: msgObj.sentAt || now.toISOString(),
        });
        const convDoc = stripUndefinedDeep({
          ...convObj,
          id: convObj.conversationId,
          unreadRevision: convObj.revision,
          lastMessageIsRead: false,
          participantIds: convObj.participantIds,
          participants: convObj.participantIds,
        });
        const batch = firebaseFirestore.batch();
        batch.set(
          firebaseFirestore.collection('messages').doc(String(msgObj.id)),
          {
            ...msgDoc,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
        batch.set(
          firebaseFirestore.collection('conversations').doc(String(convObj.conversationId)),
          {
            ...convDoc,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
        await batch.commit();
      } catch (fsMirrorErr) {
        console.warn('Firestore comm message mirror warning:', fsMirrorErr);
      }
    }

    return result;
  } catch (err: any) {
    if (input.clientTempId && err?.name === 'SequelizeUniqueConstraintError') {
      const existing = await CommMessage.findOne({
        where: {
          organizationId: input.organizationId || 'org_default',
          conversationId: input.conversationId,
          clientTempId: input.clientTempId,
        },
      });
      if (existing) {
        const meta = await CommConversationMeta.findByPk(existing.conversationId);
        return {
          message: existing,
          conversation: meta,
          deduped: true,
        };
      }
    }
    throw err;
  }
}

/**
 * Called whenever a user connects or reconnects: upgrades any pending 'sent' messages
 * addressed to this user to 'delivered' (✓ -> ✓✓ grey) without marking them read.
 */
export async function markUndeliveredMessagesForUser(
  userIds: string[],
  userName: string,
  organizationId: string
) {
  if (userIds.length === 0) return [];
  const primaryId = userIds[0];
  const now = new Date();
  const nowIso = now.toISOString();

  const candidates = await CommMessage.findAll({
    where: {
      organizationId,
      status: { [Op.in]: ['sent', 'delivered'] },
      senderId: { [Op.notIn]: userIds },
    },
    order: [['sentAt', 'ASC']],
    limit: 200,
  });

  const updatedUpdates: Array<{
    messageId: string;
    conversationId: string;
    senderId: string;
    status: string;
    deliveredAt: string | null;
    deliveredTo: CommReceiptEntry[];
  }> = [];

  for (const msg of candidates) {
    const participants = safeJsonParse<string[]>(msg.participantIds, []);
    const isForUser =
      (msg.recipientId && userIds.includes(msg.recipientId)) ||
      participants.some((pid) => userIds.includes(pid));

    if (!isForUser) continue;

    const deliveredTo = safeJsonParse<CommReceiptEntry[]>(msg.deliveredTo, []);
    const alreadyDelivered = deliveredTo.some((d) => userIds.includes(d.userId));
    if (alreadyDelivered && msg.status === 'delivered') continue;

    if (!alreadyDelivered) {
      deliveredTo.push({ userId: primaryId, name: userName, at: nowIso });
    }

    const nonSenderParticipants = participants.filter((pid) => pid !== msg.senderId);
    let nextStatus = msg.status;
    if (msg.conversationType === 'dm') {
      if (msg.status === 'sent') nextStatus = 'delivered';
    } else if (
      msg.status === 'sent' &&
      nonSenderParticipants.length > 0 &&
      nonSenderParticipants.every((pid) => deliveredTo.some((d) => d.userId === pid))
    ) {
      nextStatus = 'delivered';
    }

    const nextDeliveredAt = msg.deliveredAt || now;
    await msg.update({
      deliveredTo: JSON.stringify(deliveredTo),
      deliveredAt: nextDeliveredAt,
      status: nextStatus,
    });

    if (nextStatus === 'delivered') {
      const meta = await CommConversationMeta.findByPk(msg.conversationId);
      if (meta && meta.lastMessageId === msg.id && meta.lastMessageStatus === 'sent') {
        await meta.update({ lastMessageStatus: 'delivered' });
      }
    }

    updatedUpdates.push({
      messageId: msg.id,
      conversationId: msg.conversationId,
      senderId: msg.senderId,
      status: nextStatus,
      deliveredAt: nextDeliveredAt.toISOString(),
      deliveredTo,
    });
  }

  return updatedUpdates;
}

/**
 * Idempotently records device delivery acknowledgement for a specific message.
 * Never marks sender's own message as delivered; never downgrades 'read' -> 'delivered'.
 */
export async function markMessageDelivered(
  messageId: string,
  userIds: string[],
  userName: string
) {
  const msg = await CommMessage.findByPk(messageId);
  if (!msg) {
    if (firebaseFirestore) {
      const fsMsgRef = firebaseFirestore.collection('messages').doc(String(messageId));
      const fsSnap = await fsMsgRef.get();
      if (!fsSnap.exists) return null;
      const fsData = fsSnap.data() || {};
      if (userIds.includes(String(fsData.senderId || ''))) return null;
      const fsParticipants: string[] = Array.isArray(fsData.participantIds) ? fsData.participantIds.map(String) : [];
      const isAuth =
        (fsData.receiverId && userIds.includes(String(fsData.receiverId))) ||
        (fsData.recipientId && userIds.includes(String(fsData.recipientId))) ||
        fsParticipants.some((pid) => userIds.includes(pid)) ||
        fsData.conversationType !== 'dm';
      if (!isAuth) return null;
      const nowIso = new Date().toISOString();
      const nextStatus = fsData.status === 'read' ? 'read' : 'delivered';
      await fsMsgRef.set({
        status: nextStatus,
        deliveredAt: fsData.deliveredAt || nowIso,
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
      if (fsData.conversationId && nextStatus === 'delivered') {
        await firebaseFirestore.collection('conversations').doc(String(fsData.conversationId)).set({
          lastMessageStatus: 'delivered',
          updatedAt: FieldValue.serverTimestamp(),
        }, { merge: true }).catch(() => {});
      }
      return {
        messageId: String(messageId),
        conversationId: String(fsData.conversationId || ''),
        senderId: String(fsData.senderId || ''),
        status: nextStatus,
        deliveredAt: fsData.deliveredAt || nowIso,
        deliveredTo: Array.isArray(fsData.deliveredTo) ? fsData.deliveredTo : [],
        conversation: null,
      };
    }
    return null;
  }
  if (userIds.includes(msg.senderId)) {
    return null;
  }

  const participants = safeJsonParse<string[]>(msg.participantIds, []);
  const isAuthorizedRecipient =
    (msg.recipientId && userIds.includes(String(msg.recipientId))) ||
    participants.some((pid) => userIds.includes(String(pid))) ||
    msg.conversationType !== 'dm';
  if (!isAuthorizedRecipient) {
    return null;
  }

  const primaryId = userIds[0];
  const now = new Date();
  const deliveredTo = safeJsonParse<CommReceiptEntry[]>(msg.deliveredTo, []);
  const alreadyAcked = deliveredTo.some((d) => userIds.includes(String(d.userId)));

  let nextStatus = msg.status;
  let nextDeliveredAt = msg.deliveredAt;
  let changed = false;

  if (!alreadyAcked) {
    deliveredTo.push({ userId: primaryId, name: userName, at: now.toISOString() });
    nextDeliveredAt = msg.deliveredAt || now;
    changed = true;
  }

  const nonSender = participants.filter((p) => p !== msg.senderId);
  if (msg.status === 'sent') {
    if (
      msg.conversationType === 'dm' ||
      (nonSender.length > 0 &&
        nonSender.every((pid) => deliveredTo.some((d) => String(d.userId) === pid)))
    ) {
      nextStatus = 'delivered';
      nextDeliveredAt = msg.deliveredAt || now;
      changed = true;
    }
  }

  if (changed) {
    await msg.update({
      deliveredTo: JSON.stringify(deliveredTo),
      deliveredAt: nextDeliveredAt,
      status: nextStatus,
    });
  }

  let updatedConv: CommConversationMeta | null = null;
  if (nextStatus === 'delivered') {
    const meta = await CommConversationMeta.findByPk(msg.conversationId);
    if (meta && meta.lastMessageId === msg.id && meta.lastMessageStatus === 'sent') {
      await meta.update({ lastMessageStatus: 'delivered' });
      updatedConv = meta;
    }
  }

  if (firebaseFirestore && changed) {
    try {
      await firebaseFirestore.collection('messages').doc(String(msg.id)).set({
        status: nextStatus,
        deliveredAt: (nextDeliveredAt || now).toISOString(),
        deliveredTo,
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
      if (updatedConv) {
        await firebaseFirestore.collection('conversations').doc(String(msg.conversationId)).set({
          lastMessageStatus: updatedConv.lastMessageStatus,
          updatedAt: FieldValue.serverTimestamp(),
        }, { merge: true });
      }
    } catch (_fsDelErr) {}
  }

  return {
    messageId: msg.id,
    conversationId: msg.conversationId,
    senderId: msg.senderId,
    status: nextStatus,
    deliveredAt: (nextDeliveredAt || now).toISOString(),
    deliveredTo,
    conversation: updatedConv ? serializeConversationMeta(updatedConv) : null,
  };
}

/**
 * Marks messages in an active, visible conversation as read by the current user.
 * Never marks own messages read; monotonically advances status from sent/delivered -> read.
 */
export async function markConversationMessagesRead(
  conversationId: string,
  readerIds: string[],
  readerName: string,
  readReceiptsEnabled = true,
  lastReadMessageId?: string
) {
  if (!conversationId || readerIds.length === 0) {
    return { updated: [], conversation: null, unreadCount: 0, revision: 0, lastReadSequence: 0 };
  }
  const primaryId = readerIds[0];
  const now = new Date();
  const nowIso = now.toISOString();

  const txResult = await sequelize.transaction(async (transaction) => {
    const meta = await CommConversationMeta.findByPk(conversationId, { transaction });
    if (meta && meta.type === 'dm') {
      const metaParticipants = safeJsonParse<string[]>(meta.participantIds, []);
      if (
        metaParticipants.length > 0 &&
        !metaParticipants.some((pid) => readerIds.includes(String(pid)))
      ) {
        return { updated: [], conversation: null, unreadCount: 0, revision: Number(meta.unreadRevision || 0), lastReadSequence: 0 };
      }
    }

    let cutoffSentAt: Date | null = null;
    if (lastReadMessageId && !String(lastReadMessageId).startsWith('temp_')) {
      const refMsg = await CommMessage.findByPk(String(lastReadMessageId), { transaction });
      if (refMsg && refMsg.conversationId !== conversationId) {
        throw new Error('Invalid read acknowledgement');
      }
      if (refMsg) {
        cutoffSentAt = refMsg.sentAt || refMsg.createdAt || null;
        if (!cutoffSentAt) {
          throw new Error('Invalid message read position');
        }
      }
    }

    const whereClause: any = {
      conversationId,
      senderId: { [Op.notIn]: readerIds },
    };
    if (cutoffSentAt) {
      whereClause.sentAt = { [Op.lte]: cutoffSentAt };
    }

    const messages = await CommMessage.findAll({
      where: whereClause,
      order: [['sentAt', 'ASC']],
      transaction,
    });

    const updated: Array<{
      messageId: string;
      conversationId: string;
      senderId: string;
      status: string;
      deliveredAt: string | null;
      readAt: string | null;
      deliveredTo: CommReceiptEntry[];
      readBy: CommReceiptEntry[];
    }> = [];

    for (const msg of messages) {
      if (readerIds.includes(msg.senderId)) continue;
      const participants = safeJsonParse<string[]>(msg.participantIds, []);
      const deliveredTo = safeJsonParse<CommReceiptEntry[]>(msg.deliveredTo, []);
      const readBy = safeJsonParse<CommReceiptEntry[]>(msg.readBy, []);

      const hadDelivered = deliveredTo.some((d) => readerIds.includes(d.userId));
      const hadRead = readBy.some((r) => readerIds.includes(r.userId));

      let changed = false;
      if (!hadDelivered) {
        deliveredTo.push({ userId: primaryId, name: readerName, at: nowIso });
        changed = true;
      }

      // Group chats record readBy; DMs honor readReceipts privacy setting
      const allowReadReceipt = msg.conversationType !== 'dm' || readReceiptsEnabled;
      if (allowReadReceipt && !hadRead) {
        readBy.push({ userId: primaryId, name: readerName, at: nowIso });
        changed = true;
      }

      if (!changed && msg.status === 'read') continue;

      let nextStatus = msg.status;
      const nonSenderParticipants = participants.filter((pid) => pid !== msg.senderId);

      if (msg.conversationType === 'dm') {
        if (allowReadReceipt) {
          nextStatus = 'read';
        } else if (nextStatus === 'sent') {
          nextStatus = 'delivered';
        }
      } else {
        const allRead =
          nonSenderParticipants.length > 0 &&
          nonSenderParticipants.every((pid) => readBy.some((r) => r.userId === pid));
        const allDelivered =
          nonSenderParticipants.length > 0 &&
          nonSenderParticipants.every((pid) => deliveredTo.some((d) => d.userId === pid));

        if (allRead) {
          nextStatus = 'read';
        } else if (allDelivered && nextStatus === 'sent') {
          nextStatus = 'delivered';
        }
      }

      const nextDeliveredAt = msg.deliveredAt || now;
      const nextReadAt = nextStatus === 'read' ? msg.readAt || now : msg.readAt;

      await msg.update(
        {
          deliveredTo: JSON.stringify(deliveredTo),
          readBy: JSON.stringify(readBy),
          deliveredAt: nextDeliveredAt,
          readAt: nextReadAt,
          status: nextStatus,
        },
        { transaction }
      );

      updated.push({
        messageId: msg.id,
        conversationId,
        senderId: msg.senderId,
        status: nextStatus,
        deliveredAt: nextDeliveredAt.toISOString(),
        readAt: nextReadAt ? nextReadAt.toISOString() : null,
        deliveredTo,
        readBy,
      });
    }

    const requestedSequence = cutoffSentAt
      ? cutoffSentAt.getTime()
      : messages.length > 0
        ? (messages[messages.length - 1].sentAt || now).getTime()
        : 0;

    const readPosMap = meta ? safeJsonParse<Record<string, number>>(meta.readPositions, {}) : {};
    const prevPos = Number(readPosMap[primaryId] || 0);
    const committedSequence = advanceReadPosition(
      Number.isSafeInteger(prevPos) && prevPos >= 0 ? prevPos : 0,
      Number.isSafeInteger(requestedSequence) && requestedSequence >= 0 ? requestedSequence : 0
    );

    // Recalculate private unread count using monotonic committedSequence (independent of public readBy privacy)
    const allIncoming = await CommMessage.findAll({
      where: {
        conversationId,
        senderId: { [Op.notIn]: readerIds },
        isDeleted: false,
      },
      attributes: ['id', 'readBy', 'deletedFor', 'sentAt', 'createdAt'],
      transaction,
    });
    let remainingUnread = 0;
    for (const m of allIncoming) {
      const delFor = safeJsonParse<string[]>(m.deletedFor, []);
      if (delFor.some((id) => readerIds.includes(String(id)))) continue;
      const msgSeq = (m.sentAt || m.createdAt || now).getTime();
      if (committedSequence > 0 && msgSeq <= committedSequence) continue;
      const rBy = safeJsonParse<CommReceiptEntry[]>(m.readBy, []);
      if (!rBy.some((r) => readerIds.includes(String(r.userId)))) {
        remainingUnread++;
      }
    }

    let committedRevision = Number(meta?.unreadRevision || 0);

    if (meta) {
      const unreadMap = safeJsonParse<Record<string, number>>(meta.unreadCounts, {});
      readerIds.forEach((id) => {
        unreadMap[id] = remainingUnread;
      });

      readerIds.forEach((id) => {
        readPosMap[id] = committedSequence;
      });

      committedRevision = Number(meta.unreadRevision || 0) + 1;

      const latestMsg = await CommMessage.findOne({
        where: { conversationId },
        order: [['sentAt', 'DESC']],
        transaction,
      });
      const lastUpdatedMsg = updated.find((u) => u.messageId === (latestMsg?.id || meta.lastMessageId));
      const resolvedLastStatus =
        lastUpdatedMsg?.status || latestMsg?.status || meta.lastMessageStatus || 'sent';

      await meta.update(
        {
          unreadCounts: JSON.stringify(unreadMap),
          readPositions: JSON.stringify(readPosMap),
          unreadRevision: committedRevision,
          ...(latestMsg ? { lastMessageId: latestMsg.id } : {}),
          lastMessageStatus: resolvedLastStatus,
        },
        { transaction }
      );
    }

    return {
      updated,
      conversation: meta ? serializeConversationMeta(meta) : null,
      unreadCount: remainingUnread,
      revision: committedRevision,
      lastReadSequence: committedSequence,
    };
  });

  if (firebaseFirestore) {
    try {
      const batch = firebaseFirestore.batch();
      let ops = 0;

      if (txResult.updated.length > 0) {
        for (const upd of txResult.updated) {
          batch.set(
            firebaseFirestore.collection('messages').doc(String(upd.messageId)),
            {
              status: upd.status,
              isRead: upd.status === 'read',
              deliveredAt: upd.deliveredAt,
              readAt: upd.readAt,
              deliveredTo: upd.deliveredTo,
              readBy: upd.readBy,
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true }
          );
          ops++;
        }
      } else {
        // Serverless fallback: SQLite may be empty on cold start, so update Firestore messages directly
        const fsMsgsSnap = await firebaseFirestore
          .collection('messages')
          .where('conversationId', '==', conversationId)
          .get();
        for (const docSnap of fsMsgsSnap.docs) {
          const d = docSnap.data() || {};
          const sId = String(d.senderId || '');
          if (readerIds.includes(sId)) continue;
          const existingDelivered: CommReceiptEntry[] = Array.isArray(d.deliveredTo) ? [...d.deliveredTo] : [];
          const existingReadBy: CommReceiptEntry[] = Array.isArray(d.readBy) ? [...d.readBy] : [];
          if (!existingDelivered.some((e) => readerIds.includes(String(e?.userId || e)))) {
            existingDelivered.push({ userId: primaryId, name: readerName, at: nowIso });
          }
          if (readReceiptsEnabled && !existingReadBy.some((e) => readerIds.includes(String(e?.userId || e)))) {
            existingReadBy.push({ userId: primaryId, name: readerName, at: nowIso });
          }
          if ((d.status !== 'read' || existingReadBy.length !== (Array.isArray(d.readBy) ? d.readBy.length : 0)) && readReceiptsEnabled) {
            batch.set(
              docSnap.ref,
              {
                status: 'read',
                isRead: true,
                deliveredAt: d.deliveredAt || nowIso,
                readAt: d.readAt || nowIso,
                deliveredTo: existingDelivered,
                readBy: existingReadBy,
                updatedAt: FieldValue.serverTimestamp(),
              },
              { merge: true }
            );
            ops++;
            txResult.updated.push({
              messageId: docSnap.id,
              conversationId,
              senderId: sId,
              status: 'read',
              deliveredAt: d.deliveredAt || nowIso,
              readAt: d.readAt || nowIso,
              deliveredTo: existingDelivered,
              readBy: existingReadBy,
            });
          }
        }
      }

      const convRef = firebaseFirestore.collection('conversations').doc(String(conversationId));
      const convSnap = await convRef.get();
      const existingFsConv = convSnap.exists ? convSnap.data() || {} : {};
      const nextFsUnreads: Record<string, number> = {
        ...(existingFsConv.unreadCounts && typeof existingFsConv.unreadCounts === 'object'
          ? existingFsConv.unreadCounts
          : {}),
      };
      readerIds.forEach((id) => {
        nextFsUnreads[id] = txResult.unreadCount;
        nextFsUnreads[id.replace(/\./g, '_')] = txResult.unreadCount;
      });
      const existingFsRev = Number(existingFsConv.unreadRevision ?? existingFsConv.revision ?? 0);
      const nextFsRev = Math.max(txResult.revision, existingFsRev + 1);

      const unreadPatch: Record<string, any> = {
        lastMessageIsRead: true,
        ...(txResult.conversation ? { lastMessageStatus: txResult.conversation.lastMessageStatus } : { lastMessageStatus: 'read' }),
        unreadCounts: nextFsUnreads,
        unreadRevision: nextFsRev,
        revision: nextFsRev,
        updatedAt: FieldValue.serverTimestamp(),
      };
      batch.set(convRef, unreadPatch, { merge: true });
      ops++;

      if (ops > 0) {
        await batch.commit();
      }
      txResult.revision = nextFsRev;
    } catch (fsReadErr) {
      console.warn('Firestore read receipt mirror warning:', fsReadErr);
    }
  }

  return txResult;
}

export async function loadOrHydrateCommMessage(messageId: string): Promise<CommMessage | null> {
  const cleanId = String(messageId || '').trim();
  if (!cleanId) return null;
  const existing = await CommMessage.findByPk(cleanId);
  if (existing) return existing;
  if (!firebaseFirestore) return null;

  try {
    const snap = await firebaseFirestore.collection('messages').doc(cleanId).get();
    if (!snap.exists) return null;
    const data = snap.data() || {};
    const [hydrated] = await CommMessage.findOrCreate({
      where: { id: snap.id },
      defaults: {
        id: snap.id,
        clientTempId: data.clientTempId ? String(data.clientTempId) : null,
        conversationId: String(data.conversationId || ''),
        organizationId: String(data.organizationId || 'org_default'),
        conversationType: String(data.conversationType || 'dm'),
        senderId: String(data.senderId || ''),
        senderName: String(data.senderName || 'Member'),
        senderPhoto: data.senderPhoto || null,
        senderRole: data.senderRole || null,
        recipientId: data.recipientId || data.receiverId || null,
        participantIds: JSON.stringify(Array.isArray(data.participantIds) ? data.participantIds : []),
        content: String(data.content || data.text || ''),
        messageType: String(data.messageType || data.type || 'text'),
        fileUrl: normalizeStoredUploadUrl(data.fileUrl),
        fileName: data.fileName || null,
        fileType: data.fileType || null,
        fileSize: data.fileSize || null,
        replyTo: data.replyTo ? JSON.stringify(data.replyTo) : null,
        forwardedFrom: data.forwardedFrom ? JSON.stringify(data.forwardedFrom) : null,
        status: String(data.status || 'sent'),
        sentAt: data.sentAt ? new Date(data.sentAt) : new Date(),
        deliveredAt: data.deliveredAt ? new Date(data.deliveredAt) : null,
        readAt: data.readAt ? new Date(data.readAt) : null,
        deliveredTo: JSON.stringify(Array.isArray(data.deliveredTo) ? data.deliveredTo : []),
        readBy: JSON.stringify(Array.isArray(data.readBy) ? data.readBy : []),
        reactions: JSON.stringify(data.reactions && typeof data.reactions === 'object' ? data.reactions : {}),
        isEdited: Boolean(data.isEdited),
        editedAt: data.editedAt ? new Date(data.editedAt) : null,
        isDeleted: Boolean(data.isDeleted),
        deletedFor: JSON.stringify(Array.isArray(data.deletedFor) ? data.deletedFor : []),
        isPinned: Boolean(data.isPinned),
        pinnedBy: data.pinnedBy || null,
        starredBy: JSON.stringify(Array.isArray(data.starredBy) ? data.starredBy : []),
      },
    });
    return hydrated;
  } catch (err) {
    console.warn('Firestore message hydration warning:', err);
    return null;
  }
}

export async function loadOrHydrateConversationMeta(
  conversationId: string
): Promise<CommConversationMeta | null> {
  const cleanId = String(conversationId || '').trim();
  if (!cleanId) return null;
  const existing = await CommConversationMeta.findByPk(cleanId);
  if (existing) return existing;
  if (!firebaseFirestore) return null;

  try {
    const snap = await firebaseFirestore.collection('conversations').doc(cleanId).get();
    if (!snap.exists) return null;
    const data = snap.data() || {};
    const [hydrated] = await CommConversationMeta.findOrCreate({
      where: { conversationId: cleanId },
      defaults: {
        conversationId: cleanId,
        organizationId: String(data.organizationId || 'org_default'),
        type: String(data.type || (cleanId.startsWith('ch_') ? 'channel' : cleanId.startsWith('team_') ? 'team' : 'dm')),
        title: String(data.title || 'Conversation'),
        participantIds: JSON.stringify(Array.isArray(data.participantIds) ? data.participantIds : []),
        lastMessageId: data.lastMessageId || null,
        lastMessageText: String(data.lastMessageText || ''),
        lastMessageAt: data.lastMessageAt ? new Date(data.lastMessageAt) : new Date(),
        lastSenderId: data.lastSenderId || null,
        lastSenderName: data.lastSenderName || null,
        lastMessageStatus: String(data.lastMessageStatus || 'sent'),
        unreadCounts: JSON.stringify(
          data.unreadCounts && typeof data.unreadCounts === 'object' ? data.unreadCounts : {}
        ),
        unreadRevision: Number(data.unreadRevision ?? data.revision ?? 0),
        readPositions: JSON.stringify({}),
        directKey: data.directKey || null,
        mutedBy: JSON.stringify(Array.isArray(data.mutedBy) ? data.mutedBy : []),
        archivedBy: JSON.stringify(Array.isArray(data.archivedBy) ? data.archivedBy : []),
        pinnedBy: JSON.stringify(Array.isArray(data.pinnedBy) ? data.pinnedBy : []),
      },
    });
    return hydrated;
  } catch (err) {
    console.warn('Firestore conversation hydration warning:', err);
    return null;
  }
}

export async function mirrorMessagePatchToFirestore(
  messageId: string,
  patch: Record<string, any>
): Promise<void> {
  if (!firebaseFirestore || !messageId) return;
  try {
    await firebaseFirestore
      .collection('messages')
      .doc(String(messageId))
      .set(
        {
          ...stripUndefinedDeep(patch),
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
  } catch (err) {
    console.warn('Firestore message patch mirror warning:', err);
  }
}

export async function mirrorConversationPatchToFirestore(
  conversationId: string,
  patch: Record<string, any>
): Promise<void> {
  if (!firebaseFirestore || !conversationId) return;
  try {
    await firebaseFirestore
      .collection('conversations')
      .doc(String(conversationId))
      .set(
        {
          ...stripUndefinedDeep(patch),
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
  } catch (err) {
    console.warn('Firestore conversation patch mirror warning:', err);
  }
}

export async function upsertPresence(
  userId: string,
  sqlUserId: number | null,
  organizationId: string,
  isOnline: boolean,
  status: string
) {
  const now = new Date();
  const [record] = await UserPresence.upsert({
    userId,
    sqlUserId,
    organizationId: organizationId || 'org_default',
    isOnline,
    status: isOnline ? status || 'online' : 'offline',
    lastSeen: now,
    lastHeartbeatAt: now,
  });
  return record;
}
