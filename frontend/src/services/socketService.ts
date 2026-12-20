import { io, Socket } from 'socket.io-client';
import api from './api';
import { SOCKET_BASE_URL } from '../config/network';
import { isNativeCapacitor, resolveSocketUrl, validateApiConfiguration } from './networkConfig';

let socketInstance: Socket | null = null;
let currentAuthKey = '';
let onlineListenerAttached = false;

export function resolveSocketServerUrl(): string {
  return isNativeCapacitor() ? resolveSocketUrl() : SOCKET_BASE_URL;
}

export function getSocket(): Socket | null {
  return socketInstance;
}

export function connectSocket(token: string, organizationId: string): Socket | null {
  if (!token) return null;
  const authKey = `${token.slice(-16)}:${organizationId}`;
  if (socketInstance && currentAuthKey === authKey) {
    if (!socketInstance.connected) {
      socketInstance.connect();
    }
    return socketInstance;
  }

  if (socketInstance) {
    socketInstance.removeAllListeners();
    socketInstance.disconnect();
    socketInstance = null;
  }

  const configCheck = validateApiConfiguration();
  if (!configCheck.valid) {
    console.warn('[SocketIO] Skipped connection due to invalid API configuration:', configCheck.reason);
    return null;
  }

  const isVercelDeployment =
    typeof window !== 'undefined' &&
    !import.meta.env.DEV &&
    !isNativeCapacitor() &&
    /\.vercel\.app$/i.test(window.location.hostname) &&
    !import.meta.env.VITE_SOCKET_URL;

  if (isVercelDeployment) {
    return null;
  }

  currentAuthKey = authKey;
  const url = resolveSocketServerUrl();
  socketInstance = io(url, {
    autoConnect: false,
    auth: { token, organizationId: organizationId || 'org_default' },
    transports: ['polling', 'websocket'],
    reconnection: true,
    reconnectionAttempts: 8,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 15000,
    randomizationFactor: 0.5,
    timeout: 15000,
  });
  socketInstance.connect();

  if (typeof window !== 'undefined' && !onlineListenerAttached) {
    onlineListenerAttached = true;
    window.addEventListener('online', () => {
      if (socketInstance && !socketInstance.connected) {
        socketInstance.connect();
      }
    });
  }

  return socketInstance;
}

export function disconnectSocket(): void {
  deliveredAckedIds.clear();
  inFlightReadAcks.clear();
  completedReadAcks.clear();
  if (socketInstance) {
    socketInstance.removeAllListeners();
    socketInstance.disconnect();
    socketInstance = null;
    currentAuthKey = '';
  }
}

export function joinConversationRoom(conversationId: string | null | undefined): void {
  if (socketInstance?.connected && conversationId) {
    socketInstance.emit('conversation:join', conversationId);
  }
}

export function leaveConversationRoom(conversationId: string | null | undefined): void {
  if (socketInstance?.connected && conversationId) {
    socketInstance.emit('conversation:leave', conversationId);
  }
}

export function emitActivity(
  conversationId: string | null | undefined,
  activity: 'typing' | 'recording' | 'uploading' | null,
  recipientId?: string
): void {
  if (socketInstance?.connected && conversationId) {
    socketInstance.emit('activity:update', { conversationId, activity, recipientId });
  }
}

export function isAppTabActive(): boolean {
  if (typeof document === 'undefined') return true;
  return document.visibilityState === 'visible';
}

export interface ReadAcknowledgement {
  conversationId: string;
  unreadCount: number;
  revision: number;
  lastReadSequence: number;
}

export async function markConversationAsRead(
  conversationId: string,
  lastReadMessageId?: string
): Promise<ReadAcknowledgement> {
  if (!conversationId) {
    throw new Error('Invalid read acknowledgement');
  }
  const response = await api.post<ReadAcknowledgement>(
    `/api/messages/conversations/${encodeURIComponent(conversationId)}/read`,
    lastReadMessageId ? { lastReadMessageId } : {}
  );
  return response.data;
}

const inFlightReadAcks = new Map<string, Promise<ReadAcknowledgement | null>>();
const completedReadAcks = new Map<string, ReadAcknowledgement>();

export function invalidateReadAckCache(conversationId?: string): void {
  if (!conversationId) {
    completedReadAcks.clear();
    return;
  }
  const prefix = `${String(conversationId).trim()}::`;
  for (const key of completedReadAcks.keys()) {
    if (key.startsWith(prefix)) {
      completedReadAcks.delete(key);
    }
  }
}

export async function markConversationReadRealtime(
  conversationId: string,
  lastReadMessageId?: string
): Promise<ReadAcknowledgement | null> {
  const cleanConvId = String(conversationId || '').trim();
  const cleanMsgId = String(lastReadMessageId || '').trim();
  if (!cleanConvId || !cleanMsgId || cleanMsgId.startsWith('temp_') || !isAppTabActive()) {
    return null;
  }

  const dedupKey = `${cleanConvId}::${cleanMsgId}`;
  const cached = completedReadAcks.get(dedupKey);
  if (cached) {
    return cached;
  }

  const existingInFlight = inFlightReadAcks.get(dedupKey);
  if (existingInFlight) {
    return existingInFlight;
  }

  const reqPromise = (async () => {
    try {
      const ack = await markConversationAsRead(cleanConvId, cleanMsgId);
      if (completedReadAcks.size > 500) {
        const oldest = completedReadAcks.keys().next().value;
        if (oldest !== undefined) completedReadAcks.delete(oldest);
      }
      completedReadAcks.set(dedupKey, ack);
      return ack;
    } catch {
      return null;
    } finally {
      inFlightReadAcks.delete(dedupKey);
    }
  })();

  inFlightReadAcks.set(dedupKey, reqPromise);
  return reqPromise;
}

const deliveredAckedIds = new Set<string>();

/**
 * Confirms to the backend that the recipient's device actually received the message(s).
 * Uses Socket.IO with ack callback and automatically falls back to REST POST /api/messages/delivered.
 */
export async function acknowledgeMessageDelivered(messageIds: string | string[]): Promise<void> {
  const ids = (Array.isArray(messageIds) ? messageIds : [messageIds])
    .map((id) => String(id || '').trim())
    .filter((id) => id && !id.startsWith('temp_') && !deliveredAckedIds.has(id));

  if (ids.length === 0) return;
  ids.forEach((id) => deliveredAckedIds.add(id));

  const fallbackHttp = async (pendingIds: string[]) => {
    try {
      await api.post('/api/messages/delivered', { messageIds: pendingIds });
    } catch {
      // Allow future retry if both socket and HTTP fail
      pendingIds.forEach((id) => deliveredAckedIds.delete(id));
    }
  };

  if (socketInstance?.connected) {
    const failedIds: string[] = [];
    await Promise.all(
      ids.map(
        (messageId) =>
          new Promise<void>((resolve) => {
            const timer = setTimeout(() => {
              failedIds.push(messageId);
              resolve();
            }, 2500);
            socketInstance!.emit('message:delivered', { messageId }, (resp: any) => {
              clearTimeout(timer);
              if (!resp?.ok) failedIds.push(messageId);
              resolve();
            });
          })
      )
    );
    if (failedIds.length > 0) {
      await fallbackHttp(failedIds);
    }
    return;
  }

  await fallbackHttp(ids);
}

export interface SendRealtimePayload {
  clientTempId: string;
  conversationId: string;
  conversationType: 'dm' | 'channel' | 'team' | string;
  recipientId?: string | null;
  participantIds: string[];
  content: string;
  messageType?: string;
  fileUrl?: string | null;
  fileName?: string | null;
  fileType?: string | null;
  fileSize?: number | null;
  replyTo?: { id: string | number; senderName: string; content: string } | null;
  forwardedFrom?: { messageId: string; senderName: string } | null;
  title?: string;
  senderPhoto?: string | null;
}

export async function sendRealtimeMessage(
  payload: SendRealtimePayload
): Promise<{ ok: boolean; message?: any; conversation?: any; error?: string }> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { ok: false, error: 'offline' };
  }

  if (socketInstance?.connected) {
    try {
      const ack = await new Promise<any>((resolve) => {
        const timer = setTimeout(() => resolve(null), 4000);
        socketInstance!.emit('message:send', payload, (resp: any) => {
          clearTimeout(timer);
          resolve(resp);
        });
      });
      if (ack?.ok) return ack;
    } catch {}
  }

  try {
    const res = await api.post('/api/messages/send', payload);
    const message = res.data?.message;
    if (
      !message ||
      typeof message.id !== 'string' ||
      !message.id.trim() ||
      !message.conversationId
    ) {
      return {
        ok: false,
        error: 'Invalid server acknowledgement',
      };
    }
    return {
      ok: true,
      message,
      conversation: res.data?.conversation,
    };
  } catch (err: any) {
    return {
      ok: false,
      error: err?.response?.data?.message || err?.message || 'network_error',
    };
  }
}

// Offline outbox queue helpers (scoped strictly by orgId + userId)
const getOutboxKey = (orgId: string, userId?: string) =>
  `pms_comm_outbox_${orgId || 'org_default'}_${userId || 'anon'}`;

export function getOutboxQueue(orgId: string, userId?: string): SendRealtimePayload[] {
  try {
    const raw = localStorage.getItem(getOutboxKey(orgId, userId));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function enqueueOutboxMessage(orgId: string, payload: SendRealtimePayload, userId?: string): void {
  try {
    const queue = getOutboxQueue(orgId, userId);
    if (!queue.some((q) => q.clientTempId === payload.clientTempId)) {
      queue.push(payload);
      localStorage.setItem(getOutboxKey(orgId, userId), JSON.stringify(queue));
    }
  } catch {}
}

export function removeOutboxMessage(orgId: string, clientTempId: string, userId?: string): void {
  try {
    const next = getOutboxQueue(orgId, userId).filter((q) => q.clientTempId !== clientTempId);
    localStorage.setItem(getOutboxKey(orgId, userId), JSON.stringify(next));
  } catch {}
}

export function clearScopedCommunicationCaches(): void {
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && (k.startsWith('pms_chat_cache_') || k.startsWith('pms_conv_meta_') || k.startsWith('pms_comm_outbox_'))) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach((k) => localStorage.removeItem(k));
  } catch {}
}

export function formatLastSeen(lastSeen: any, isOnline?: boolean): string {
  if (isOnline) return 'Online';
  if (!lastSeen) return 'Offline';

  let date: Date | null = null;
  if (lastSeen instanceof Date) {
    date = lastSeen;
  } else if (typeof lastSeen?.toDate === 'function') {
    date = lastSeen.toDate();
  } else if (typeof lastSeen?.seconds === 'number') {
    date = new Date(lastSeen.seconds * 1000);
  } else {
    const parsed = new Date(lastSeen);
    if (!isNaN(parsed.getTime())) date = parsed;
  }

  if (!date) return 'Offline';

  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  if (diffMs < 60000) return 'Last seen just now';

  const diffMins = Math.floor(diffMs / 60000);
  if (diffMins < 60) {
    return `Last seen ${diffMins} minute${diffMins === 1 ? '' : 's'} ago`;
  }

  const timeStr = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const isToday =
    date.getDate() === now.getDate() &&
    date.getMonth() === now.getMonth() &&
    date.getFullYear() === now.getFullYear();
  if (isToday) {
    return `Last seen today at ${timeStr}`;
  }

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    date.getDate() === yesterday.getDate() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getFullYear() === yesterday.getFullYear();
  if (isYesterday) {
    return `Last seen yesterday at ${timeStr}`;
  }

  const dateStr = date.toLocaleDateString([], { day: 'numeric', month: 'short' });
  return `Last seen ${dateStr} at ${timeStr}`;
}
