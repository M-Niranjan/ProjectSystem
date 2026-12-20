import React, { useState, useEffect } from 'react';
import {
  X,
  Hash,
  Users,
  Lock,
  FileText,
  Paperclip,
  Download,
  Pin,
  Bell,
  BellOff,
  Shield,
  Search,
  ExternalLink,
  Info,
  Link2,
  Trash2,
  Eye,
  CheckCircle2,
  Star
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { resolveAvatar } from '../../services/avatar';
import {
  ChannelItem,
  ContactItem,
  ChatMessage,
  useCommunicationStore
} from '../../store/useCommunicationStore';
import { formatRoleName } from '../../services/authRoles';

interface DetailsPanelProps {
  isOpen: boolean;
  onClose: () => void;
  activeTab: 'channels' | 'dms';
  channel?: ChannelItem | any | null;
  contact?: ContactItem | any | null;
  members: ContactItem[];
  messages: ChatMessage[];
  convKey: string;
  initialSection?: 'overview' | 'members' | 'files' | 'links' | 'starred';
  onOpenPdf?: (doc: { url: string; fileName: string; fileSize?: string; uploadedBy?: string }) => void;
  onClearChat?: () => void;
  onToggleMute?: () => void;
  onJumpToMessage?: (msgId: string | number) => void;
  onToggleStarMessage?: (msg: ChatMessage) => void;
}

export default function ConversationDetailsPanel({
  isOpen,
  onClose,
  activeTab,
  channel,
  contact,
  members,
  messages,
  convKey,
  initialSection = 'overview',
  onOpenPdf,
  onClearChat,
  onToggleMute,
  onJumpToMessage,
  onToggleStarMessage,
}: DetailsPanelProps) {
  const [activeSection, setActiveSection] = useState<'overview' | 'members' | 'files' | 'links' | 'starred'>(initialSection);
  const [memberSearch, setMemberSearch] = useState('');
  const [starredSearch, setStarredSearch] = useState('');
  const [showClearConfirm, setShowClearConfirm] = useState(false);

  useEffect(() => {
    if (isOpen && initialSection) {
      setActiveSection(initialSection);
    }
  }, [isOpen, initialSection]);

  const {
    mutedConversations,
    toggleMuteConversation,
  } = useCommunicationStore();

  if (!isOpen) return null;

  const isMuted = mutedConversations.has(convKey);

  // Extract shared files from message thread
  const sharedFiles = messages.filter((m) => m.fileName || m.fileUrl);

  // Extract shared links from message thread
  const urlRegex = /(https?:\/\/[^\s]+)/g;
  const sharedLinks: { url: string; text: string; sender: string; time: string }[] = [];
  messages.forEach((m) => {
    const matches = (m.content || '').match(urlRegex);
    if (matches) {
      matches.forEach((url) => {
        sharedLinks.push({
          url,
          text: m.content,
          sender: m.sender?.name || 'Unknown Sender',
          time: m.createdAt,
        });
      });
    }
  });

  const filteredMembers = members.filter((m) =>
    m.name.toLowerCase().includes(memberSearch.toLowerCase()) ||
    m.role.toLowerCase().includes(memberSearch.toLowerCase()) ||
    m.email.toLowerCase().includes(memberSearch.toLowerCase())
  );

  return (
    <motion.aside
      initial={{ x: 340, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      exit={{ x: 340, opacity: 0 }}
      transition={{ duration: 0.2, ease: 'easeOut' }}
      className="w-full sm:w-80 md:w-88 border-l border-[var(--border-color)] bg-[var(--bg-card)] flex flex-col justify-between flex-shrink-0 z-30 text-[var(--text-primary)] shadow-2xl h-full select-none"
    >
      <div className="flex flex-col h-full overflow-hidden">
        {/* Header */}
        <div className="h-15 px-4 border-b border-[var(--border-color)] bg-[var(--bg-elevated)] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2 font-bold text-sm text-[var(--text-primary)]">
            <Info className="w-4 h-4 text-blue-400" />
            <span>{activeTab === 'channels' ? 'Channel Info' : 'Contact Details'}</span>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-active-nav)] transition-colors cursor-pointer"
            title="Close details"
          >
            <X className="w-4.5 h-4.5" />
          </button>
        </div>

        {/* Conversation Banner */}
        <div className="p-4 border-b border-[var(--border-color)] bg-[var(--bg-elevated)] text-center space-y-3 shrink-0">
          {activeTab === 'channels' ? (
            <div className="flex flex-col items-center">
              <div className="w-16 h-16 rounded-full bg-[var(--bg-card)] border border-blue-500/30 text-blue-400 flex items-center justify-center mb-2 shadow-sm">
                {channel?.isPrivate ? <Lock className="w-8 h-8 text-amber-400" /> : <Hash className="w-8 h-8" />}
              </div>
              <h3 className="text-base font-bold text-[var(--text-primary)] tracking-tight">#{channel?.name || 'channel'}</h3>
              <p className="text-xs text-[var(--text-muted)] mt-1 line-clamp-2 px-2">
                {channel?.description || 'Project workspace channel for organizational tasks.'}
              </p>
            </div>
          ) : (
            <div className="flex flex-col items-center">
              <div className="relative mb-2">
                <img
                  src={resolveAvatar(contact?.profilePhoto, contact?.name || 'Teammate', (contact as any)?.gender)}
                  alt="avatar"
                  className="w-16 h-16 rounded-full object-cover ring-2 ring-blue-500/40 shadow-md"
                />
                <span
                  className={`absolute bottom-0 right-0 w-3.5 h-3.5 rounded-full border-2 border-[var(--bg-card)] ${
                    contact?.status === 'busy'
                      ? 'bg-rose-500'
                      : contact?.status === 'away'
                      ? 'bg-amber-400'
                      : contact?.isOnline
                      ? 'bg-emerald-500'
                      : 'bg-[var(--text-muted)]'
                  }`}
                />
              </div>
              <h3 className="text-base font-bold text-[var(--text-primary)] tracking-tight">{contact?.name || 'Teammate'}</h3>
              <p className="text-xs font-semibold text-blue-400 uppercase tracking-wider mt-0.5">
                {formatRoleName(contact?.role, 'title') || 'Workspace Member'}
              </p>
              <p className="text-xs text-[var(--text-muted)]">{contact?.email || ''}</p>
            </div>
          )}

          {/* Quick Action Toggles */}
          <div className="flex items-center justify-center gap-2 pt-1">
            <button
              onClick={() => (onToggleMute ? onToggleMute() : toggleMuteConversation(convKey))}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                isMuted
                  ? 'bg-rose-500/20 border-rose-500/30 text-rose-400'
                  : 'bg-[var(--bg-elevated)] border-[var(--border-color)] text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
              }`}
            >
              {isMuted ? <BellOff className="w-3.5 h-3.5 text-rose-400" /> : <Bell className="w-3.5 h-3.5" />}
              <span>{isMuted ? 'Muted' : 'Mute'}</span>
            </button>
            {onClearChat && (
              <button
                onClick={onClearChat}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-rose-400 hover:border-rose-500/30 transition-all cursor-pointer text-xs font-bold"
                title="Clear Chat"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear</span>
              </button>
            )}
          </div>
        </div>

        {/* Section Navigation Tabs */}
        <div className="grid grid-cols-5 p-1.5 bg-[var(--bg-elevated)] border-b border-[var(--border-color)] text-[11px] font-bold shrink-0">
          <button
            onClick={() => setActiveSection('overview')}
            className={`py-1 rounded-lg transition-colors cursor-pointer ${
              activeSection === 'overview'
                ? 'bg-[var(--bg-card)] text-blue-400 shadow-xs font-bold'
                : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
            }`}
          >
            Info
          </button>
          <button
            onClick={() => setActiveSection('members')}
            className={`py-1 rounded-lg transition-colors cursor-pointer ${
              activeSection === 'members'
                ? 'bg-[var(--bg-card)] text-blue-400 shadow-xs font-bold'
                : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
            }`}
          >
            Members
          </button>
          <button
            onClick={() => setActiveSection('files')}
            className={`py-1 rounded-lg transition-colors cursor-pointer ${
              activeSection === 'files'
                ? 'bg-[var(--bg-card)] text-blue-400 shadow-xs font-bold'
                : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
            }`}
          >
            Docs ({sharedFiles.length})
          </button>
          <button
            onClick={() => setActiveSection('links')}
            className={`py-1 rounded-lg transition-colors cursor-pointer ${
              activeSection === 'links'
                ? 'bg-[var(--bg-card)] text-blue-400 shadow-xs font-bold'
                : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
            }`}
          >
            Links ({sharedLinks.length})
          </button>
          <button
            onClick={() => setActiveSection('starred')}
            className={`py-1 rounded-lg transition-colors cursor-pointer ${
              activeSection === 'starred'
                ? 'bg-[var(--bg-card)] text-amber-400 shadow-xs font-bold'
                : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
            }`}
          >
            Starred
          </button>
        </div>

        {/* Scrollable Tab Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 custom-scroll-area">
          {/* 1. Overview */}
          {activeSection === 'overview' && (
            <div className="space-y-4 text-xs">
              <div className="p-3 bg-[var(--bg-elevated)] border border-[var(--border-color)] rounded-xl space-y-2">
                <div className="flex justify-between items-center text-[var(--text-muted)] text-[11px] font-bold">
                  <span>Topic / Purpose</span>
                  <span className="text-blue-400 font-semibold">Encrypted</span>
                </div>
                <p className="text-[var(--text-secondary)] leading-relaxed">
                  {activeTab === 'channels'
                    ? channel?.description || 'Official project collaboration thread for workspace team members.'
                    : `Encrypted direct messaging channel with ${contact?.name || 'teammate'}.`}
                </p>
              </div>

              {activeTab === 'dms' && contact && (
                <div className="p-3 bg-[var(--bg-elevated)] border border-[var(--border-color)] rounded-xl space-y-2">
                  <div className="flex justify-between py-1 border-b border-[var(--border-color)]">
                    <span className="text-[var(--text-muted)]">Department</span>
                    <span className="font-bold text-[var(--text-secondary)]">{contact.department || 'Engineering'}</span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-[var(--border-color)]">
                    <span className="text-[var(--text-muted)]">Designation</span>
                    <span className="font-bold text-[var(--text-secondary)]">{contact.designation || 'Team Member'}</span>
                  </div>
                  <div className="flex justify-between py-1">
                    <span className="text-[var(--text-muted)]">Online Status</span>
                    <span className={`font-bold capitalize flex items-center gap-1.5 ${
                      contact.status === 'busy'
                        ? 'text-rose-400'
                        : contact.status === 'away'
                        ? 'text-amber-400'
                        : contact.isOnline
                        ? 'text-blue-400 font-semibold'
                        : 'text-[var(--text-muted)]'
                    }`}>
                      <span className={`w-2 h-2 rounded-full ${
                        contact.status === 'busy'
                          ? 'bg-rose-500'
                          : contact.status === 'away'
                          ? 'bg-amber-400'
                          : contact.isOnline ? 'bg-emerald-500'
                          : 'bg-[var(--text-muted)]'
                      }`} />
                      {contact.status === 'busy'
                        ? 'Busy'
                        : contact.status === 'away'
                        ? 'Away'
                        : contact.isOnline
                        ? 'Online now'
                        : 'Offline'}
                    </span>
                  </div>
                </div>
              )}

              <div className="p-3 bg-blue-950/40 border border-blue-500/30 rounded-xl flex items-start gap-2.5 text-blue-300">
                <Shield className="w-4 h-4 shrink-0 mt-0.5" />
                <p className="text-[11px] font-medium leading-relaxed">
                  End-to-end multi-tenant isolation. All messages and documents are protected by organization role boundaries.
                </p>
              </div>
            </div>
          )}

          {/* 2. Members */}
          {activeSection === 'members' && (
            <div className="space-y-3">
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-[var(--text-muted)]" />
                <input
                  type="text"
                  placeholder="Search members..."
                  value={memberSearch}
                  onChange={(e) => setMemberSearch(e.target.value)}
                  className="w-full pl-8 pr-3 py-1.5 bg-[var(--bg-elevated)] border border-[var(--border-color)] rounded-xl text-xs text-[var(--text-secondary)] outline-none focus:border-blue-500/50 transition-all placeholder:text-[var(--text-muted)]"
                />
              </div>

              <div className="space-y-1.5">
                {filteredMembers.map((m) => {
                  const isOnline = Boolean(m.isOnline);
                  const memberStatus = m.status || (isOnline ? 'online' : 'offline');
                  return (
                    <div
                      key={m.id}
                      className="p-2 bg-[var(--bg-elevated)] border border-[var(--border-color)] rounded-xl flex items-center justify-between"
                    >
                      <div className="flex items-center gap-2.5 truncate">
                        <div className="relative shrink-0">
                          <img
                            src={resolveAvatar(m.profilePhoto, m.name, (m as any).gender)}
                            alt={m.name}
                            className="w-8 h-8 rounded-full object-cover ring-1 ring-[var(--border-color)]"
                          />
                          <span
                            className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border border-[var(--bg-card)] ${
                              memberStatus === 'busy'
                                ? 'bg-rose-500'
                                : memberStatus === 'away'
                                ? 'bg-amber-400'
                                : isOnline
                                ? 'bg-emerald-500'
                                : 'bg-[var(--text-muted)]'
                            }`}
                          />
                        </div>
                        <div className="truncate">
                          <p className="text-xs font-bold text-[var(--text-primary)] truncate">{m.name}</p>
                          <p className="text-[10px] text-[var(--text-muted)] truncate">
                            {formatRoleName(m.role, 'title')}
                          </p>
                        </div>
                      </div>
                      <span className="text-[9px] font-bold px-1.5 py-0.5 bg-[var(--bg-card)] border border-blue-500/30 text-blue-400 rounded-md uppercase shrink-0">
                        {m.role === 'ROLE_ADMIN' ? 'Admin' : m.role === 'ROLE_MANAGER' ? 'Lead' : 'Member'}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 3. Shared Files */}
          {activeSection === 'files' && (
            <div className="space-y-2">
              {sharedFiles.length === 0 ? (
                <div className="text-center py-8 text-[var(--text-muted)] text-xs space-y-2">
                  <Paperclip className="w-8 h-8 mx-auto opacity-40" />
                  <p>No files shared in this chat yet</p>
                </div>
              ) : (
                sharedFiles.map((m, idx) => {
                  const isPdf = m.fileName?.toLowerCase().endsWith('.pdf');
                  return (
                    <div
                      key={m.id || idx}
                      className="p-2.5 bg-[var(--bg-elevated)] border border-[var(--border-color)] rounded-xl flex items-center justify-between gap-2 hover:border-blue-500/40 transition-colors"
                    >
                      <div className="flex items-center gap-2 truncate flex-1 min-w-0">
                        <div className="w-8 h-8 rounded-lg bg-red-500/20 text-red-400 flex items-center justify-center shrink-0 border border-red-500/30">
                          <FileText className="w-4 h-4" />
                        </div>
                        <div className="truncate">
                          <p className="text-xs font-bold text-[var(--text-primary)] truncate">{m.fileName || 'Shared Document'}</p>
                          <p className="text-[10px] text-[var(--text-muted)]">
                            {m.sender?.name || 'Unknown Sender'}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {isPdf && onOpenPdf && (
                          <button
                            onClick={() => onOpenPdf({ url: m.fileUrl || '#', fileName: m.fileName || 'Document.pdf', uploadedBy: m.sender?.name || 'Unknown Sender' })}
                            className="p-1.5 rounded-lg bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white shadow-blue-500/25 transition-transform active:scale-95 cursor-pointer"
                            title="Open in PDF Viewer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {m.fileUrl && m.fileUrl !== '#' && (
                          <a
                            href={m.fileUrl}
                            download={m.fileName || 'download'}
                            className="p-1.5 rounded-lg bg-[var(--bg-card)] hover:bg-[var(--bg-active-nav)] text-[var(--text-secondary)] transition-colors"
                            title="Download file"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {/* 4. Shared Links */}
          {activeSection === 'links' && (
            <div className="space-y-2">
              {sharedLinks.length === 0 ? (
                <div className="text-center py-8 text-[var(--text-muted)] text-xs space-y-2">
                  <Link2 className="w-8 h-8 mx-auto opacity-40" />
                  <p>No links shared in this conversation yet</p>
                </div>
              ) : (
                sharedLinks.map((link, idx) => (
                  <a
                    key={idx}
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-2.5 bg-[var(--bg-elevated)] border border-[var(--border-color)] hover:border-blue-500/40 rounded-xl flex items-center justify-between gap-2 block transition-colors group"
                  >
                    <div className="truncate flex-1 min-w-0">
                      <p className="text-xs font-bold text-blue-400 group-hover:underline truncate">{link.url}</p>
                      <p className="text-[10px] text-[var(--text-muted)] truncate mt-0.5">
                        Shared by {link.sender}
                      </p>
                    </div>
                    <ExternalLink className="w-3.5 h-3.5 text-[var(--text-muted)] group-hover:text-blue-400 shrink-0" />
                  </a>
                ))
              )}
            </div>
          )}

          {/* 5. Starred Messages */}
          {activeSection === 'starred' && (
            <div className="space-y-2.5">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={starredSearch}
                  onChange={(e) => setStarredSearch(e.target.value)}
                  placeholder="Search starred messages..."
                  className="w-full pl-8 pr-3 py-1.5 bg-[var(--bg-elevated)] border border-[var(--border-color)] rounded-xl text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-amber-500/50"
                />
              </div>
              {(() => {
                const starred = messages.filter(
                  (m) =>
                    Boolean(m.isStarred) &&
                    (!starredSearch.trim() ||
                      (m.content || '').toLowerCase().includes(starredSearch.toLowerCase()) ||
                      (m.fileName || '').toLowerCase().includes(starredSearch.toLowerCase()))
                );
                if (starred.length === 0) {
                  return (
                    <div className="text-center py-8 text-[var(--text-muted)] text-xs space-y-2">
                      <Star className="w-8 h-8 mx-auto opacity-40" />
                      <p>No starred messages in this conversation</p>
                    </div>
                  );
                }
                return starred.map((m) => (
                  <div
                    key={String(m.id)}
                    className="p-2.5 bg-[var(--bg-elevated)] border border-[var(--border-color)] rounded-xl space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-[var(--text-primary)] truncate">
                        {m.sender?.name || 'Unknown Sender'}
                      </span>
                      <div className="flex items-center gap-1">
                        {onJumpToMessage && (
                          <button
                            type="button"
                            onClick={() => onJumpToMessage(m.id)}
                            className="text-[10px] font-semibold text-blue-400 hover:underline cursor-pointer"
                          >
                            Jump
                          </button>
                        )}
                        {onToggleStarMessage && (
                          <button
                            type="button"
                            onClick={() => onToggleStarMessage(m)}
                            className="p-1 text-amber-400 hover:text-[var(--text-muted)] cursor-pointer"
                            title="Remove star"
                          >
                            <Star className="w-3.5 h-3.5 fill-current" />
                          </button>
                        )}
                      </div>
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] line-clamp-3">
                      {m.content || m.fileName || 'Attachment'}
                    </p>
                  </div>
                ));
              })()}
            </div>
          )}
        </div>
      </div>

      {/* Confirmation Modal for Clear Chat */}
      <AnimatePresence>
        {showClearConfirm && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-xs">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="w-full max-w-sm bg-[var(--bg-elevated)] border border-[var(--border-color)] rounded-2xl p-5 text-center text-[var(--text-primary)] shadow-2xl"
            >
              <div className="w-12 h-12 rounded-full bg-rose-500/20 text-rose-400 flex items-center justify-center mx-auto mb-3">
                <Trash2 className="w-6 h-6" />
              </div>
              <h3 className="text-base font-bold text-[var(--text-primary)]">Clear this conversation?</h3>
              <p className="text-xs text-[var(--text-muted)] mt-1.5 leading-relaxed">
                Are you sure you want to clear all messages in this conversation? This action cannot be undone.
              </p>
              <div className="flex gap-2 justify-center mt-5">
                <button
                  onClick={() => setShowClearConfirm(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-active-nav)]"
                >
                  Cancel
                </button>
                <button
                  onClick={() => {
                    setShowClearConfirm(false);
                    if (onClearChat) onClearChat();
                  }}
                  className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-md cursor-pointer"
                >
                  Clear Chat
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </motion.aside>
  );
}
