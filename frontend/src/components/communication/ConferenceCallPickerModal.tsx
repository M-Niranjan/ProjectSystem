import React, { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Search, Users, Phone, Video, Check, UserPlus, Loader2 } from 'lucide-react';
import { ContactItem, useCommunicationStore } from '../../store/useCommunicationStore';
import { useAuthStore } from '../../store/useAuthStore';
import { ConferenceParticipantProfile } from '../../services/webrtc';
import { firebaseDb } from '../../services/firebase';
import { collection, getDocs, query, where } from 'firebase/firestore';
import api from '../../services/api';
import { resolveAvatar } from '../../services/avatar';

interface ConferenceCallPickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  mode?: 'new' | 'invite';
  defaultCallType?: 'video' | 'audio';
  defaultTitle?: string;
  excludeUids?: string[];
  maxSelectable?: number;
  contacts?: ContactItem[];
  onConfirm: (
    participants: ConferenceParticipantProfile[],
    callType: 'video' | 'audio',
    title?: string
  ) => void | Promise<void>;
}

export const ConferenceCallPickerModal: React.FC<ConferenceCallPickerModalProps> = ({
  isOpen,
  onClose,
  mode = 'new',
  defaultCallType = 'video',
  defaultTitle = '',
  excludeUids = [],
  maxSelectable = 7,
  contacts: propContacts,
  onConfirm,
}) => {
  const authUser = useAuthStore((s) => s.user);
  const storeOrgId = useAuthStore((s) => s.activeOrganizationId);
  const storeActiveOrgObjId = useAuthStore((s) => s.activeOrganization?.organizationId);
  const activeOrgId = storeOrgId || storeActiveOrgObjId || authUser?.organizationId || '';

  const storeContacts = useCommunicationStore((s) => s.orgContacts);
  const setOrgContacts = useCommunicationStore((s) => s.setOrgContacts);
  const presenceMap = useCommunicationStore((s) => s.presenceMap);

  const [searchTerm, setSearchTerm] = useState('');
  const [selectedUids, setSelectedUids] = useState<string[]>([]);
  const [callType, setCallType] = useState<'video' | 'audio'>(defaultCallType);
  const [callTitle, setCallTitle] = useState(defaultTitle);
  const [isLoadingContacts, setIsLoadingContacts] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [fetchedContacts, setFetchedContacts] = useState<ContactItem[]>([]);

  const myUid = String((authUser as any)?.firebaseUid || authUser?.uid || authUser?.id || '');
  const excludeSet = useMemo(
    () => new Set([myUid, ...excludeUids.map(String)].filter(Boolean)),
    [myUid, excludeUids]
  );

  useEffect(() => {
    if (!isOpen) return;
    setCallType(defaultCallType);
    setCallTitle(defaultTitle);
    setSelectedUids([]);
    setSearchTerm('');
  }, [isOpen, defaultCallType, defaultTitle]);

  useEffect(() => {
    if (!isOpen) return;
    const baseList =
      (propContacts && propContacts.length > 0 ? propContacts : storeContacts) || [];
    if (baseList.length > 0) {
      setFetchedContacts(baseList);
      return;
    }
    if (!activeOrgId) return;

    let cancelled = false;
    const loadMembers = async () => {
      setIsLoadingContacts(true);
      const list: ContactItem[] = [];
      const seen = new Set<string>();

      try {
        if (firebaseDb) {
          const snap = await getDocs(
            query(collection(firebaseDb, 'organizationMembers'), where('organizationId', '==', activeOrgId))
          );
          snap.forEach((d) => {
            const data = d.data() as any;
            const uid = String(data.userId || data.uid || '');
            if (uid && !seen.has(uid)) {
              seen.add(uid);
              list.push({
                id: uid,
                uid,
                name: data.userName || (data.userEmail ? String(data.userEmail).split('@')[0] : 'Member'),
                email: String(data.userEmail || ''),
                role: data.role || data.roleCode || 'ROLE_EMPLOYEE',
                designation: data.designation || 'Team Member',
                department: data.department || '',
                profilePhoto: data.profilePhoto,
                isOnline: false,
                status: 'offline',
              });
            }
          });
        }

        const res = await api.get(`/api/organizations/${activeOrgId}/members`).catch(() => ({ data: [] }));
        const raw = Array.isArray(res?.data) ? res.data : [];
        raw.forEach((m: any) => {
          const uid = String(m.uid || m.firebaseUid || m.userId || m.id || '');
          if (uid && !seen.has(uid)) {
            seen.add(uid);
            list.push({
              id: uid,
              uid,
              name: m.name || m.userName || 'Member',
              email: String(m.email || m.userEmail || ''),
              role: m.role || m.orgRole || 'ROLE_EMPLOYEE',
              designation: m.designation || 'Team Member',
              department: m.department || '',
              profilePhoto: m.profilePhoto,
              isOnline: Boolean(m.isOnline),
              status: m.isOnline ? 'online' : 'offline',
            });
          }
        });
      } catch (err) {
        console.warn('Conference member load warning:', err);
      } finally {
        if (!cancelled) {
          setFetchedContacts(list);
          if (list.length > 0) setOrgContacts(list);
          setIsLoadingContacts(false);
        }
      }
    };

    loadMembers();
    return () => {
      cancelled = true;
    };
  }, [isOpen, propContacts, storeContacts, activeOrgId, setOrgContacts]);

  const availableContacts = useMemo(() => {
    const source = propContacts && propContacts.length > 0 ? propContacts : fetchedContacts;
    return source
      .filter((c) => {
        const cUid = String(c.uid || c.id || '');
        if (!cUid || cUid === 'ai-assistant' || excludeSet.has(cUid)) return false;
        if (!searchTerm.trim()) return true;
        const q = searchTerm.toLowerCase();
        return (
          (c.name || '').toLowerCase().includes(q) ||
          (c.email || '').toLowerCase().includes(q) ||
          (c.department || '').toLowerCase().includes(q) ||
          (c.designation || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const aOnline = Boolean(presenceMap[String(a.uid || a.id)]?.isOnline ?? a.isOnline);
        const bOnline = Boolean(presenceMap[String(b.uid || b.id)]?.isOnline ?? b.isOnline);
        if (aOnline !== bOnline) return aOnline ? -1 : 1;
        return (a.name || '').localeCompare(b.name || '');
      });
  }, [propContacts, fetchedContacts, excludeSet, searchTerm, presenceMap]);

  if (!isOpen) return null;

  const toggleMember = (uid: string) => {
    setSelectedUids((prev) => {
      if (prev.includes(uid)) {
        return prev.filter((id) => id !== uid);
      }
      if (prev.length >= maxSelectable) {
        return prev;
      }
      return [...prev, uid];
    });
  };

  const handleConfirm = async () => {
    if (selectedUids.length === 0 || isSubmitting) return;
    setIsSubmitting(true);
    try {
      const source = propContacts && propContacts.length > 0 ? propContacts : fetchedContacts;
      const picked: ConferenceParticipantProfile[] = selectedUids
        .map((uid) => {
          const match = source.find((c) => String(c.uid || c.id) === uid);
          if (!match) return null;
          return {
            uid,
            name: match.name || 'Teammate',
            avatar: match.profilePhoto,
            role: match.role,
          };
        })
        .filter(Boolean) as ConferenceParticipantProfile[];

      await onConfirm(picked, callType, callTitle.trim() || undefined);
      onClose();
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[100000] flex items-center justify-center p-4 bg-black/70 backdrop-blur-md">
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 10 }}
          transition={{ duration: 0.18 }}
          className="w-full max-w-lg rounded-2xl bg-[var(--bg-card)] border border-[var(--border-color)] shadow-2xl overflow-hidden flex flex-col max-h-[88vh]"
        >
          {/* Header */}
          <div className="px-5 py-4 border-b border-[var(--border-color)] flex items-center justify-between bg-[var(--bg-elevated)]/60">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-blue-500/15 border border-blue-500/30 flex items-center justify-center text-blue-400">
                {mode === 'invite' ? <UserPlus className="w-5 h-5" /> : <Users className="w-5 h-5" />}
              </div>
              <div>
                <h3 className="text-base font-bold text-[var(--text-primary)]">
                  {mode === 'invite' ? 'Add People to Call' : 'Start Conference Call'}
                </h3>
                <p className="text-xs text-[var(--text-muted)]">
                  {mode === 'invite'
                    ? `Select up to ${maxSelectable} teammate${maxSelectable === 1 ? '' : 's'} to invite`
                    : 'Select 2 or more teammates for a live group call (max 8 participants)'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Options Row (for new conference call) */}
          {mode === 'new' && (
            <div className="px-5 pt-4 pb-2 space-y-3 border-b border-[var(--border-color)]/60">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCallType('video')}
                  className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-2 border transition-all cursor-pointer ${
                    callType === 'video'
                      ? 'bg-blue-600 text-white border-blue-500 shadow-sm'
                      : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-[var(--border-color)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <Video className="w-4 h-4" />
                  <span>Video Conference</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCallType('audio')}
                  className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-2 border transition-all cursor-pointer ${
                    callType === 'audio'
                      ? 'bg-emerald-600 text-white border-emerald-500 shadow-sm'
                      : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-[var(--border-color)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <Phone className="w-4 h-4" />
                  <span>Audio Conference</span>
                </button>
              </div>

              <input
                type="text"
                placeholder="Optional call topic (e.g., Sprint Standup)"
                value={callTitle}
                onChange={(e) => setCallTitle(e.target.value)}
                maxLength={60}
                className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-color)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-blue-500"
              />
            </div>
          )}

          {/* Search Bar */}
          <div className="px-5 py-3 border-b border-[var(--border-color)]/60">
            <div className="relative flex items-center bg-[var(--bg-elevated)] border border-[var(--border-color)] rounded-xl px-3 py-2 focus-within:border-blue-500">
              <Search className="w-4 h-4 text-[var(--text-muted)] mr-2 shrink-0" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search organization teammates..."
                className="w-full bg-transparent text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
              />
              {selectedUids.length > 0 && (
                <span className="ml-2 px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-400 text-[11px] font-bold shrink-0">
                  {selectedUids.length}/{maxSelectable}
                </span>
              )}
            </div>
          </div>

          {/* Teammate List */}
          <div className="flex-1 overflow-y-auto p-3 space-y-1.5 min-h-[220px]">
            {isLoadingContacts ? (
              <div className="py-12 flex flex-col items-center justify-center text-[var(--text-muted)] gap-2">
                <Loader2 className="w-5 h-5 animate-spin text-blue-400" />
                <span className="text-xs">Loading teammates...</span>
              </div>
            ) : availableContacts.length === 0 ? (
              <div className="py-12 text-center text-xs text-[var(--text-muted)]">
                No eligible teammates found in this organization.
              </div>
            ) : (
              availableContacts.map((member) => {
                const uid = String(member.uid || member.id);
                const isSelected = selectedUids.includes(uid);
                const isOnline = Boolean(presenceMap[uid]?.isOnline ?? member.isOnline);
                const avatarSrc = resolveAvatar(member.profilePhoto);

                return (
                  <button
                    key={uid}
                    type="button"
                    onClick={() => toggleMember(uid)}
                    className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border transition-all cursor-pointer text-left ${
                      isSelected
                        ? 'bg-blue-500/15 border-blue-500/50'
                        : 'bg-transparent border-transparent hover:bg-[var(--bg-elevated)]'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="relative shrink-0">
                        <div className="w-10 h-10 rounded-full overflow-hidden bg-[var(--bg-elevated)] border border-[var(--border-color)] flex items-center justify-center">
                          {avatarSrc ? (
                            <img src={avatarSrc} alt={member.name} className="w-full h-full object-cover" />
                          ) : (
                            <span className="text-sm font-bold text-blue-400">
                              {member.name?.charAt(0)?.toUpperCase() || 'U'}
                            </span>
                          )}
                        </div>
                        <span
                          className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full border-2 border-[var(--bg-card)] ${
                            isOnline ? 'bg-emerald-500' : 'bg-slate-500'
                          }`}
                        />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[var(--text-primary)] truncate">
                          {member.name}
                        </p>
                        <p className="text-[11px] text-[var(--text-muted)] truncate">
                          {member.designation || member.department || member.email || 'Team Member'}
                        </p>
                      </div>
                    </div>

                    <div
                      className={`w-5 h-5 rounded-md flex items-center justify-center border transition-all shrink-0 ${
                        isSelected
                          ? 'bg-blue-600 border-blue-500 text-white'
                          : 'border-[var(--border-color)] bg-[var(--bg-elevated)]'
                      }`}
                    >
                      {isSelected && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Footer */}
          <div className="px-5 py-3.5 border-t border-[var(--border-color)] bg-[var(--bg-elevated)]/40 flex items-center justify-between gap-3">
            <span className="text-xs text-[var(--text-muted)]">
              {selectedUids.length === 0
                ? 'Select teammates to invite'
                : `${selectedUids.length} selected (${selectedUids.length + (mode === 'new' ? 1 : 0)} in call)`}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={selectedUids.length === 0 || isSubmitting}
                onClick={handleConfirm}
                className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                  callType === 'audio' && mode === 'new'
                    ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                    : 'bg-blue-600 hover:bg-blue-500 text-white'
                }`}
              >
                {isSubmitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : mode === 'invite' ? (
                  <UserPlus className="w-4 h-4" />
                ) : callType === 'video' ? (
                  <Video className="w-4 h-4" />
                ) : (
                  <Phone className="w-4 h-4" />
                )}
                <span>
                  {mode === 'invite'
                    ? `Invite (${selectedUids.length})`
                    : `Start ${callType === 'video' ? 'Video' : 'Audio'} Call`}
                </span>
              </button>
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};

export default ConferenceCallPickerModal;
