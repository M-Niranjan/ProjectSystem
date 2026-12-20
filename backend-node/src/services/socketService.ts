import { Server as HttpServer } from 'http';
import { Server as SocketIOServer, Socket } from 'socket.io';
import { Op } from 'sequelize';
import { verifyAuthToken } from '../middleware/auth';
import { isOriginAllowed } from '../config/cors';
import { FirebaseAdminService } from '../config/firebaseAdmin';
import {
  CommMessage,
  CommConversationMeta,
  UserPresence,
} from '../models';
import {
  buildUserIdSet,
  createAndPersistMessage,
  getUserPrivacyPreferences,
  loadOrHydrateCommMessage,
  markConversationMessagesRead,
  markMessageDelivered,
  markUndeliveredMessagesForUser,
  mirrorMessagePatchToFirestore,
  safeJsonParse,
  sanitizeMessageText,
  serializeCommMessage,
  serializeConversationMeta,
  upsertPresence,
} from './commService';

interface ConnectedSocketUser {
  userId: string;
  sqlUserId: number;
  name: string;
  email: string;
  role: string;
  organizationId: string;
  allIds: string[];
}

interface AuthenticatedSocket extends Socket {
  userCtx?: ConnectedSocketUser;
}

// Active sockets keyed by every known identifier for a user (uid, sql id, email)
const activeSocketsById = new Map<string, Set<string>>();
const userDisplayNameById = new Map<string, string>();
// Track active typing/recording/uploading timers so disconnect or inactivity clears them cleanly
const activityExpiryTimers = new Map<string, NodeJS.Timeout>();

let ioInstance: SocketIOServer | null = null;

export function getSocketServer(): SocketIOServer | null {
  return ioInstance;
}

export function isUserConnected(userId: string): boolean {
  const set = activeSocketsById.get(String(userId));
  return Boolean(set && set.size > 0);
}

export function resolveConnectedUserName(userId: string): string {
  return userDisplayNameById.get(String(userId)) || 'Member';
}

export function emitToUser(userIds: string | string[], event: string, payload: any): void {
  if (!ioInstance) return;
  const rooms = Array.from(
    new Set(
      (Array.isArray(userIds) ? userIds : [userIds])
        .map((uid) => String(uid || '').trim())
        .filter(Boolean)
        .map((uid) => `user:${uid}`)
    )
  );
  if (rooms.length === 0) return;
  ioInstance.to(rooms).emit(event, payload);
}

export function emitToConversation(conversationId: string, event: string, payload: any): void {
  if (!ioInstance || !conversationId) return;
  ioInstance.to(`conv:${conversationId}`).emit(event, payload);
}

export function emitToConversationAndUsers(
  conversationId: string,
  userIds: string | string[],
  event: string,
  payload: any
): void {
  if (!ioInstance) return;
  const rooms = new Set<string>();
  if (conversationId) rooms.add(`conv:${conversationId}`);
  const list = Array.isArray(userIds) ? userIds : [userIds];
  list.forEach((uid) => {
    const clean = String(uid || '').trim();
    if (clean) rooms.add(`user:${clean}`);
  });
  if (rooms.size === 0) return;
  ioInstance.to(Array.from(rooms)).emit(event, payload);
}

function registerSocketForUser(ctx: ConnectedSocketUser, socketId: string): boolean {
  let wasOffline = true;
  for (const id of ctx.allIds) {
    let set = activeSocketsById.get(id);
    if (!set) {
      set = new Set<string>();
      activeSocketsById.set(id, set);
    }
    if (set.size > 0) wasOffline = false;
    set.add(socketId);
    userDisplayNameById.set(id, ctx.name);
  }
  return wasOffline;
}

function unregisterSocketForUser(ctx: ConnectedSocketUser, socketId: string): boolean {
  let remainingSockets = 0;
  for (const id of ctx.allIds) {
    const set = activeSocketsById.get(id);
    if (set) {
      set.delete(socketId);
      remainingSockets = Math.max(remainingSockets, set.size);
      if (set.size === 0) {
        activeSocketsById.delete(id);
      }
    }
  }
  return remainingSockets === 0;
}

async function broadcastFilteredPresence(
  ctx: ConnectedSocketUser,
  isOnline: boolean,
  status: string,
  lastSeen: Date
) {
  if (!ioInstance) return;
  const privacy = await getUserPrivacyPreferences(ctx.sqlUserId, ctx.email);

  const visibleOnline = privacy.onlineStatus ? isOnline : false;
  const visibleStatus = visibleOnline ? status : 'offline';
  const visibleLastSeen =
    privacy.lastSeenPrivacy === 'nobody' ? null : lastSeen.toISOString();

  ioInstance.to(`org:${ctx.organizationId}`).emit('presence:update', {
    userId: ctx.userId,
    allIds: ctx.allIds,
    isOnline: visibleOnline,
    status: visibleStatus,
    lastSeen: visibleLastSeen,
  });
}

export function initSocketServer(httpServer: HttpServer): SocketIOServer {
  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: (origin, cb) => {
        if (isOriginAllowed(origin)) return cb(null, true);
        return cb(new Error('Origin not allowed by CORS'));
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'DELETE'],
    },
    pingInterval: 15000,
    pingTimeout: 20000,
    transports: ['websocket', 'polling'],
  });

  ioInstance = io;

  // Authenticate every WebSocket/polling handshake with the exact JWT / Firebase verifier
  io.use(async (socket: AuthenticatedSocket, next) => {
    try {
      const token =
        (socket.handshake.auth?.token as string) ||
        (socket.handshake.headers?.authorization?.split(' ')[1] as string) ||
        '';
      const verified = await verifyAuthToken(token);
      if (!verified) {
        return next(new Error('Unauthorized socket connection'));
      }

      const requestedOrgId = String(
        socket.handshake.auth?.organizationId ||
          socket.handshake.query?.organizationId ||
          'org_default'
      ).trim() || 'org_default';

      const allIds = buildUserIdSet({
        id: verified.user.id,
        uid: verified.user.uid,
        firebaseUid: verified.firebaseUid,
        email: verified.user.email,
      });

      // Verify organization membership when Firestore memberships are available (bounded timeout)
      if (requestedOrgId !== 'org_default') {
        try {
          const memberships = await Promise.race([
            FirebaseAdminService.getUserOrgMemberships(
              verified.firebaseUid || verified.user.uid || String(verified.user.id),
              verified.user.email
            ).catch(() => [] as any[]),
            new Promise<any[]>((resolve) => setTimeout(() => resolve([]), 2500)),
          ]);
          if (
            Array.isArray(memberships) &&
            memberships.length > 0 &&
            !memberships.some((m: any) => String(m.organizationId) === requestedOrgId)
          ) {
            return next(new Error('Unauthorized organization access'));
          }
        } catch {}
      }

      socket.userCtx = {
        userId: verified.firebaseUid || verified.user.uid || String(verified.user.id),
        sqlUserId: verified.user.id,
        name: verified.user.name || 'User',
        email: verified.user.email,
        role: verified.user.role,
        organizationId: requestedOrgId,
        allIds,
      };
      next();
    } catch (err: any) {
      next(new Error(err?.message || 'Socket auth failed'));
    }
  });

  io.on('connection', async (socket: AuthenticatedSocket) => {
    const ctx = socket.userCtx!;

    // Join organization room + personal user rooms (multi-device sync)
    socket.join(`org:${ctx.organizationId}`);
    ctx.allIds.forEach((id) => socket.join(`user:${id}`));

    registerSocketForUser(ctx, socket.id);

    // Run presence + queued delivery sweep asynchronously so socket.on(...) handlers attach synchronously on connect
    void (async () => {
      try {
        const presence = await upsertPresence(
          ctx.userId,
          ctx.sqlUserId,
          ctx.organizationId,
          true,
          'online'
        );
        await broadcastFilteredPresence(ctx, true, 'online', presence.lastSeen);

        const deliveredUpdates = await markUndeliveredMessagesForUser(
          ctx.allIds,
          ctx.name,
          ctx.organizationId
        );
        for (const upd of deliveredUpdates) {
          emitToUser(upd.senderId, 'message:status', upd);
          emitToConversation(upd.conversationId, 'message:status', upd);
          const meta = await CommConversationMeta.findByPk(upd.conversationId);
          if (meta) {
            const serializedConv = serializeConversationMeta(meta);
            io.to(`org:${ctx.organizationId}`).emit('conversation:update', serializedConv);
            if (serializedConv.participantIds?.length) {
              emitToUser(serializedConv.participantIds, 'conversation:update', serializedConv);
            }
            emitToConversation(upd.conversationId, 'conversation:update', serializedConv);
          }
        }
      } catch (err) {
        console.warn('Socket connect presence/delivery sweep warning:', err);
      }
    })();

    const canAccessConversation = async (conversationId: string): Promise<boolean> => {
      const cid = conversationId.trim();
      if (!cid) return false;
      const meta = await CommConversationMeta.findByPk(cid);
      if (meta) {
        if (meta.organizationId && meta.organizationId !== ctx.organizationId) return false;
        if (meta.type === 'dm') {
          const participants = safeJsonParse<string[]>(meta.participantIds, []);
          return participants.length === 0 || participants.some((p) => ctx.allIds.includes(String(p)));
        }
        return true;
      }
      if (cid.startsWith('ch_') || cid.startsWith('team_')) {
        if (cid.startsWith(`ch_${ctx.organizationId}_`) || cid.startsWith(`team_${ctx.organizationId}_`)) {
          return true;
        }
        if (/^(?:ch|team)_org_/.test(cid)) return false;
        return cid.includes(`_${ctx.organizationId}_`);
      }
      if (cid.startsWith('ai_')) {
        return cid.startsWith(`ai_${ctx.organizationId}_`) && ctx.allIds.some((id) => cid.endsWith(`_${id}`));
      }
      const parts = cid.split('_');
      return parts.some((p) => ctx.allIds.some((id) => id.toLowerCase() === p.toLowerCase()));
    };

    const hasSocketMessageAccess = (msg: CommMessage): boolean => {
      if (msg.organizationId && msg.organizationId !== ctx.organizationId) return false;
      if (msg.conversationType !== 'dm') return true;
      const participants = safeJsonParse<string[]>(msg.participantIds, []);
      return (
        ctx.allIds.includes(msg.senderId) ||
        Boolean(msg.recipientId && ctx.allIds.includes(msg.recipientId)) ||
        participants.some((p) => ctx.allIds.includes(String(p)))
      );
    };

    // Room subscriptions (strictly authorized by org & DM participation)
    socket.on('conversation:join', async (conversationId: string) => {
      if (typeof conversationId !== 'string' || !conversationId.trim()) return;
      const allowed = await canAccessConversation(conversationId);
      if (allowed) {
        socket.join(`conv:${conversationId.trim()}`);
      }
    });

    socket.on('conversation:leave', (conversationId: string) => {
      if (typeof conversationId === 'string' && conversationId.trim()) {
        socket.leave(`conv:${conversationId.trim()}`);
      }
    });

    // Heartbeat & foreground/background state
    socket.on('presence:heartbeat', async (payload?: { status?: string }) => {
      const nextStatus = payload?.status || 'online';
      const rec = await upsertPresence(
        ctx.userId,
        ctx.sqlUserId,
        ctx.organizationId,
        nextStatus !== 'offline',
        nextStatus
      );
      await broadcastFilteredPresence(ctx, nextStatus !== 'offline', nextStatus, rec.lastSeen);
    });

    socket.on('presence:state', async (payload: { status?: 'online' | 'away' | 'busy' | 'offline' }) => {
      const st = payload?.status || 'online';
      const rec = await upsertPresence(
        ctx.userId,
        ctx.sqlUserId,
        ctx.organizationId,
        st !== 'offline',
        st
      );
      await broadcastFilteredPresence(ctx, st !== 'offline', st, rec.lastSeen);
    });

    // Real-time send message with ack callback
    socket.on('message:send', async (payload: any, ack?: (resp: any) => void) => {
      try {
        const conversationId = String(payload?.conversationId || '').trim();
        if (!conversationId) {
          return ack?.({ ok: false, error: 'conversationId required' });
        }

        const allowed = await canAccessConversation(conversationId);
        if (!allowed) {
          return ack?.({ ok: false, error: 'Unauthorized conversation access' });
        }

        const participantIds: string[] = Array.isArray(payload?.participantIds)
          ? payload.participantIds.map(String)
          : [];

        // Enforce DM participation
        if (
          payload?.conversationType === 'dm' &&
          participantIds.length > 0 &&
          !participantIds.some((p) => ctx.allIds.includes(p))
        ) {
          return ack?.({ ok: false, error: 'Unauthorized conversation access' });
        }

        const result = await createAndPersistMessage({
          clientTempId: payload?.clientTempId ? String(payload.clientTempId) : undefined,
          conversationId,
          organizationId: ctx.organizationId,
          conversationType: payload?.conversationType || 'dm',
          senderId: ctx.userId,
          senderName: ctx.name,
          senderPhoto: payload?.senderPhoto || null,
          senderRole: ctx.role,
          senderIds: ctx.allIds,
          recipientId: payload?.recipientId ? String(payload.recipientId) : null,
          participantIds,
          content: String(payload?.content || ''),
          messageType: payload?.messageType || 'text',
          fileUrl: payload?.fileUrl || null,
          fileName: payload?.fileName || null,
          fileType: payload?.fileType || null,
          fileSize: payload?.fileSize ? Number(payload.fileSize) : null,
          replyTo: payload?.replyTo || null,
          forwardedFrom: payload?.forwardedFrom || null,
          title: payload?.title || undefined,
          isUserOnline: isUserConnected,
          resolveUserName: resolveConnectedUserName,
        });

        const serializedMsg = serializeCommMessage(result.message, ctx.allIds);
        const serializedConv = result.conversation
          ? serializeConversationMeta(result.conversation)
          : null;

        if (!result.deduped) {
          // Broadcast once per connected socket across conversation & user rooms
          const notifyIds = Array.from(
            new Set([
              ...participantIds,
              payload?.recipientId ? String(payload.recipientId) : '',
              ...ctx.allIds,
            ].filter(Boolean))
          );
          emitToConversationAndUsers(conversationId, notifyIds, 'message:new', serializedMsg);

          if (serializedConv) {
            if (payload?.conversationType !== 'dm') {
              emitToConversationAndUsers(
                conversationId,
                notifyIds,
                'conversation:update',
                serializedConv
              );
              io.to(`org:${ctx.organizationId}`).except(Array.from(new Set(notifyIds.map((id) => `user:${id}`)))).emit('conversation:update', serializedConv);
            } else {
              emitToUser(notifyIds, 'conversation:update', serializedConv);
            }
          }
        }

        ack?.({ ok: true, message: serializedMsg, conversation: serializedConv });
      } catch (err: any) {
        console.error('Socket message:send error:', err);
        ack?.({ ok: false, error: err?.message || 'Failed to send message' });
      }
    });

    // Explicit delivery acknowledgment when a recipient socket receives a message
    socket.on(
      'message:delivered',
      async (payload: { messageId?: string }, ack?: (resp: any) => void) => {
        try {
          const messageId = String(payload?.messageId || '');
          if (!messageId) return ack?.({ ok: false, error: 'messageId required' });

          const res = await markMessageDelivered(messageId, ctx.allIds, ctx.name);
          if (!res) {
            return ack?.({ ok: true, skipped: true });
          }

          if (res.conversation) {
            io.to(`org:${ctx.organizationId}`).emit('conversation:update', res.conversation);
            if (res.conversation.participantIds?.length) {
              emitToUser(res.conversation.participantIds, 'conversation:update', res.conversation);
            }
            emitToConversation(res.conversationId, 'conversation:update', res.conversation);
          }

          const statusPayload = {
            messageId: res.messageId,
            conversationId: res.conversationId,
            senderId: res.senderId,
            status: res.status,
            deliveredAt: res.deliveredAt,
            deliveredTo: res.deliveredTo,
          };
          emitToUser(res.senderId, 'message:status', statusPayload);
          emitToConversation(res.conversationId, 'message:status', statusPayload);
          ack?.({ ok: true, status: res.status });
        } catch (err: any) {
          console.warn('message:delivered ack warning:', err);
          ack?.({ ok: false, error: err?.message || 'Delivery ack failed' });
        }
      }
    );

    // Strict active-conversation read tracking
    socket.on('conversation:read', async (payload: { conversationId?: string }) => {
      try {
        const conversationId = String(payload?.conversationId || '').trim();
        if (!conversationId) return;
        const allowed = await canAccessConversation(conversationId);
        if (!allowed) return;

        const privacy = await getUserPrivacyPreferences(ctx.sqlUserId, ctx.email);
        const { updated, conversation, unreadCount, revision } = await markConversationMessagesRead(
          conversationId,
          ctx.allIds,
          ctx.name,
          privacy.readReceipts
        );

        for (const upd of updated) {
          emitToUser(upd.senderId, 'message:status', upd);
          emitToConversation(conversationId, 'message:status', upd);
        }
        if (conversation) {
          const notifyIds = Array.from(
            new Set([...(conversation.participantIds || []), ...ctx.allIds].filter(Boolean))
          );
          emitToUser(notifyIds, 'conversation:update', conversation);
          emitToConversation(conversationId, 'conversation:update', conversation);
        }
        emitToUser(ctx.allIds, 'conversation:unread:update', {
          conversationId,
          count: unreadCount,
          revision,
        });
      } catch (err) {
        console.warn('conversation:read warning:', err);
      }
    });

    // Typing / Recording audio / Sending attachment indicators (validated conversation membership)
    socket.on(
      'activity:update',
      async (payload: {
        conversationId?: string;
        activity?: 'typing' | 'recording' | 'uploading' | null;
        recipientId?: string;
      }) => {
        const conversationId = String(payload?.conversationId || '').trim();
        if (!conversationId) return;
        const allowed = await canAccessConversation(conversationId);
        if (!allowed) return;

        const timerKey = `${conversationId}:${ctx.userId}`;
        const existingTimer = activityExpiryTimers.get(timerKey);
        if (existingTimer) {
          clearTimeout(existingTimer);
          activityExpiryTimers.delete(timerKey);
        }

        const eventPayload = {
          conversationId,
          userId: ctx.userId,
          userName: ctx.name,
          activity: payload?.activity || null,
        };

        socket.to(`conv:${conversationId}`).emit('activity:update', eventPayload);
        if (payload?.recipientId) {
          socket.to(`user:${payload.recipientId}`).emit('activity:update', eventPayload);
        }

        if (payload?.activity) {
          const timeout = setTimeout(() => {
            activityExpiryTimers.delete(timerKey);
            const clearPayload = {
              conversationId,
              userId: ctx.userId,
              userName: ctx.name,
              activity: null,
            };
            io.to(`conv:${conversationId}`).emit('activity:update', clearPayload);
            if (payload?.recipientId) {
              io.to(`user:${payload.recipientId}`).emit('activity:update', clearPayload);
            }
          }, 7000);
          activityExpiryTimers.set(timerKey, timeout);
        }
      }
    );

    // Edit message (sender only, org-isolated, edit-window enforced)
    socket.on('message:edit', async (payload: { messageId?: string; content?: string }, ack?: (r: any) => void) => {
      try {
        const messageId = String(payload?.messageId || '');
        const cleanContent = sanitizeMessageText(payload?.content || '');
        if (!messageId || !cleanContent) {
          return ack?.({ ok: false, error: 'Invalid edit payload' });
        }
        const msg = await loadOrHydrateCommMessage(messageId);
        if (!msg || !hasSocketMessageAccess(msg) || !ctx.allIds.includes(msg.senderId)) {
          return ack?.({ ok: false, error: 'Unauthorized to edit this message' });
        }
        if (msg.isDeleted) {
          return ack?.({ ok: false, error: 'Deleted messages cannot be edited.' });
        }
        const editWindowMs = Number(process.env.MESSAGE_EDIT_WINDOW_MS || 15 * 60 * 1000);
        if (editWindowMs > 0 && Date.now() - new Date(msg.sentAt).getTime() > editWindowMs) {
          return ack?.({ ok: false, error: 'Edit window has expired for this message.' });
        }
        const now = new Date();
        await msg.update({ content: cleanContent, isEdited: true, editedAt: now });
        await mirrorMessagePatchToFirestore(msg.id, {
          content: cleanContent,
          text: cleanContent,
          isEdited: true,
          editedAt: now.toISOString(),
        });
        const serialized = serializeCommMessage(msg, ctx.allIds);
        emitToConversationAndUsers(
          msg.conversationId,
          safeJsonParse<string[]>(msg.participantIds, []),
          'message:updated',
          serialized
        );
        ack?.({ ok: true, message: serialized });
      } catch (err: any) {
        ack?.({ ok: false, error: err?.message || 'Edit failed' });
      }
    });

    // Delete message ('me' | 'everyone', org-isolated, retention-window enforced)
    socket.on(
      'message:delete',
      async (payload: { messageId?: string; mode?: 'me' | 'everyone' }, ack?: (r: any) => void) => {
        try {
          const messageId = String(payload?.messageId || '');
          const mode = payload?.mode === 'everyone' ? 'everyone' : 'me';
          const msg = await loadOrHydrateCommMessage(messageId);
          if (!msg || !hasSocketMessageAccess(msg)) {
            return ack?.({ ok: false, error: 'Message not found' });
          }

          if (mode === 'everyone') {
            const isOrgAdmin = String(ctx.role) === 'ROLE_ADMIN';
            if (!ctx.allIds.includes(msg.senderId) && !isOrgAdmin) {
              return ack?.({ ok: false, error: 'Only the sender or an administrator can delete for everyone' });
            }
            const deleteWindowMs = Number(process.env.MESSAGE_DELETE_WINDOW_MS || 24 * 60 * 60 * 1000);
            if (!isOrgAdmin && deleteWindowMs > 0 && Date.now() - new Date(msg.sentAt).getTime() > deleteWindowMs) {
              return ack?.({ ok: false, error: 'Delete-for-everyone retention window has expired.' });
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
            const serialized = serializeCommMessage(msg, ctx.allIds);
            emitToConversationAndUsers(
              msg.conversationId,
              safeJsonParse<string[]>(msg.participantIds, []),
              'message:updated',
              serialized
            );
            return ack?.({ ok: true, message: serialized });
          }

          const deletedFor = safeJsonParse<string[]>(msg.deletedFor, []);
          if (!deletedFor.some((id) => ctx.allIds.includes(String(id)))) {
            deletedFor.push(ctx.userId);
            await msg.update({ deletedFor: JSON.stringify(deletedFor) });
            await mirrorMessagePatchToFirestore(msg.id, { deletedFor });
          }
          emitToUser(ctx.allIds, 'message:deleted_for_me', {
            messageId: msg.id,
            conversationId: msg.conversationId,
          });
          ack?.({ ok: true });
        } catch (err: any) {
          ack?.({ ok: false, error: err?.message || 'Delete failed' });
        }
      }
    );

    // Toggle emoji reaction (org-isolated & participant-verified)
    socket.on('message:react', async (payload: { messageId?: string; emoji?: string }, ack?: (r: any) => void) => {
      try {
        const messageId = String(payload?.messageId || '');
        const emoji = String(payload?.emoji || '').trim();
        if (!messageId || !emoji || emoji.length > 16) return ack?.({ ok: false });

        const msg = await loadOrHydrateCommMessage(messageId);
        if (!msg || !hasSocketMessageAccess(msg) || msg.isDeleted) {
          return ack?.({ ok: false, error: 'Access denied' });
        }

        const reactions = safeJsonParse<Record<string, string[]>>(msg.reactions, {});
        const users = Array.isArray(reactions[emoji]) ? reactions[emoji] : [];
        const hasReacted = users.some((u) => ctx.allIds.includes(String(u)));
        const nextUsers = hasReacted
          ? users.filter((u) => !ctx.allIds.includes(String(u)))
          : [...users, ctx.userId];

        if (nextUsers.length === 0) {
          delete reactions[emoji];
        } else {
          reactions[emoji] = nextUsers;
        }
        await msg.update({ reactions: JSON.stringify(reactions) });
        await mirrorMessagePatchToFirestore(msg.id, { reactions });

        const serialized = serializeCommMessage(msg, ctx.allIds);
        emitToConversationAndUsers(
          msg.conversationId,
          safeJsonParse<string[]>(msg.participantIds, []),
          'message:updated',
          serialized
        );
        ack?.({ ok: true, message: serialized });
      } catch (err: any) {
        ack?.({ ok: false, error: err?.message });
      }
    });

    socket.on('disconnect', async () => {
      // Clear any active activity indicators owned by this user
      for (const [key, timer] of activityExpiryTimers.entries()) {
        if (key.endsWith(`:${ctx.userId}`)) {
          clearTimeout(timer);
          activityExpiryTimers.delete(key);
          const convId = key.slice(0, key.lastIndexOf(':'));
          io.to(`conv:${convId}`).emit('activity:update', {
            conversationId: convId,
            userId: ctx.userId,
            userName: ctx.name,
            activity: null,
          });
        }
      }

      const nowOffline = unregisterSocketForUser(ctx, socket.id);
      if (nowOffline) {
        const rec = await upsertPresence(
          ctx.userId,
          ctx.sqlUserId,
          ctx.organizationId,
          false,
          'offline'
        );
        await broadcastFilteredPresence(ctx, false, 'offline', rec.lastSeen);
      }
    });
  });

  // Heartbeat staleness sweep every 20s to prevent false online statuses on unexpected drops
  setInterval(async () => {
    try {
      const staleCutoff = new Date(Date.now() - 45000);
      const staleOnline = await UserPresence.findAll({
        where: {
          isOnline: true,
          lastHeartbeatAt: { [Op.lt]: staleCutoff },
        },
      });
      for (const rec of staleOnline) {
        if (!isUserConnected(rec.userId)) {
          await rec.update({ isOnline: false, status: 'offline' });
          io.to(`org:${rec.organizationId}`).emit('presence:update', {
            userId: rec.userId,
            allIds: [rec.userId, ...(rec.sqlUserId ? [String(rec.sqlUserId)] : [])],
            isOnline: false,
            status: 'offline',
            lastSeen: rec.lastSeen.toISOString(),
          });
        }
      }
    } catch (_err) {}
  }, 20000);

  return io;
}
