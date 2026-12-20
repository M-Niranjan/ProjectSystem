import type { ChatMessage } from '../store/useCommunicationStore';

const STATUS_RANK: Record<string, number> = {
  failed: 0,
  pending: 1,
  sending: 1,
  sent: 2,
  delivered: 3,
  read: 4,
};

export function pickHigherMessageStatus(a?: string, b?: string): string {
  const sa = String(a || 'sent');
  const sb = String(b || 'sent');
  return (STATUS_RANK[sa] ?? 2) >= (STATUS_RANK[sb] ?? 2) ? sa : sb;
}

function mergeTwoMessages(existing: ChatMessage, incoming: ChatMessage): ChatMessage {
  const bestStatus = pickHigherMessageStatus(existing.status, incoming.status);
  const existingIsTemp = String(existing.id).startsWith('temp_');
  const incomingIsTemp = String(incoming.id).startsWith('temp_');

  // Prefer authoritative non-temp server ID over temporary client ID
  const canonicalId = !incomingIsTemp ? incoming.id : !existingIsTemp ? existing.id : incoming.id;
  const canonicalClientTempId =
    incoming.clientTempId ||
    existing.clientTempId ||
    (existingIsTemp ? String(existing.id) : incomingIsTemp ? String(incoming.id) : undefined);

  return {
    ...existing,
    ...incoming,
    id: canonicalId,
    messageId: !incomingIsTemp
      ? String(incoming.messageId || incoming.id)
      : existing.messageId || String(canonicalId),
    ...(canonicalClientTempId ? { clientTempId: canonicalClientTempId } : {}),
    status: bestStatus as ChatMessage['status'],
    isRead: bestStatus === 'read' || Boolean(existing.isRead) || Boolean(incoming.isRead),
    sentAt: incoming.sentAt || existing.sentAt || null,
    deliveredAt: incoming.deliveredAt || existing.deliveredAt || null,
    readAt: incoming.readAt || existing.readAt || null,
    deliveredTo:
      Array.isArray(incoming.deliveredTo) && incoming.deliveredTo.length > 0
        ? incoming.deliveredTo
        : existing.deliveredTo,
    readBy:
      Array.isArray(incoming.readBy) && incoming.readBy.length > 0
        ? incoming.readBy
        : existing.readBy,
  };
}

/**
 * Deterministically merges and deduplicates chat messages across optimistic UI,
 * REST API responses, Socket.IO events, Firestore snapshots, and local cache.
 * Guarantees at most one entry per canonical server ID or clientTempId.
 */
export function mergeMessages(
  existing: ChatMessage[],
  incoming: ChatMessage[],
  conversationId?: string | null
): ChatMessage[] {
  const byId = new Map<string, ChatMessage>();
  const clientTempToCanonicalId = new Map<string, string>();

  const upsert = (raw: ChatMessage | null | undefined) => {
    if (!raw || raw.id === undefined || raw.id === null) return;
    if (conversationId && raw.conversationId && String(raw.conversationId) !== String(conversationId)) {
      return;
    }

    const rawId = String(raw.id);
    const rawTempId = raw.clientTempId
      ? String(raw.clientTempId)
      : rawId.startsWith('temp_')
        ? rawId
        : '';

    // Locate any existing entry matching either canonical ID or clientTempId
    let matchedKey: string | undefined;
    if (byId.has(rawId)) {
      matchedKey = rawId;
    } else if (rawTempId && clientTempToCanonicalId.has(rawTempId)) {
      matchedKey = clientTempToCanonicalId.get(rawTempId);
    } else if (rawTempId && byId.has(rawTempId)) {
      matchedKey = rawTempId;
    }

    // If a server message arrives while BOTH a temp entry and server entry somehow exist, collapse both
    if (matchedKey && rawTempId && byId.has(rawTempId) && matchedKey !== rawTempId) {
      const tempEntry = byId.get(rawTempId)!;
      byId.delete(rawTempId);
      const existingCanonical = byId.get(matchedKey)!;
      byId.set(matchedKey, mergeTwoMessages(tempEntry, existingCanonical));
    }

    const previous = matchedKey ? byId.get(matchedKey) : undefined;
    const merged = previous ? mergeTwoMessages(previous, raw) : { ...raw };
    const nextKey = String(merged.id);

    if (matchedKey && matchedKey !== nextKey) {
      byId.delete(matchedKey);
    }

    byId.set(nextKey, merged);

    const effectiveTempId = merged.clientTempId
      ? String(merged.clientTempId)
      : rawTempId || (nextKey.startsWith('temp_') ? nextKey : '');
    if (effectiveTempId) {
      clientTempToCanonicalId.set(effectiveTempId, nextKey);
    }
  };

  for (const item of existing) upsert(item);
  for (const item of incoming) upsert(item);

  return Array.from(byId.values()).sort((a, b) => {
    const tA = new Date(a.createdAt || a.sentAt || 0).getTime();
    const tB = new Date(b.createdAt || b.sentAt || 0).getTime();
    if (tA !== tB) return tA - tB;
    return String(a.id).localeCompare(String(b.id));
  });
}
