import React, { useEffect, useState } from 'react';
import { X, Check, CheckCheck, Clock, AlertCircle, Users } from 'lucide-react';
import { ChatMessage, ContactItem } from '../../store/useCommunicationStore';
import api from '../../services/api';
import MessageStatus from './MessageStatus';

interface ReceiptEntry {
  userId: string;
  name?: string;
  at: string;
}

interface MessageInfoModalProps {
  message: ChatMessage | null;
  isGroup: boolean;
  contacts: ContactItem[];
  onClose: () => void;
}

function formatExactTimestamp(val: any): string {
  if (!val) return 'Pending';
  let d: Date | null = null;
  if (typeof val?.toDate === 'function') d = val.toDate();
  else if (typeof val?.seconds === 'number') d = new Date(val.seconds * 1000);
  else {
    const parsed = new Date(val);
    if (!isNaN(parsed.getTime())) d = parsed;
  }
  if (!d) return 'Pending';
  return d.toLocaleString([], {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function normalizeEntries(raw: any[] | undefined, contacts: ContactItem[]): ReceiptEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item): ReceiptEntry | null => {
      if (typeof item === 'string') {
        const c = contacts.find((m) => String(m.uid || m.id) === item || String(m.id) === item);
        return { userId: item, name: c?.name || 'Member', at: '' };
      }
      if (item && typeof item === 'object') {
        const uid = String(item.userId || item.id || '');
        const c = contacts.find((m) => String(m.uid || m.id) === uid || String(m.id) === uid);
        return { userId: uid, name: String(item.name || c?.name || 'Member'), at: String(item.at || '') };
      }
      return null;
    })
    .filter((x): x is ReceiptEntry => Boolean(x && x.userId));
}

export default function MessageInfoModal({
  message,
  isGroup,
  contacts,
  onClose,
}: MessageInfoModalProps) {
  const [serverInfo, setServerInfo] = useState<any>(null);

  useEffect(() => {
    if (!message) return;
    setServerInfo(null);
    const idStr = String(message.id || '');
    if (idStr && !idStr.startsWith('temp_')) {
      api
        .get(`/api/messages/${encodeURIComponent(idStr)}/info`)
        .then((res) => {
          if (res.data) setServerInfo(res.data);
        })
        .catch(() => {});
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [message, onClose]);

  if (!message) return null;

  const effectiveStatus = serverInfo?.status || message.status || 'sent';
  const sentAt = serverInfo?.sentAt || message.sentAt || message.createdAt;
  const deliveredAt = serverInfo?.deliveredAt || message.deliveredAt;
  const readAt = serverInfo?.readAt || message.readAt;

  const deliveredEntries = normalizeEntries(
    serverInfo?.deliveredTo || (message.deliveredTo as any[]),
    contacts
  ).filter((e) => e.userId !== String(message.senderId || message.sender?.id));

  const readEntries = normalizeEntries(
    serverInfo?.readBy || (message.readBy as any[]),
    contacts
  ).filter((e) => e.userId !== String(message.senderId || message.sender?.id));

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Message Info"
        className="w-full max-w-md rounded-2xl bg-[var(--bg-card)] border border-[var(--border-color)] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[var(--border-color)] flex items-center justify-between">
          <h3 className="text-sm font-bold text-[var(--text-primary)]">Message Info</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Message Info"
            className="w-8 h-8 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Message Preview Bubble */}
        <div className="p-4 bg-[var(--bg-secondary)] border-b border-[var(--border-color)]">
          <div className="p-3 rounded-xl bg-[var(--accent-light)] border border-[var(--accent-primary)]/20 text-xs text-[var(--text-primary)] space-y-1.5">
            <p className="break-words leading-relaxed">
              {message.isDeleted ? 'This message was deleted' : message.content || message.fileName || 'Attachment'}
            </p>
            <div className="flex items-center justify-end gap-1.5 text-[10px] text-[var(--text-muted)]">
              <span>{formatExactTimestamp(sentAt)}</span>
              <MessageStatus status={effectiveStatus} isRead={effectiveStatus === 'read'} isMe={true} />
            </div>
          </div>
        </div>

        {/* Receipt Timeline */}
        <div className="p-5 space-y-4 max-h-[60vh] overflow-y-auto">
          <div className="flex items-center justify-between text-xs py-1.5 px-3 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-color)]">
            <span className="text-[var(--text-secondary)] font-medium">Current Status</span>
            <span className="font-semibold capitalize text-[var(--text-primary)] flex items-center gap-1.5">
              {effectiveStatus === 'pending' || effectiveStatus === 'sending' ? (
                <Clock className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              ) : effectiveStatus === 'failed' ? (
                <AlertCircle className="w-3.5 h-3.5 text-rose-500" />
              ) : effectiveStatus === 'read' ? (
                <CheckCheck className="w-3.5 h-3.5 text-[#53bdeb]" />
              ) : effectiveStatus === 'delivered' ? (
                <CheckCheck className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              ) : (
                <Check className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              )}
              <span>{effectiveStatus}</span>
            </span>
          </div>

          {!isGroup ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-2 text-[var(--text-secondary)] font-medium">
                  <Check className="w-4 h-4 text-[var(--text-muted)]" />
                  Sent
                </span>
                <span className="text-[var(--text-primary)] font-medium">
                  {formatExactTimestamp(sentAt)}
                </span>
              </div>

              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-2 text-[var(--text-secondary)] font-medium">
                  <CheckCheck className="w-4 h-4 text-[var(--text-muted)]" />
                  Delivered
                </span>
                <span className="text-[var(--text-primary)] font-medium">
                  {deliveredAt ? formatExactTimestamp(deliveredAt) : 'Not delivered yet'}
                </span>
              </div>

              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-2 text-[var(--text-secondary)] font-medium">
                  <CheckCheck className="w-4 h-4 text-[#53bdeb]" />
                  Read
                </span>
                <span className="text-[var(--text-primary)] font-medium">
                  {readAt ? formatExactTimestamp(readAt) : 'Not read yet'}
                </span>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div>
                <h4 className="text-[11px] font-bold uppercase tracking-wider text-[#53bdeb] flex items-center gap-1.5 mb-2">
                  <CheckCheck className="w-3.5 h-3.5" />
                  Read by ({readEntries.length})
                </h4>
                {readEntries.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)] italic">No members have read this message yet.</p>
                ) : (
                  <div className="space-y-2">
                    {readEntries.map((entry) => (
                      <div key={entry.userId} className="flex items-center justify-between text-xs">
                        <span className="font-medium text-[var(--text-primary)] flex items-center gap-1.5">
                          <Users className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                          {entry.name || entry.userId}
                        </span>
                        <span className="text-[11px] text-[var(--text-muted)]">
                          {entry.at ? formatExactTimestamp(entry.at) : 'Read'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="border-t border-[var(--border-color)] pt-3">
                <h4 className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)] flex items-center gap-1.5 mb-2">
                  <CheckCheck className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                  Delivered to ({deliveredEntries.length})
                </h4>
                {deliveredEntries.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)] italic">Pending delivery to group members.</p>
                ) : (
                  <div className="space-y-2">
                    {deliveredEntries.map((entry) => (
                      <div key={entry.userId} className="flex items-center justify-between text-xs">
                        <span className="font-medium text-[var(--text-primary)] flex items-center gap-1.5">
                          <Users className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                          {entry.name || entry.userId}
                        </span>
                        <span className="text-[11px] text-[var(--text-muted)]">
                          {entry.at ? formatExactTimestamp(entry.at) : 'Delivered'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
