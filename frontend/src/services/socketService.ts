import { io, Socket } from 'socket.io-client';
import api from './api';

let socketInstance: Socket | null = null;
let currentAuthKey = '';

export function resolveSocketServerUrl(): string {
  if (typeof window !== 'undefined') {
    const custom = localStorage.getItem('custom_api_base_url');
    if (custom && custom.trim()) {
      const trimmed = custom.trim().replace(/\/+$/, '');
      const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(trimmed);
      if ((import.meta as any).env?.DEV || isLocal || trimmed.startsWith('https://')) {
        return trimmed;
      }
    }
    // In browser on localhost/127.0.0.1, route Socket.IO through Vite's /socket.io WS proxy
    if (
      (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') &&
      !(window as any).Capacitor?.isNativePlatform?.()
    ) {
      return window.location.origin;
    }
  }
  const envBase = (import.meta as any).env?.VITE_API_URL || (import.meta as any).env?.VITE_API_BASE_URL;
  if (envBase && String(envBase).trim()) {
    return String(envBase).trim().replace(/\/api\/?$/, '').replace(/\/+$/, '');
  }
  if (typeof window !== 'undefined') {
    return window.location.origin;
  }
  return 'http://localhost:8080';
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

  currentAuthKey = authKey;
  const url = resolveSocketServerUrl();
  socketInstance = io(url, {
    auth: { token, organizationId: organizationId || 'org_default' },
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 8000,
    timeout: 10000,
  });

  return socketInstance;
}

export function disconnectSocket(): void {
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

export async function markConversationReadRealtime(conversationId: string): Promise<void> {
  if (!conversationId || !isAppTabActive()) return;
  if (socketInstance?.connected) {
    socketInstance.emit('conversation:read', { conversationId });
  } else {
    try {
      await api.post(`/api/messages/conversations/${encodeURIComponent(conversationId)}/read`);
    } catch {}
  }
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
    return {
      ok: true,
      message: res.data?.message,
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
