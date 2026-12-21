import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useNavigate, useLocation, useSearchParams } from 'react-router-dom';
import { getDashboardPathForRole } from '../services/authRoles';
import { navigateBackSafely, registerBackInterceptor } from '../utils/navigationHistory';
import {
  MessageSquare,
  Send,
  Paperclip,
  Smile,
  Search,
  Hash,
  Users,
  Radio,
  CheckCheck,
  Info,
  User,
  Plus,
  X,
  Lock,
  Pin,
  Heart,
  ThumbsUp,
  Flame,
  Zap,
  MoreVertical,
  Edit2,
  Trash2,
  Reply,
  Bell,
  BellOff,
  ChevronLeft,
  ChevronDown,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Copy,
  ExternalLink,
  Download,
  Loader2,
  Video,
  FileText,
  Star,
  Settings,
  Mic,
  PhoneOff,
  Phone,
  UserPlus,
  Shield,
  Layers,
  ArrowRight,
  LogOut,
  Sliders,
  Eye,
  Check,
  Volume2,
  Clock,
  Share2,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Play,
  Pause,
  Camera,
  MessageSquarePlus,
  ArrowDown,
  Archive,
  ArchiveRestore
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import api from '../services/api';
import {
  firebaseDb,
  firebaseAuth,
  fetchFirestoreProjects,
  fetchFirestoreUserDoc,
  upsertFirestoreUserDoc,
  fetchFirestoreUsersByOrg,
  resolveMediaUrl
} from '../services/firebase';
import {
  collection,
  query,
  where,
  orderBy,
  onSnapshot,
  addDoc,
  updateDoc,
  doc,
  setDoc,
  deleteDoc,
  serverTimestamp,
  getDocs,
  limit,
  arrayUnion,
  increment
} from 'firebase/firestore';
import { resolveAvatar } from '../services/avatar';
import { useAuthStore } from '../store/useAuthStore';
import { useUIStore } from '../store/useUIStore';
import { useCallStore } from '../store/useCallStore';
import { formatRoleName, normalizeRole } from '../services/authRoles';
import LuxurySelect, { LuxurySelectOption } from '../components/common/LuxurySelect';
import {
  useCommunicationStore,
  selectTotalUnread,
  ChatMessage,
  ChannelItem,
  ContactItem
} from '../store/useCommunicationStore';
import CreateChannelModal, { ChannelFormData } from '../components/communication/CreateChannelModal';
import ConversationDetailsPanel from '../components/communication/ConversationDetailsPanel';
import MessageComposer from '../components/communication/MessageComposer';
import PremiumPdfViewerModal from '../components/common/PremiumPdfViewerModal';
import MessageStatus from '../components/communication/MessageStatus';
import MessageInfoModal from '../components/communication/MessageInfoModal';
import ConferenceCallPickerModal from '../components/communication/ConferenceCallPickerModal';
import { ConferenceParticipantProfile } from '../services/webrtc';
import {
  getSocket,
  joinConversationRoom,
  leaveConversationRoom,
  emitActivity as emitSocketActivity,
  isAppTabActive,
  markConversationReadRealtime,
  invalidateReadAckCache,
  sendRealtimeMessage,
  enqueueOutboxMessage,
  removeOutboxMessage,
  formatLastSeen as formatWhatsAppLastSeen,
} from '../services/socketService';
import { mergeMessages, pickHigherMessageStatus } from '../utils/messageMerge';

// Team Channel Item Interface
export interface TeamChannelItem {
  id: string | number;
  name: string;
  description: string;
  department: string;
  membersCount: number;
}

// Dedicated AI Assistant Constant
const AI_ASSISTANT_ID = 'ai_copilot_assistant';
const AI_CONTACT: ContactItem = {
  id: AI_ASSISTANT_ID,
  name: 'Project AI Assistant',
  email: 'ai-copilot@taskflow.internal',
  role: 'AI Assistant',
  designation: 'Workspace Copilot',
  department: 'Intelligent Automation',
  profilePhoto: 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=150&auto=format&fit=crop&q=80',
  isOnline: true
};

// Deterministic 1-to-1 Conversation ID Generator (Requirement 2: Sorted UIDs)
export const getDirectConversationId = (uid1: string | number, uid2: string | number): string => {
  const u1 = String(uid1 || '').trim();
  const u2 = String(uid2 || '').trim();
  if (!u1 || !u2) {
    return [u1 || 'unknown_a', u2 || 'unknown_b'].sort().join('_');
  }
  return [u1, u2].sort().join('_');
};

export const getConversationId = (
  type: 'channel' | 'dm' | 'team' | 'ai',
  orgId: string,
  targetId: string | number,
  currentUid?: string | number
): string => {
  const cleanOrg = String(orgId || 'org_default').trim();
  if (type === 'channel') {
    return `ch_${cleanOrg}_${targetId}`;
  }
  if (type === 'team') {
    return `team_${cleanOrg}_${targetId}`;
  }
  if (type === 'ai') {
    return `ai_${cleanOrg}_${currentUid || 'user'}`;
  }
  // For Direct Messages (DMs): Sort UIDs deterministically: [uid1, uid2].sort().join("_")
  return getDirectConversationId(currentUid || '', targetId);
};

// Synthesize pleasant notification chime using Web Audio API (Requirement 26 & 27)
const playChime = () => {
  try {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContextClass) return;
    const ctx = new AudioContextClass();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(587.33, ctx.currentTime); // D5
    osc.frequency.setValueAtTime(880, ctx.currentTime + 0.08); // A5
    gain.gain.setValueAtTime(0.12, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.3);
  } catch (e) { }
};

export default function Messages() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, activeOrganizationId, activeOrganization, logout, updateProfile } = useAuthStore();
  const { chatContactId, setChatContactId, showToast: triggerGlobalToast } = useUIStore();

  // Communication Store
  const {
    searchQuery,
    setSearchQuery,
    messageSearchQuery,
    setMessageSearchQuery,
    detailsPanelOpen,
    toggleDetailsPanel,
    replyToMessage,
    setReplyToMessage,
    editingMessage,
    setEditingMessage,
    onlineUsers,
    setOnlineStatus
  } = useCommunicationStore();

  // Organization & Current User (Firebase Auth UID as Primary Identity - Requirement 1)
  const orgId = activeOrganizationId || activeOrganization?.organizationId || 'default-org';
  const currentUid = firebaseAuth?.currentUser?.uid || user?.uid || (user ? String((user as any).firebaseUid || user.id) : 'unknown-user');
  const userRoleNorm = normalizeRole(user?.role);

  // Conversation Selection State
  const [selectedConversationType, setSelectedConversationType] = useState<'channel' | 'dm' | 'team' | 'ai' | null>(null);
  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(null);
  const [selectedChannelId, setSelectedChannelId] = useState<string | number | null>(null);
  const [selectedTeamId, setSelectedTeamId] = useState<string | number | null>(null);
  const [selectedUserId, setSelectedUserId] = useState<string | number | null>(null);

  // Navigation rail tab & filter
  const [navRailTab, setNavRailTab] = useState<'chats' | 'teams' | 'channels' | 'calls' | 'ai' | 'starred' | 'settings'>('chats');
  const [chatFilter, setChatFilter] = useState<'all' | 'unread' | 'dms' | 'teams' | 'channels' | 'calls'>('all');
  const [mobileView, setMobileView] = useState<'list' | 'chat'>('list');

  const [isConferencePickerOpen, setIsConferencePickerOpen] = useState(false);
  const [conferencePickerCallType, setConferencePickerCallType] = useState<'video' | 'audio'>('video');
  const [conferencePickerTitle, setConferencePickerTitle] = useState<string>('');

  // Lock document scroll and rubber-banding on mobile so page is 100% constant / immoveable
  useEffect(() => {
    const prevBodyOverflow = document.body.style.overflow;
    const prevBodyOverscroll = document.body.style.overscrollBehavior;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevHtmlOverscroll = document.documentElement.style.overscrollBehavior;

    document.body.style.overflow = 'hidden';
    document.body.style.overscrollBehavior = 'none';
    document.documentElement.style.overflow = 'hidden';
    document.documentElement.style.overscrollBehavior = 'none';

    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.body.style.overscrollBehavior = prevBodyOverscroll;
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.documentElement.style.overscrollBehavior = prevHtmlOverscroll;
    };
  }, []);



  // Network Offline Banner State (Requirement 39)
  const [isOffline, setIsOffline] = useState(!navigator.onLine);

  // Channels, Teams, Contacts & Messages
  const [channels, setChannels] = useState<ChannelItem[]>([]);
  const [teams, setTeams] = useState<TeamChannelItem[]>([]);
  const [contacts, setContacts] = useState<ContactItem[]>([AI_CONTACT]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);
  const [unreadMap, setUnreadMap] = useState<Record<string, number>>({});
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | number | null>(null);

  const [convMetaMap, setConvMetaMap] = useState<Record<string, {
    lastMessageId?: string | number;
    lastMessageText: string;
    lastMessageAt: string;
    lastSenderId: string | number;
    lastSenderName: string;
    lastMessageIsRead?: boolean;
    lastMessageStatus?: string;
    unreadCount?: number;
  }>>(() => {
    try {
      const cached = localStorage.getItem(`pms_conv_meta_${orgId}_${String(user?.uid || user?.id || 'anon')}`);
      if (cached) {
        const parsed = JSON.parse(cached);
        // Clear any stale 'sending' or 'pending' statuses from previous sessions
        Object.keys(parsed).forEach((k) => {
          if (parsed[k]?.lastMessageStatus === 'sending' || parsed[k]?.lastMessageStatus === 'pending') {
            parsed[k].lastMessageStatus = 'sent';
          }
        });
        return parsed;
      }
    } catch (e) { }
    return {};
  });

  const setCurrentOpenConversationId = useCommunicationStore((s) => s.setCurrentOpenConversationId);
  const storeUnreadCounts = useCommunicationStore((s) => s.unreadCounts);
  const storeUnreadRevisions = useCommunicationStore((s) => s.unreadRevisions);
  const presenceMap = useCommunicationStore((s) => s.presenceMap);
  const storeTypingUsers = useCommunicationStore((s) => s.typingUsers);
  const mutedConversations = useCommunicationStore((s) => s.mutedConversations);
  const archivedConversations = useCommunicationStore((s) => s.archivedConversations);
  const socketConnected = useCommunicationStore((s) => s.socketConnected);

  // Real-Time Typing & Activity State
  const [typingUserInActiveConv, setTypingUserInActiveConv] = useState<string | null>(null);
  const typingTimerRef = useRef<any>(null);
  const [messageInfoTarget, setMessageInfoTarget] = useState<ChatMessage | null>(null);
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);
  const [firstUnreadMsgId, setFirstUnreadMsgId] = useState<string | number | null>(null);
  const [hasMoreOlder, setHasMoreOlder] = useState(false);
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);
  const messageFeedRef = useRef<HTMLDivElement>(null);
  const longPressTimerRef = useRef<any>(null);

  // Synchronize active open conversation ID for accurate background delivery vs read logic
  useEffect(() => {
    setCurrentOpenConversationId(selectedConversationId);
    return () => {
      setCurrentOpenConversationId(null);
    };
  }, [selectedConversationId, setCurrentOpenConversationId]);

  // Settings State (Persisted in localStorage & Firestore user doc)
  const [settings, setSettings] = useState(() => {
    try {
      const saved = localStorage.getItem('pms_comm_settings');
      if (saved) return JSON.parse(saved);
    } catch (e) { }
    return {
      soundEnabled: true,
      desktopNotifications: true,
      enterToSend: true,
      readReceipts: true,
      onlineStatusVisible: true
    };
  });

  // Presence / Availability Status
  const [userStatus, setUserStatus] = useState<'online' | 'away' | 'busy' | 'offline'>('online');

  // Enterprise PDF Viewer Modal State (Requirement 18)
  const [selectedPdfToView, setSelectedPdfToView] = useState<{
    isOpen: boolean;
    url: string;
    fileName: string;
    fileSize: string;
    uploadedBy: string;
    uploadedAt: string;
    project: string;
    organization: string;
    accessLevel: string;
  }>({
    isOpen: false,
    url: '',
    fileName: '',
    fileSize: '',
    uploadedBy: '',
    uploadedAt: '',
    project: '',
    organization: '',
    accessLevel: ''
  });

  // Fullscreen Image Lightbox Modal State (Requirement 17)
  const [activeImageLightbox, setActiveImageLightbox] = useState<{
    isOpen: boolean;
    url: string;
    title: string;
  }>({
    isOpen: false,
    url: '',
    title: '',
  });

  // Forward Message Modal State (Requirement 14)
  const [forwardModalData, setForwardModalData] = useState<{
    isOpen: boolean;
    messageText: string;
    sourceMessage?: ChatMessage | null;
  }>({
    isOpen: false,
    messageText: '',
    sourceMessage: null,
  });

  // Delete Confirmation Modal State (Delete for me vs Delete for everyone)
  const [deleteConfirmMsgId, setDeleteConfirmMsgId] = useState<string | number | null>(null);
  const [deleteConfirmIsMe, setDeleteConfirmIsMe] = useState<boolean>(false);

  // Audio Playback state for voice messages (Requirement 22)
  const [playingAudioId, setPlayingAudioId] = useState<string | number | null>(null);
  const [audioSpeedMap, setAudioSpeedMap] = useState<Record<string, 1 | 1.5 | 2>>({});
  const [pinnedConversations, setPinnedConversations] = useState<Set<string>>(new Set());
  const [showHeaderMenu, setShowHeaderMenu] = useState(false);
  const [showMuteSubmenu, setShowMuteSubmenu] = useState(false);
  const [detailsInitialSection, setDetailsInitialSection] = useState<'overview' | 'members' | 'files' | 'links' | 'starred'>('overview');
  const [clearChatModalOpen, setClearChatModalOpen] = useState(false);
  const [isClearingChat, setIsClearingChat] = useState(false);
  const headerMenuRef = useRef<HTMLDivElement>(null);
  const audioElementsRef = useRef<Record<string, HTMLAudioElement>>({});

  useEffect(() => {
    if (!showHeaderMenu) return;
    const onPointerDown = (e: MouseEvent) => {
      if (headerMenuRef.current && !headerMenuRef.current.contains(e.target as Node)) {
        setShowHeaderMenu(false);
        setShowMuteSubmenu(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowHeaderMenu(false);
        setShowMuteSubmenu(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [showHeaderMenu]);

  useEffect(() => {
    const onOtherAudioPlay = (e: Event) => {
      const activeId = (e as CustomEvent)?.detail?.id;
      Object.entries(audioElementsRef.current).forEach(([id, el]) => {
        if (id !== String(activeId) && el && !el.paused) {
          el.pause();
        }
      });
    };
    window.addEventListener('pms:audio-play', onOtherAudioPlay);
    return () => window.removeEventListener('pms:audio-play', onOtherAudioPlay);
  }, []);

  // Modals & Panels
  const [isCreateChannelOpen, setIsCreateChannelOpen] = useState(false);
  const [isAddContactModalOpen, setIsAddContactModalOpen] = useState(false);
  const [isDocumentPickerOpen, setIsDocumentPickerOpen] = useState(false);
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false);
  const [isViewProfileModalOpen, setIsViewProfileModalOpen] = useState(false);
  const [isEditProfileModalOpen, setIsEditProfileModalOpen] = useState(false);
  const [selectedDocToSend, setSelectedDocToSend] = useState<any | null>(null);
  const [docRecipientType, setDocRecipientType] = useState<'channel' | 'dm'>('channel');
  const [docRecipientId, setDocRecipientId] = useState<string | number>('');

  // Action Menu, Dropdown Context Menu & Emoji Reaction Tray
  const [activeContextMenuMsgId, setActiveContextMenuMsgId] = useState<string | number | null>(null);
  const [activeReactionTrayMsgId, setActiveReactionTrayMsgId] = useState<string | number | null>(null);
  const [showThreadSearch, setShowThreadSearch] = useState(false);
  const [isHeaderMenuOpen, setIsHeaderMenuOpen] = useState(false);

  const threadSearchContainerRef = useRef<HTMLDivElement>(null);
  const threadSearchButtonRef = useRef<HTMLButtonElement>(null);

  // Close context menu & emoji tray on click outside
  useEffect(() => {
    const handleDocumentClick = () => {
      setActiveContextMenuMsgId(null);
      setActiveReactionTrayMsgId(null);
    };
    document.addEventListener('click', handleDocumentClick);
    return () => document.removeEventListener('click', handleDocumentClick);
  }, []);

  // Auto-close In-Thread Search when clicking anywhere outside the search bar
  useEffect(() => {
    if (!showThreadSearch) return;

    const handleOutsideClick = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (
        threadSearchContainerRef.current &&
        !threadSearchContainerRef.current.contains(target) &&
        threadSearchButtonRef.current &&
        !threadSearchButtonRef.current.contains(target)
      ) {
        setShowThreadSearch(false);
        setMessageSearchQuery('');
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowThreadSearch(false);
        setMessageSearchQuery('');
      }
    };

    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('touchstart', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('touchstart', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [showThreadSearch, setMessageSearchQuery]);

  // Edit Profile Form State
  const [editName, setEditName] = useState(user?.name || '');
  const [editDesignation, setEditDesignation] = useState(user?.designation || '');
  const [editDepartment, setEditDepartment] = useState(user?.department || '');

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesCacheRef = useRef<Record<string, ChatMessage[]>>({});
  const lastScrolledConvRef = useRef<string | null>(null);
  const firestoreUnsubscribeRef = useRef<(() => void) | null>(null);
  const firestoreMessagesHealthyRef = useRef<boolean>(false);
  const lastAckedReadMsgIdRef = useRef<string | null>(null);
  const conversationListenerRef = useRef<(() => void) | null>(null);

  const showToast = (msg: string) => {
    triggerGlobalToast(msg, 'info');
  };

  // Online / Offline listener (Requirement 39)
  useEffect(() => {
    const handleOnline = () => {
      setIsOffline(false);
      showToast('Back online. Synchronizing chats...');
    };
    const handleOffline = () => {
      setIsOffline(true);
      showToast('You are currently offline. Actions will be cached.');
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Update presence in Firestore & periodic heartbeat (Requirement 20)
  useEffect(() => {
    if (!firebaseDb || !currentUid || currentUid === 'unknown-user') return;
    const userDocRef = doc(firebaseDb, 'users', currentUid);

    const updatePresence = () => {
      try {
        setDoc(userDocRef, {
          isOnline: settings.onlineStatusVisible ? (userStatus !== 'offline') : false,
          status: userStatus,
          lastSeen: serverTimestamp(),
          organizationId: orgId,
        }, { merge: true }).catch(() => { });
      } catch (e) { }
    };

    updatePresence();

    const interval = setInterval(() => {
      if (userStatus !== 'offline') {
        updatePresence();
      }
    }, 25000);

    const handleBeforeUnload = () => {
      try {
        setDoc(userDocRef, {
          isOnline: false,
          status: 'offline',
          lastSeen: serverTimestamp(),
        }, { merge: true }).catch(() => { });
      } catch (e) { }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      clearInterval(interval);
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [currentUid, userStatus, settings.onlineStatusVisible]);

  // Save Settings
  const handleSaveSettings = (newSettings: typeof settings) => {
    setSettings(newSettings);
    try {
      localStorage.setItem('pms_comm_settings', JSON.stringify(newSettings));
    } catch (e) { }
    setIsSettingsModalOpen(false);
    showToast('Settings saved successfully');
  };

  // 1. LOAD ORGANIZATION MEMBERS & CHANNELS (Requirement 1: Real Firebase Auth UIDs)
  const loadOrganizationData = useCallback(async () => {
    try {
      const memberList: ContactItem[] = [];
      const seenIds = new Set<string>();

      // 1. Query Cloud Firestore 'users' collection FILTERED BY organizationId (ORGANIZATION ISOLATION)
      if (firebaseDb && orgId && orgId !== 'default-org') {
        try {
          const orgUsersQuery = query(
            collection(firebaseDb, 'users'),
            where('organizationId', '==', orgId)
          );
          const usersSnap = await getDocs(orgUsersQuery);
          const now = Date.now();
          usersSnap.forEach((docSnap) => {
            const data = docSnap.data();
            const memberUid = String(docSnap.id || data.uid || '');
            const memberEmail = String(data.email || '').toLowerCase();
            const isSelf = (memberEmail && user?.email && memberEmail === String(user.email).toLowerCase()) || memberUid === String(currentUid);
            if (memberUid && !isSelf && !seenIds.has(memberUid) && (!memberEmail || !seenIds.has(memberEmail))) {
              seenIds.add(memberUid);
              if (memberEmail) seenIds.add(memberEmail);

              let lastSeenMs = 0;
              let lastSeenDate: any = null;
              if (data.lastSeen?.toMillis) {
                lastSeenMs = data.lastSeen.toMillis();
                lastSeenDate = data.lastSeen.toDate();
              } else if (data.lastSeen?.seconds) {
                lastSeenMs = data.lastSeen.seconds * 1000;
                lastSeenDate = new Date(lastSeenMs);
              } else if (data.lastSeen) {
                const parsed = new Date(data.lastSeen).getTime();
                if (!isNaN(parsed)) {
                  lastSeenMs = parsed;
                  lastSeenDate = new Date(parsed);
                }
              }

              let isUserOnline = false;
              let effectiveStatus: 'online' | 'away' | 'busy' | 'offline' = 'offline';

              if (data.status !== 'offline' && data.isOnline !== false) {
                const hasRecentHeartbeat = lastSeenMs > 0 && (now - lastSeenMs < 120000);
                isUserOnline = data.isOnline === true && (lastSeenMs === 0 || hasRecentHeartbeat);
                effectiveStatus = isUserOnline ? (data.status || 'online') : 'offline';
              }

              memberList.push({
                id: memberUid,
                uid: memberUid,
                name: data.name || data.displayName || (data.email ? data.email.split('@')[0] : 'Member'),
                email: data.email || '',
                role: data.role || data.roleCode || 'ROLE_EMPLOYEE',
                designation: data.designation || 'Team Member',
                department: data.department || 'Engineering',
                profilePhoto: data.profilePhoto,
                isOnline: isUserOnline,
                status: effectiveStatus,
                lastSeen: lastSeenDate
              });
            }
          });
        } catch (err) { }
      }

      // 2. Query Firestore organizationMembers collection
      if (firebaseDb) {
        try {
          const qMembers = query(
            collection(firebaseDb, 'organizationMembers'),
            where('organizationId', '==', orgId)
          );
          const snap = await getDocs(qMembers);
          snap.forEach((d) => {
            const data = d.data();
            const memberUid = String(data.userId || data.uid || '');
            if (memberUid && memberUid !== String(currentUid) && !seenIds.has(memberUid)) {
              seenIds.add(memberUid);
              memberList.push({
                id: memberUid,
                uid: memberUid,
                name: data.userName || (data.userEmail ? data.userEmail.split('@')[0] : 'Member'),
                email: data.userEmail || '',
                role: data.role || data.roleCode || 'ROLE_EMPLOYEE',
                designation: data.designation || 'Team Member',
                department: data.department || 'Engineering',
                profilePhoto: data.profilePhoto,
                isOnline: false,
                status: 'offline'
              });
            }
          });
        } catch (err) { }
      }

      // 3. Try Backend API
      try {
        const res = await api.get(`/api/organizations/${orgId}/members`).catch(() => ({ data: [] }));
        let rawMembers = Array.isArray(res?.data) ? res.data : [];
        if (rawMembers.length === 0) {
          const fallbackRes = await api.get('/api/users').catch(() => ({ data: [] }));
          if (Array.isArray(fallbackRes?.data)) {
            rawMembers = fallbackRes.data;
          }
        }
        if (rawMembers.length > 0) {
          rawMembers.forEach((m: any) => {
            const memberUid = String(m.uid || m.firebaseUid || m.userId || m.id || '');
            const memberEmail = String(m.email || m.userEmail || '').toLowerCase();

            // Check if already in memberList by email or ID
            const existingIdx = memberList.findIndex(
              (item) => (memberEmail && item.email?.toLowerCase() === memberEmail) || (memberUid && (item.id === memberUid || item.uid === memberUid))
            );

            if (existingIdx !== -1) {
              (memberList[existingIdx] as any).sqlId = m.id ? Number(m.id) : undefined;
              if (!memberList[existingIdx].email && memberEmail) {
                memberList[existingIdx].email = memberEmail;
              }
              if (m.name && (!memberList[existingIdx].name || memberList[existingIdx].name === 'Member')) {
                memberList[existingIdx].name = m.name;
              }
            } else if (
              memberUid &&
              memberUid !== String(currentUid) &&
              !(memberEmail && user?.email && memberEmail === String(user.email).toLowerCase()) &&
              !seenIds.has(memberUid) &&
              (!memberEmail || !seenIds.has(memberEmail))
            ) {
              seenIds.add(memberUid);
              if (memberEmail) seenIds.add(memberEmail);
              const isOnline = Boolean(m.isOnline);
              memberList.push({
                id: memberUid,
                uid: memberUid,
                sqlId: m.id ? Number(m.id) : undefined,
                name: m.name || m.userName || (memberEmail ? memberEmail.split('@')[0] : 'Member'),
                email: memberEmail,
                role: m.role || m.orgRole || 'ROLE_EMPLOYEE',
                designation: m.designation || 'Team Member',
                department: m.department || 'Engineering',
                profilePhoto: m.profilePhoto,
                isOnline,
                status: isOnline ? 'online' : 'offline'
              } as any);
            }
          });
        }
      } catch (err) { }

      setContacts([AI_CONTACT, ...memberList]);
      useCommunicationStore.getState().setOrgContacts(memberList);
    } catch (e) { }

    // Channels / Projects (strictly derived from actual authorized workspace projects/channels — no fake channels)
    try {
      const channelList: ChannelItem[] = [];

      // Append projects from Firestore
      try {
        const fireProjects = await fetchFirestoreProjects(orgId);
        fireProjects.forEach((p: any) => {
          const chName = String(p.name || 'project').toLowerCase().replace(/\s+/g, '-');
          if (!channelList.some((c) => c.name === chName)) {
            channelList.push({
              id: p.id,
              name: chName,
              description: p.description || 'Project workspace channel',
              isPrivate: false,
              membersCount: p.membersCount || 6
            });
          }
        });
      } catch (err) { }

      setChannels(channelList);

      // Teams (Requirement 28: Team Chat)
      const teamList: TeamChannelItem[] = [
        {
          id: 'team-frontend',
          name: 'Frontend Team',
          description: 'Client architecture, UI components, and state management',
          department: 'Engineering',
          membersCount: 4
        },
        {
          id: 'team-backend',
          name: 'Backend & APIs',
          description: 'REST endpoints, database models, and service integration',
          department: 'Engineering',
          membersCount: 4
        },
        {
          id: 'team-design',
          name: 'Product Design',
          description: 'Figma prototypes, design tokens, and user experience',
          department: 'Design',
          membersCount: 3
        },
        {
          id: 'team-devops',
          name: 'DevOps & Cloud',
          description: 'CI/CD pipelines, containerization, and infrastructure',
          department: 'Infrastructure',
          membersCount: 2
        }
      ];
      setTeams(teamList);
    } catch (e) { }
  }, [orgId, currentUid, userRoleNorm]);

  useEffect(() => {
    loadOrganizationData();
  }, [loadOrganizationData]);

  // Real-Time Users Presence & Live Status Listener (Requirement 20 & 44)
  useEffect(() => {
    const fbUid = firebaseAuth?.currentUser?.uid;
    if (!firebaseDb || !fbUid || !orgId || orgId === 'default-org') return;

    try {
      // ORGANIZATION ISOLATION: Only listen to users within this organization
      const usersOrgQuery = query(
        collection(firebaseDb, 'users'),
        where('organizationId', '==', orgId)
      );
      const unsubscribe = onSnapshot(
        usersOrgQuery,
        (snapshot) => {
          const now = Date.now();
          const presenceMap: Record<string, {
            isOnline: boolean;
            status: 'online' | 'away' | 'busy' | 'offline';
            lastSeen?: any;
            profilePhoto?: string;
            name?: string;
            role?: string;
            organizationId?: string;
          }> = {};

          snapshot.docs.forEach((docSnap) => {
            const data = docSnap.data();
            const uid = String(docSnap.id || data.uid || '');
            if (!uid) return;

            // DOUBLE-CHECK: Skip users not belonging to this organization
            if (data.organizationId && data.organizationId !== orgId) return;

            let lastSeenMs = 0;
            let lastSeenDate: any = null;
            if (data.lastSeen?.toMillis) {
              lastSeenMs = data.lastSeen.toMillis();
              lastSeenDate = data.lastSeen.toDate();
            } else if (data.lastSeen?.seconds) {
              lastSeenMs = data.lastSeen.seconds * 1000;
              lastSeenDate = new Date(lastSeenMs);
            } else if (data.lastSeen) {
              const parsed = new Date(data.lastSeen).getTime();
              if (!isNaN(parsed)) {
                lastSeenMs = parsed;
                lastSeenDate = new Date(parsed);
              }
            }

            let isUserOnline = false;
            let effectiveStatus: 'online' | 'away' | 'busy' | 'offline' = 'offline';

            if (data.status !== 'offline' && data.isOnline !== false) {
              const hasRecentHeartbeat = lastSeenMs > 0 && (now - lastSeenMs < 120000);
              if (uid === String(currentUid)) {
                isUserOnline = userStatus !== 'offline';
                effectiveStatus = userStatus;
              } else {
                isUserOnline = data.isOnline === true && (lastSeenMs === 0 || hasRecentHeartbeat);
                effectiveStatus = isUserOnline ? (data.status || 'online') : 'offline';
              }
            }

            presenceMap[uid] = {
              isOnline: isUserOnline,
              status: effectiveStatus,
              lastSeen: lastSeenDate,
              profilePhoto: data.profilePhoto,
              name: data.name || data.displayName,
              role: data.role || data.roleCode,
              organizationId: data.organizationId
            };
          });

          setContacts((prevContacts) => {
            const seenIds = new Set(prevContacts.map((c) => String(c.uid || c.id)));
            const updated = prevContacts.map((c) => {
              if (c.id === AI_ASSISTANT_ID) return c;
              const contactUid = String(c.uid || c.id);
              const live = presenceMap[contactUid];
              if (!live) return c;
              return {
                ...c,
                isOnline: live.isOnline,
                status: live.status,
                lastSeen: live.lastSeen || (c as any).lastSeen,
                profilePhoto: live.profilePhoto || c.profilePhoto,
                name: live.name || c.name,
                role: live.role || c.role
              };
            });

            const newMembers: ContactItem[] = [];
            Object.entries(presenceMap).forEach(([uid, info]) => {
              if (uid !== String(currentUid) && !seenIds.has(uid)) {
                // STRICT: Only add users whose organizationId exactly matches
                if (info.organizationId === orgId) {
                  seenIds.add(uid);
                  newMembers.push({
                    id: uid,
                    uid,
                    name: info.name || 'Member',
                    email: '',
                    role: info.role || 'ROLE_EMPLOYEE',
                    isOnline: info.isOnline,
                    status: info.status,
                    lastSeen: info.lastSeen,
                    profilePhoto: info.profilePhoto,
                  });
                }
              }
            });

            return newMembers.length > 0 ? [...updated, ...newMembers] : updated;
          });
        },
        (err) => {
          console.warn('Users presence subscription notice:', err.message);
        }
      );

      return () => {
        unsubscribe();
      };
    } catch (e) { }
  }, [currentUid, userStatus, orgId]);

  // Real-Time Conversation Activity Metadata Listener (Requirements 3 & 4)
  // Ensures newest message moves the conversation to the top across all clients
  useEffect(() => {
    if (!orgId) return;

    if (conversationListenerRef.current) {
      conversationListenerRef.current();
      conversationListenerRef.current = null;
    }

    const fbUid = firebaseAuth?.currentUser?.uid;
    if (firebaseDb && fbUid && orgId) {
      try {
        const qConversations = query(
          collection(firebaseDb, 'conversations'),
          where('organizationId', '==', orgId),
          where('participantIds', 'array-contains', fbUid)
        );

        const unsubscribe = onSnapshot(
          qConversations,
          (snapshot) => {
            const newMetaMap: Record<string, any> = {};
            const newUnreads: Record<string, number> = {};

            snapshot.docs.forEach((docSnap) => {
              const data = docSnap.data();
              let lastAt = new Date().toISOString();
              if (data.lastMessageAt?.toDate) {
                lastAt = data.lastMessageAt.toDate().toISOString();
              } else if (data.lastMessageAt?.seconds) {
                lastAt = new Date(data.lastMessageAt.seconds * 1000).toISOString();
              } else if (typeof data.lastMessageAt === 'string') {
                lastAt = data.lastMessageAt;
              } else if (data.lastMessageAtIso) {
                lastAt = data.lastMessageAtIso;
              }

              const myIds = Array.from(new Set([
                String(currentUid || ''),
                String(user?.id || ''),
                String(user?.uid || ''),
                String((user as any)?.firebaseUid || ''),
                String(user?.email || '').toLowerCase(),
                String(user?.email || '').toLowerCase().replace(/\./g, '_'),
              ].filter(Boolean)));

              let unreadForMe = 0;
              let foundNestedUnread = false;
              // 1. Nested map check (authoritative)
              if (data.unreadCounts && typeof data.unreadCounts === 'object') {
                for (const id of myIds) {
                  const safeId = id.replace(/\./g, '_');
                  if (typeof data.unreadCounts[id] === 'number') {
                    unreadForMe = Math.max(unreadForMe, data.unreadCounts[id]);
                    foundNestedUnread = true;
                  }
                  if (typeof data.unreadCounts[safeId] === 'number') {
                    unreadForMe = Math.max(unreadForMe, data.unreadCounts[safeId]);
                    foundNestedUnread = true;
                  }
                }
              }
              // 2. Flat dot-notation fallback ONLY when nested map has no matching entry
              if (!foundNestedUnread) {
                for (const id of myIds) {
                  const safeId = id.replace(/\./g, '_');
                  const flatKey = `unreadCounts.${id}`;
                  if (typeof data[flatKey] === 'number') {
                    unreadForMe = Math.max(unreadForMe, data[flatKey]);
                  }
                  const safeFlatKey = `unreadCounts.${safeId}`;
                  if (typeof data[safeFlatKey] === 'number') {
                    unreadForMe = Math.max(unreadForMe, data[safeFlatKey]);
                  }
                }
              }

              // 3. Fallback if last message was sent by someone else and not marked read
              const lastSender = String(data.lastSenderId || '');
              const isMe = myIds.includes(lastSender);
              if (!isMe && data.lastMessageIsRead === false && unreadForMe === 0) {
                unreadForMe = 1;
              }

              const canonicalConvId = String(data.conversationId || docSnap.id);
              const liveOpenConvId = useCommunicationStore.getState().currentOpenConversationId;
              // If user currently has this exact conversation open and tab visible, unread count is strictly 0
              const isOpen = Boolean(
                isAppTabActive() &&
                liveOpenConvId &&
                liveOpenConvId === canonicalConvId
              );

              const effectiveUnread = isOpen ? 0 : unreadForMe;
              const rawRevision = Number(data.unreadRevision ?? data.revision ?? 0);
              const revision = Number.isSafeInteger(rawRevision) && rawRevision >= 0 ? rawRevision : 0;

              useCommunicationStore.getState().applyUnreadUpdate({
                conversationId: canonicalConvId,
                count: effectiveUnread,
                revision,
              });

              // Key by conversation ID
              newUnreads[canonicalConvId] = effectiveUnread;

              // Also key by the other participant's ID so contact list rows map reliably
              if (Array.isArray(data.participants)) {
                data.participants.forEach((p: any) => {
                  const pid = String(p || '');
                  if (!myIds.includes(pid)) {
                    newUnreads[pid] = effectiveUnread;
                  }
                });
              }
              if (Array.isArray(data.participantUids)) {
                data.participantUids.forEach((p: any) => {
                  const pid = String(p || '');
                  if (!myIds.includes(pid)) {
                    newUnreads[pid] = effectiveUnread;
                  }
                });
              }
              if (data.targetId && !myIds.includes(String(data.targetId))) {
                newUnreads[String(data.targetId)] = effectiveUnread;
              }
              if (!isMe && lastSender) {
                newUnreads[lastSender] = effectiveUnread;
              }

              const metaObj = {
                lastMessageText: data.lastMessageText || data.lastMessage || '',
                lastMessageAt: lastAt,
                lastSenderId: data.lastSenderId,
                lastSenderName: data.lastSenderName || 'Member',
                lastMessageIsRead: Boolean(data.lastMessageIsRead),
                lastMessageStatus: data.lastMessageStatus || (data.lastMessageIsRead ? 'read' : 'sent'),
                unreadCount: effectiveUnread
              };

              newMetaMap[canonicalConvId] = metaObj;
              if (Array.isArray(data.participants)) {
                data.participants.forEach((p: any) => {
                  const pid = String(p || '');
                  if (!myIds.includes(pid)) {
                    newMetaMap[pid] = metaObj;
                  }
                });
              }
              if (data.targetId && !myIds.includes(String(data.targetId))) {
                newMetaMap[String(data.targetId)] = metaObj;
              }
              if (!isMe && lastSender) {
                newMetaMap[lastSender] = metaObj;
              }
            });

            setUnreadMap((prev) => ({ ...prev, ...newUnreads }));

            setConvMetaMap((prev) => {
              const rank: Record<string, number> = { failed: 0, pending: 1, sending: 1, sent: 2, delivered: 3, read: 4 };
              const merged = { ...prev };
              Object.entries(newMetaMap).forEach(([k, inc]) => {
                const cur = merged[k];
                if (!cur) {
                  merged[k] = inc;
                  return;
                }
                const curTime = cur.lastMessageAt ? new Date(cur.lastMessageAt).getTime() : 0;
                const incTime = inc.lastMessageAt ? new Date(inc.lastMessageAt).getTime() : 0;
                // Never let stale Firestore snapshot overwrite newer SQLite status or downgrade same message
                if (cur.lastMessageId && incTime <= curTime + 2000) {
                  const curRank = rank[String(cur.lastMessageStatus || 'sent')] ?? 2;
                  const incRank = rank[String(inc.lastMessageStatus || 'sent')] ?? 2;
                  merged[k] = {
                    ...inc,
                    ...cur,
                    lastMessageText: inc.lastMessageText || cur.lastMessageText,
                    lastMessageStatus: curRank >= incRank ? cur.lastMessageStatus : inc.lastMessageStatus,
                    lastMessageIsRead: curRank >= incRank ? cur.lastMessageIsRead : inc.lastMessageIsRead,
                  };
                } else {
                  merged[k] = inc;
                }
              });
              try {
                localStorage.setItem(`pms_conv_meta_${orgId}_${String(user?.uid || user?.id || 'anon')}`, JSON.stringify(merged));
              } catch (e) { }
              return merged;
            });
          },
          (err) => {
            console.warn('Conversations real-time subscription notice:', err.message);
          }
        );

        conversationListenerRef.current = unsubscribe;
      } catch (e) { }
    }

    // Apply authoritative conversation metadata from backend/GlobalCommunicationSyncProvider without redundant polling
    const applyConversationsPayload = (convsData: any[]) => {
      if (!Array.isArray(convsData)) return;
      const statusRank: Record<string, number> = {
        failed: 0,
        pending: 1,
        sending: 1,
        sent: 2,
        delivered: 3,
        read: 4,
      };
      const backendUnreadPatch: Record<string, number> = {};
      convsData.forEach((conv: any) => {
        const cid = String(conv.conversationId || conv.id || '');
        if (!cid) return;
        const liveOpenConvId = useCommunicationStore.getState().currentOpenConversationId;
        const isViewingNow = Boolean(liveOpenConvId && liveOpenConvId === cid && isAppTabActive());
        const effectiveUnread = isViewingNow
          ? 0
          : (Number.isSafeInteger(conv.unreadCount) && conv.unreadCount >= 0 ? conv.unreadCount : 0);
        backendUnreadPatch[cid] = effectiveUnread;
        if (
          Number.isSafeInteger(conv.unreadCount) &&
          conv.unreadCount >= 0 &&
          Number.isSafeInteger(conv.revision) &&
          conv.revision >= 0
        ) {
          useCommunicationStore.getState().applyUnreadUpdate({
            conversationId: cid,
            count: effectiveUnread,
            revision: conv.revision,
          });
        }
      });
      setUnreadMap((prev) => ({ ...prev, ...backendUnreadPatch }));
      setConvMetaMap((prev) => {
        const next = { ...prev };
        convsData.forEach((conv: any) => {
          const cid = String(conv.conversationId || conv.id || '');
          if (!cid) return;
          const cur = next[cid];
          const incomingStatus = conv.lastMessageStatus || 'sent';
          const sameMsg = cur?.lastMessageId && conv.lastMessageId && String(cur.lastMessageId) === String(conv.lastMessageId);
          const resolvedStatus = sameMsg
            ? ((statusRank[incomingStatus] ?? 2) >= (statusRank[String(cur.lastMessageStatus || 'sent')] ?? 2)
              ? incomingStatus
              : cur.lastMessageStatus)
            : incomingStatus;
          const liveOpenConvId = useCommunicationStore.getState().currentOpenConversationId;
          const isViewingNow = Boolean(liveOpenConvId && liveOpenConvId === cid && isAppTabActive());
          next[cid] = {
            ...(cur || {}),
            lastMessageId: conv.lastMessageId || cur?.lastMessageId,
            lastMessageText: conv.lastMessageText || cur?.lastMessageText || '',
            lastMessageAt: conv.lastMessageAt || cur?.lastMessageAt || new Date().toISOString(),
            lastSenderId: conv.lastSenderId || cur?.lastSenderId || '',
            lastSenderName: conv.lastSenderName || cur?.lastSenderName || '',
            lastMessageStatus: resolvedStatus,
            lastMessageIsRead: resolvedStatus === 'read',
            unreadCount: isViewingNow ? 0 : (Number.isSafeInteger(conv.unreadCount) ? conv.unreadCount : cur?.unreadCount || 0),
          };
        });
        try {
          localStorage.setItem(`pms_conv_meta_${orgId}_${String(user?.uid || user?.id || 'anon')}`, JSON.stringify(next));
        } catch { }
        return next;
      });
    };

    const hydrateBackendConversations = async () => {
      try {
        const res = await api.get('/api/messages/conversations');
        if (Array.isArray(res.data)) {
          applyConversationsPayload(res.data);
        }
      } catch { }
    };

    const onGlobalSynced = (e: Event) => {
      const convs = (e as CustomEvent)?.detail?.conversations;
      if (Array.isArray(convs)) {
        applyConversationsPayload(convs);
      }
    };
    window.addEventListener('pms-comm-conversations-synced', onGlobalSynced);

    hydrateBackendConversations();

    const sock = getSocket();
    const onGlobalConvUpdate = (conv: any) => {
      if (!conv) return;
      const cid = String(conv.conversationId || conv.id || '');
      if (!cid) return;
      setConvMetaMap((prev) => {
        const cur = prev[cid];
        const statusRank: Record<string, number> = { failed: 0, pending: 1, sending: 1, sent: 2, delivered: 3, read: 4 };
        const incomingStatus = conv.lastMessageStatus || cur?.lastMessageStatus || 'sent';
        const sameMsg = Boolean(cur?.lastMessageId && conv.lastMessageId && String(cur.lastMessageId) === String(conv.lastMessageId));
        const nextStatus = sameMsg
          ? ((statusRank[incomingStatus] ?? 2) >= (statusRank[String(cur?.lastMessageStatus || 'sent')] ?? 2)
            ? incomingStatus
            : cur?.lastMessageStatus || incomingStatus)
          : incomingStatus;
        const next = {
          ...prev,
          [cid]: {
            ...(cur || {}),
            lastMessageId: conv.lastMessageId || cur?.lastMessageId,
            lastMessageText: conv.lastMessageText || cur?.lastMessageText || '',
            lastMessageAt: conv.lastMessageAt || cur?.lastMessageAt || new Date().toISOString(),
            lastSenderId: conv.lastSenderId || cur?.lastSenderId || '',
            lastSenderName: conv.lastSenderName || cur?.lastSenderName || '',
            lastMessageStatus: nextStatus,
            lastMessageIsRead: nextStatus === 'read',
          },
        };
        try {
          localStorage.setItem(`pms_conv_meta_${orgId}_${String(user?.uid || user?.id || 'anon')}`, JSON.stringify(next));
        } catch { }
        return next;
      });
    };

    const onGlobalMsgStatus = (upd: any) => {
      if (!upd?.conversationId) return;
      const cid = String(upd.conversationId);
      setConvMetaMap((prev) => {
        const cur = prev[cid];
        if (!cur) return prev;
        if (cur.lastMessageId && upd.messageId && String(cur.lastMessageId) !== String(upd.messageId)) {
          return prev;
        }
        const statusRank: Record<string, number> = { failed: 0, pending: 1, sending: 1, sent: 2, delivered: 3, read: 4 };
        const curRank = statusRank[String(cur.lastMessageStatus || 'sent')] ?? 2;
        const incRank = statusRank[String(upd.status || 'sent')] ?? 2;
        if (incRank <= curRank) return prev;
        const next = {
          ...prev,
          [cid]: {
            ...cur,
            lastMessageStatus: upd.status,
            lastMessageIsRead: upd.status === 'read',
          },
        };
        try {
          localStorage.setItem(`pms_conv_meta_${orgId}_${String(user?.uid || user?.id || 'anon')}`, JSON.stringify(next));
        } catch { }
        return next;
      });
    };

    const onGlobalMsgNew = (incoming: any) => {
      if (!incoming?.conversationId) return;
      const cid = String(incoming.conversationId);
      const preview =
        incoming.content ||
        (incoming.messageType === 'audio'
          ? 'Voice message'
          : incoming.messageType === 'image'
            ? 'Photo'
            : incoming.fileName
              ? `Attachment: ${incoming.fileName}`
              : 'Message');
      setConvMetaMap((prev) => {
        const next = {
          ...prev,
          [cid]: {
            ...(prev[cid] || {}),
            lastMessageId: incoming.id || incoming.messageId,
            lastMessageText: preview,
            lastMessageAt: incoming.createdAt || new Date().toISOString(),
            lastSenderId: incoming.senderId || incoming.sender?.id || '',
            lastSenderName: incoming.sender?.name || 'Member',
            lastMessageStatus: incoming.status || 'sent',
            lastMessageIsRead: incoming.status === 'read',
          },
        };
        try {
          localStorage.setItem(`pms_conv_meta_${orgId}_${String(user?.uid || user?.id || 'anon')}`, JSON.stringify(next));
        } catch { }
        return next;
      });
    };

    sock?.on('conversation:update', onGlobalConvUpdate);
    sock?.on('message:status', onGlobalMsgStatus);
    sock?.on('message:new', onGlobalMsgNew);

    return () => {
      window.removeEventListener('pms-comm-conversations-synced', onGlobalSynced);
      sock?.off('conversation:update', onGlobalConvUpdate);
      sock?.off('message:status', onGlobalMsgStatus);
      sock?.off('message:new', onGlobalMsgNew);
      if (conversationListenerRef.current) {
        conversationListenerRef.current();
        conversationListenerRef.current = null;
      }
    };
  }, [orgId, currentUid, socketConnected]);

  // Real-Time Activity Handlers (Typing, Recording audio, Sending attachment)
  const handleActivityChange = useCallback(
    (activity: 'typing' | 'recording' | 'uploading' | null) => {
      if (!selectedConversationId) return;
      const targetRecipient = selectedConversationType === 'dm' && selectedUserId ? String(selectedUserId) : undefined;
      emitSocketActivity(selectedConversationId, activity, targetRecipient);
    },
    [selectedConversationId, selectedConversationType, selectedUserId]
  );

  const handleUserTyping = useCallback(() => {
    if (!selectedConversationId || !currentUid) return;

    const targetRecipient = selectedConversationType === 'dm' && selectedUserId ? String(selectedUserId) : undefined;
    emitSocketActivity(selectedConversationId, 'typing', targetRecipient);

    if (typingTimerRef.current) {
      clearTimeout(typingTimerRef.current);
    }

    typingTimerRef.current = setTimeout(() => {
      emitSocketActivity(selectedConversationId, null, targetRecipient);
    }, 2500);

    if (!firebaseDb) return;
    try {
      const typingDocRef = doc(firebaseDb, 'typing', `${selectedConversationId}_${currentUid}`);
      setDoc(
        typingDocRef,
        {
          conversationId: selectedConversationId,
          userId: String(currentUid),
          userName: user?.name || 'Someone',
          organizationId: orgId,
          isTyping: true,
          updatedAt: serverTimestamp()
        },
        { merge: true }
      ).catch(() => { });
    } catch { }
  }, [selectedConversationId, selectedConversationType, selectedUserId, currentUid, user?.name, orgId]);

  const clearUserTyping = useCallback(() => {
    if (!selectedConversationId || !currentUid) return;
    if (typingTimerRef.current) {
      clearTimeout(typingTimerRef.current);
      typingTimerRef.current = null;
    }
    const targetRecipient = selectedConversationType === 'dm' && selectedUserId ? String(selectedUserId) : undefined;
    emitSocketActivity(selectedConversationId, null, targetRecipient);
    if (!firebaseDb) return;
    try {
      const typingDocRef = doc(firebaseDb, 'typing', `${selectedConversationId}_${currentUid}`);
      setDoc(
        typingDocRef,
        {
          organizationId: orgId,
          isTyping: false,
          updatedAt: serverTimestamp()
        },
        { merge: true }
      ).catch(() => { });
    } catch (e) { }
  }, [selectedConversationId, currentUid, orgId]);

  // Real-time listener for typing indicator in active conversation
  useEffect(() => {
    const fbUid = firebaseAuth?.currentUser?.uid;
    if (!firebaseDb || !fbUid || !orgId || !selectedConversationId) {
      setTypingUserInActiveConv(null);
      return;
    }

    try {
      const qTyping = query(
        collection(firebaseDb, 'typing'),
        where('organizationId', '==', orgId),
        where('conversationId', '==', selectedConversationId)
      );

      const unsub = onSnapshot(
        qTyping,
        (snapshot) => {
          const now = Date.now();
          let activeTyper: string | null = null;

          snapshot.docs.forEach((d) => {
            const data = d.data();
            if (data.organizationId && data.organizationId !== orgId) return;
            if (String(data.userId) !== String(currentUid) && data.isTyping === true) {
              let updatedMs = 0;
              if (data.updatedAt?.toMillis) {
                updatedMs = data.updatedAt.toMillis();
              } else if (data.updatedAt?.seconds) {
                updatedMs = data.updatedAt.seconds * 1000;
              } else if (data.updatedAt) {
                updatedMs = new Date(data.updatedAt).getTime();
              }

              // Verify freshness within 6 seconds
              if (updatedMs === 0 || now - updatedMs < 6000) {
                activeTyper = data.userName || 'Teammate';
              }
            }
          });

          setTypingUserInActiveConv(activeTyper);
        },
        () => {
          setTypingUserInActiveConv(null);
        }
      );

      return () => {
        unsub();
        clearUserTyping();
      };
    } catch (e) {
      return () => { };
    }
  }, [selectedConversationId, currentUid, clearUserTyping]);

  // Handle external navigation directly to a contact chat
  useEffect(() => {
    if (chatContactId !== null) {
      handleSelectConversation('dm', chatContactId);
      setChatContactId(null);
    }
  }, [chatContactId]);

  // 2. CONVERSATION SELECTION HANDLER (Requirements 2, 5, 6, 7 & 8)
  const handleSelectConversation = (
    type: 'channel' | 'dm' | 'team' | 'ai',
    targetId: string | number
  ) => {
    // Security check for private leadership channels
    if (type === 'channel' && String(targetId) === 'leadership-private') {
      const isAuthorized = userRoleNorm === 'ROLE_ADMIN' || userRoleNorm === 'ROLE_MANAGER';
      if (!isAuthorized) {
        showToast('Access restricted: Private leadership channel requires Admin or Team Leader privileges.');
        return;
      }
    }

    // Compute deterministic conversationId; if already open, do not wipe messages or spin forever
    const convId = getConversationId(type, orgId, targetId, currentUid);
    if (convId === selectedConversationId) {
      setMobileView('chat');
      return;
    }

    // Step 1: Synchronously cancel any active listener to isolate previous chat immediately (Requirement 5)
    if (firestoreUnsubscribeRef.current) {
      firestoreUnsubscribeRef.current();
      firestoreUnsubscribeRef.current = null;
    }

    // Save current conversation messages in memory cache before switching for instant back-and-forth rendering
    if (selectedConversationId && messages.length > 0) {
      messagesCacheRef.current[selectedConversationId] = messages;
    }

    // Step 2: Synchronously load cached messages for target chat (zero blank/spinner flash) or clear if uncached
    let nextInitialMessages: ChatMessage[] | null = messagesCacheRef.current[convId] || null;
    if (!nextInitialMessages) {
      try {
        const raw = localStorage.getItem(`pms_chat_cache_${orgId}_${String(currentUid || 'anon')}_${convId}`);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed) && parsed.length > 0 && parsed.every((m: any) => !m.conversationId || m.conversationId === convId)) {
            const filtered = type === 'ai'
              ? parsed
              : parsed.filter((m: any) => {
                  const idStr = String(m.id || '');
                  return idStr.startsWith('msg_') || idStr.startsWith('temp_') || idStr.startsWith('gen-init-');
                });
            nextInitialMessages = mergeMessages([], filtered, convId);
            if (nextInitialMessages.length > 0) {
              messagesCacheRef.current[convId] = nextInitialMessages;
            }
          }
        }
      } catch { }
    }

    if (nextInitialMessages && nextInitialMessages.length > 0) {
      setMessages(nextInitialMessages);
      setIsLoadingMessages(false);
    } else {
      setMessages([]);
      setIsLoadingMessages(type !== 'ai');
    }
    setShowThreadSearch(false);
    setMessageSearchQuery('');

    setSelectedConversationType(type);
    setSelectedConversationId(convId);

    if (type === 'channel') {
      setSelectedChannelId(targetId);
      setSelectedTeamId(null);
      setSelectedUserId(null);
    } else if (type === 'team') {
      setSelectedTeamId(targetId);
      setSelectedChannelId(null);
      setSelectedUserId(null);
    } else if (type === 'dm') {
      setSelectedUserId(targetId);
      setSelectedChannelId(null);
      setSelectedTeamId(null);
    } else if (type === 'ai') {
      setSelectedUserId(AI_ASSISTANT_ID);
      setSelectedChannelId(null);
      setSelectedTeamId(null);
    }

    setMobileView('chat');
    if (searchParams.get('conv') !== convId) {
      setSearchParams({ conv: convId }, { replace: Boolean(searchParams.get('conv')) });
    }
  };

  // 3. REAL-TIME FIRESTORE MESSAGE LISTENER & SYNC (Requirements 4, 5, 6, 8, 44)
  useEffect(() => {
    if (!selectedConversationId) {
      setMessages([]);
      setIsLoadingMessages(false);
      return;
    }

    if (firestoreUnsubscribeRef.current) {
      firestoreUnsubscribeRef.current();
      firestoreUnsubscribeRef.current = null;
    }

    const memCached = messagesCacheRef.current[selectedConversationId];
    if (memCached && memCached.length > 0) {
      setMessages(memCached);
      setIsLoadingMessages(false);
    } else {
      setIsLoadingMessages(selectedConversationType !== 'ai');
    }

    // Verify local cache: strictly scoped by orgId + verified currentUid + selectedConversationId
    const localCacheKey = `pms_chat_cache_${orgId}_${String(currentUid || 'anon')}_${selectedConversationId}`;
    try {
      const cached = localStorage.getItem(localCacheKey);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const isValid = parsed.every((m: any) => !m.conversationId || m.conversationId === selectedConversationId);
          if (isValid) {
            setMessages(mergeMessages([], parsed, selectedConversationId));
          } else {
            // Contaminated cache detected -> purge immediately
            localStorage.removeItem(localCacheKey);
            setMessages([]);
          }
        } else {
          setMessages([]);
        }
      } else {
        if (selectedConversationType === 'ai') {
          const aiInitial: ChatMessage[] = [
            {
              id: 'ai-init-9001',
              conversationId: selectedConversationId,
              organizationId: orgId,
              content: `Hello ${user?.name || 'there'}! I am your Project AI Assistant. How can I assist your team in ${activeOrganization?.organizationName || 'the workspace'} today? You can ask me to summarize tasks, draft sprint goals, or verify documents.`,
              sender: { id: AI_ASSISTANT_ID, name: 'Project AI Assistant', role: 'AI Assistant', profilePhoto: AI_CONTACT.profilePhoto },
              createdAt: new Date(Date.now() - 3600000 * 2).toISOString(),
              isRead: true
            }
          ];
          setMessages(aiInitial);
        } else {
          setMessages([]);
        }
      }
    } catch (e) {
      setMessages([]);
    }

    // Set up Firestore realtime listener for active conversation when Firebase Auth is ready
    firestoreMessagesHealthyRef.current = false;
    try {
      const fbUid = firebaseAuth?.currentUser?.uid;
      if (firebaseDb && fbUid && orgId && selectedConversationId) {
        const handleMessagesSnapshot = (snapshot: any) => {
          firestoreMessagesHealthyRef.current = true;
          setIsLoadingMessages(false);
          if (!snapshot.empty) {
            const unreadDocIdsToMark: string[] = [];
            const seenMsgIds = new Set<string>();
            const loadedMessages: ChatMessage[] = [];

            const myOwnIds = Array.from(new Set([
              String(currentUid || ''),
              String(user?.id || ''),
              String(user?.uid || ''),
              String((user as any)?.firebaseUid || ''),
              String(user?.email || '').toLowerCase(),
            ].filter(Boolean)));

            snapshot.docs.forEach((docSnap: any) => {
              const data = docSnap.data();

              // STRICT ISOLATION GUARD: Verify conversationId matches exactly
              if (data.conversationId && data.conversationId !== selectedConversationId) {
                return;
              }

              // Organization verification guard (Requirement 10)
              if (data.organizationId && orgId && data.organizationId !== orgId) {
                return;
              }

              if (seenMsgIds.has(docSnap.id)) return;
              seenMsgIds.add(docSnap.id);

              const createdAtRaw = data.createdAt;
              let createdAtStr = new Date().toISOString();
              if (typeof createdAtRaw === 'string') {
                createdAtStr = createdAtRaw;
              } else if (createdAtRaw && typeof createdAtRaw.toDate === 'function') {
                createdAtStr = createdAtRaw.toDate().toISOString();
              } else if (createdAtRaw && createdAtRaw.seconds) {
                createdAtStr = new Date(createdAtRaw.seconds * 1000).toISOString();
              }

              const senderUid = String(data.senderId || '');
              const isMe = myOwnIds.includes(senderUid);
              const readByList: string[] = Array.isArray(data.readBy)
                ? data.readBy.map((r: any) => String(r?.userId || r || '')).filter(Boolean)
                : [];
              const isRead =
                data.status === 'read' ||
                data.isRead === true ||
                (readByList.length > 0 && readByList.some((r) => r !== senderUid));

              // Mark received unread message as read ONLY when recipient actively views in foreground tab
              if (!isMe && !isRead && !readByList.some((r) => myOwnIds.includes(r)) && isAppTabActive()) {
                unreadDocIdsToMark.push(docSnap.id);
              }

              loadedMessages.push({
                id: docSnap.id,
                messageId: docSnap.id,
                clientTempId: data.clientTempId || undefined,
                conversationId: data.conversationId || selectedConversationId,
                organizationId: data.organizationId || orgId,
                senderId: senderUid,
                receiverId: data.receiverId || data.recipientId,
                recipientId: data.recipientId || data.receiverId,
                content: data.text || data.content || data.message || '',
                text: data.text || data.content || data.message || '',
                status: isRead ? 'read' : (data.status || 'sent'),
                sentAt: data.sentAt || createdAtStr,
                deliveredAt: data.deliveredAt || null,
                readAt: data.readAt || null,
                deliveredTo: Array.isArray(data.deliveredTo) ? data.deliveredTo : [],
                readBy: Array.isArray(data.readBy) ? data.readBy : readByList,
                type: data.type || data.messageType || 'text',
                messageType: data.messageType || data.type || 'text',
                sender: {
                  id: senderUid,
                  name: data.senderName || 'Member',
                  profilePhoto: data.senderPhoto,
                  role: data.senderRole
                },
                createdAt: createdAtStr,
                fileUrl: data.fileUrl,
                fileName: data.fileName,
                fileType: data.fileType,
                fileSize: data.fileSize,
                isRead,
                isPinned: Boolean(data.isPinned),
                isEdited: data.isEdited || false,
                isDeleted: data.isDeleted || false,
                replyTo: data.replyTo || null,
                reactions: data.reactions || {}
              });
            });

            loadedMessages.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
            const trimmedMessages = loadedMessages.length > 60 ? loadedMessages.slice(-60) : loadedMessages;

            setMessages((prev) => {
              const merged = mergeMessages(prev, trimmedMessages, selectedConversationId);
              try {
                localStorage.setItem(localCacheKey, JSON.stringify(merged));
              } catch (e) { }
              return merged;
            });

            if (trimmedMessages.length > 0) {
              const latest = trimmedMessages[trimmedMessages.length - 1];
              const latestStatus = latest.isRead ? 'read' : (latest.status || 'sent');
              setConvMetaMap((prev) => {
                const cur = prev[selectedConversationId];
                if (!cur) return prev;
                const rank: Record<string, number> = { failed: 0, pending: 1, sending: 1, sent: 2, delivered: 3, read: 4 };
                if ((rank[String(latestStatus)] ?? 2) <= (rank[String(cur.lastMessageStatus || 'sent')] ?? 2)) {
                  return prev;
                }
                return {
                  ...prev,
                  [selectedConversationId]: {
                    ...cur,
                    lastMessageStatus: latestStatus,
                    lastMessageIsRead: latestStatus === 'read',
                  },
                };
              });
            }

            if (unreadDocIdsToMark.length > 0 && isAppTabActive()) {
              const lastUnreadId = unreadDocIdsToMark[unreadDocIdsToMark.length - 1];
              if (lastAckedReadMsgIdRef.current !== lastUnreadId) {
                lastAckedReadMsgIdRef.current = lastUnreadId;
                void markConversationReadRealtime(selectedConversationId, lastUnreadId).catch(() => {
                  lastAckedReadMsgIdRef.current = null;
                });
              }
            }
          } else {
            setMessages((prev) => prev.filter((m) => m.conversationId === selectedConversationId));
          }
        };

        const q = query(
          collection(firebaseDb, 'messages'),
          where('organizationId', '==', orgId),
          where('conversationId', '==', selectedConversationId),
          orderBy('createdAt', 'desc'),
          limit(50)
        );

        const unsubscribe = onSnapshot(
          q,
          handleMessagesSnapshot,
          (err: any) => {
            console.warn('Firestore messages subscription notice:', err.message);
            firestoreMessagesHealthyRef.current = false;
            setIsLoadingMessages(false);
            // If composite index is missing, fall back to an index-free equality-only Firestore listener
            if (err?.code === 'failed-precondition' && firebaseDb) {
              try {
                const qFallback = query(
                  collection(firebaseDb, 'messages'),
                  where('organizationId', '==', orgId),
                  where('conversationId', '==', selectedConversationId)
                );
                firestoreUnsubscribeRef.current = onSnapshot(
                  qFallback,
                  handleMessagesSnapshot,
                  () => {
                    firestoreMessagesHealthyRef.current = false;
                  }
                );
              } catch { }
            }
          }
        );

        firestoreUnsubscribeRef.current = unsubscribe;
      } else {
        setIsLoadingMessages(false);
      }
    } catch (err) {
      console.warn('Could not establish Firestore listener:', err);
      firestoreMessagesHealthyRef.current = false;
      setIsLoadingMessages(false);
    }

    // Cleanup on conversation change or unmount (Requirement 5 & 44)
    return () => {
      if (firestoreUnsubscribeRef.current) {
        firestoreUnsubscribeRef.current();
        firestoreUnsubscribeRef.current = null;
      }
    };
  }, [selectedConversationId, selectedConversationType, selectedChannelId, orgId, currentUid, user?.name, activeOrganization?.organizationName]);

  // 3B. SOCKET.IO + BACKEND REST REAL-TIME SYNC FOR ACTIVE CONVERSATION
  useEffect(() => {
    if (!selectedConversationId || selectedConversationType === 'ai') return;

    let cancelled = false;
    const controller = new AbortController();
    joinConversationRoom(selectedConversationId);
    setFirstUnreadMsgId(null);

    const acknowledgeConversationRead = async (convId: string, lastReadMessageId?: string) => {
      if (!user || !currentUid || currentUid === 'unknown-user' || !convId?.trim()) {
        return;
      }
      try {
        const result = await markConversationReadRealtime(convId, lastReadMessageId);
        if (
          !cancelled &&
          result &&
          result.conversationId === convId &&
          Number.isSafeInteger(result.revision)
        ) {
          useCommunicationStore.getState().applyUnreadUpdate({
            conversationId: result.conversationId,
            count: result.unreadCount,
            revision: result.revision,
          });
          setUnreadMap((prev) => ({ ...prev, [convId]: result.unreadCount }));
        }
      } catch (err) {
        console.error('Read acknowledgement failed:', err);
      }
    };

    const loadBackendMessages = async () => {
      try {
        const res = await api.get(
          `/api/messages/conversations/${encodeURIComponent(selectedConversationId)}/messages?limit=60`,
          { signal: controller.signal }
        );
        if (cancelled || controller.signal.aborted || !Array.isArray(res.data)) return;

        const rows = res.data as ChatMessage[];
        const hdrHasMore = String(res.headers?.['x-has-more'] ?? '').toLowerCase();
        setHasMoreOlder(hdrHasMore ? hdrHasMore === 'true' : rows.length >= 60);

        if (rows.length > 0) {
          const firstUnread = rows.find((m) => {
            const sId = String(m.senderId || m.sender?.id || '');
            const isOwn = sId === String(currentUid) || sId === String(user?.id);
            const rBy = Array.isArray(m.readBy) ? m.readBy.map((r: any) => String(r?.userId || r)) : [];
            return !isOwn && !rBy.includes(String(currentUid)) && !rBy.includes(String(user?.id));
          });
          if (firstUnread) setFirstUnreadMsgId(firstUnread.id);

          setMessages((prev) => {
            const retainedPrev = prev.filter((m) => {
              if (m.conversationId && m.conversationId !== selectedConversationId) return false;
              const idStr = String(m.id);
              return idStr.startsWith('msg_') || idStr.startsWith('temp_') || idStr.startsWith('gen-init-');
            });
            return mergeMessages(retainedPrev, rows, selectedConversationId);
          });
        }

        if (isAppTabActive() && rows.length > 0) {
          const lastMsgId = String(rows[rows.length - 1].id);
          await acknowledgeConversationRead(selectedConversationId, lastMsgId);
        }
      } catch { } finally {
        if (!cancelled) setIsLoadingMessages(false);
      }
    };

    loadBackendMessages();

    const sock = getSocket();
    const onMessageNew = (incoming: any) => {
      if (!incoming || String(incoming.conversationId) !== String(selectedConversationId)) return;
      setMessages((prev) => mergeMessages(prev, [incoming], selectedConversationId));

      const sId = String(incoming.senderId || incoming.sender?.id || '');
      const myIds = [
        String(currentUid || ''),
        String(user?.id || ''),
        String(user?.uid || ''),
        String((user as any)?.firebaseUid || ''),
        String(user?.email || '').toLowerCase(),
      ].filter(Boolean);
      const isOwn = myIds.includes(sId);
      if (!isOwn && isAppTabActive()) {
        void acknowledgeConversationRead(selectedConversationId, String(incoming.id));
      }
    };

    const onMessageStatus = (upd: any) => {
      if (!upd || String(upd.conversationId) !== String(selectedConversationId)) return;
      setMessages((prev) =>
        prev.map((m) => {
          if (String(m.id) !== String(upd.messageId)) return m;
          const nextStatus = pickHigherMessageStatus(m.status, upd.status || m.status);
          return {
            ...m,
            status: nextStatus as any,
            isRead: nextStatus === 'read' ? true : m.isRead,
            deliveredAt: upd.deliveredAt || m.deliveredAt,
            readAt: upd.readAt || m.readAt,
            deliveredTo: upd.deliveredTo || m.deliveredTo,
            readBy: upd.readBy || m.readBy,
          };
        })
      );
      setConvMetaMap((prev) => {
        const cur = prev[selectedConversationId];
        if (!cur) return prev;
        if (cur.lastMessageId && upd.messageId && String(cur.lastMessageId) !== String(upd.messageId)) {
          return prev;
        }
        const nextStatus = pickHigherMessageStatus(cur.lastMessageStatus, upd.status || cur.lastMessageStatus);
        if (nextStatus === cur.lastMessageStatus) return prev;
        return {
          ...prev,
          [selectedConversationId]: {
            ...cur,
            lastMessageStatus: nextStatus,
            lastMessageIsRead: nextStatus === 'read' ? true : cur.lastMessageIsRead,
          },
        };
      });
    };

    const onMessageUpdated = (updated: any) => {
      if (!updated || String(updated.conversationId) !== String(selectedConversationId)) return;
      setMessages((prev) =>
        prev.map((m) => (String(m.id) === String(updated.id) ? { ...m, ...updated } : m))
      );
    };

    const onDeletedForMe = (info: any) => {
      if (!info || String(info.conversationId) !== String(selectedConversationId)) return;
      setMessages((prev) => prev.filter((m) => String(m.id) !== String(info.messageId)));
    };

    const onOutboxFlushed = (e: any) => {
      const detail = e?.detail;
      if (!detail?.clientTempId || !detail?.message) return;
      if (String(detail.message.conversationId) !== String(selectedConversationId)) return;
      setMessages((prev) =>
        mergeMessages(
          prev,
          [{ ...detail.message, clientTempId: detail.message.clientTempId || detail.clientTempId }],
          selectedConversationId
        )
      );
    };

    const onConversationUpdate = (conv: any) => {
      if (!conv) return;
      const cid = String(conv.conversationId || conv.id || '');
      if (!cid) return;
      setConvMetaMap((prev) => ({
        ...prev,
        [cid]: {
          ...(prev[cid] || {}),
          lastMessageText: conv.lastMessageText || prev[cid]?.lastMessageText || '',
          lastMessageAt: conv.lastMessageAt || prev[cid]?.lastMessageAt || new Date().toISOString(),
          lastSenderId: conv.lastSenderId || prev[cid]?.lastSenderId || '',
          lastSenderName: conv.lastSenderName || prev[cid]?.lastSenderName || '',
          lastMessageStatus: conv.lastMessageStatus || prev[cid]?.lastMessageStatus || 'sent',
          lastMessageIsRead: conv.lastMessageStatus === 'read',
        },
      }));
    };

    sock?.on('message:new', onMessageNew);
    sock?.on('message:status', onMessageStatus);
    sock?.on('message:updated', onMessageUpdated);
    sock?.on('message:deleted_for_me', onDeletedForMe);
    sock?.on('conversation:update', onConversationUpdate);
    window.addEventListener('pms-comm-outbox-flushed', onOutboxFlushed);

    const fallbackPollTimer = window.setInterval(() => {
      if (cancelled || !isAppTabActive()) return;
      if (!firestoreMessagesHealthyRef.current && !getSocket()?.connected) {
        void loadBackendMessages();
      }
    }, 3000);

    const handleReturnToTab = () => {
      if (cancelled || !isAppTabActive() || !selectedConversationId) return;
      const latestInCache = messagesCacheRef.current[selectedConversationId];
      const latestMsg = Array.isArray(latestInCache) && latestInCache.length > 0
        ? latestInCache[latestInCache.length - 1]
        : null;
      if (latestMsg && latestMsg.id && !String(latestMsg.id).startsWith('temp_')) {
        void acknowledgeConversationRead(selectedConversationId, String(latestMsg.id));
      }
    };

    window.addEventListener('visibilitychange', handleReturnToTab);
    window.addEventListener('focus', handleReturnToTab);

    return () => {
      cancelled = true;
      window.clearInterval(fallbackPollTimer);
      window.removeEventListener('visibilitychange', handleReturnToTab);
      window.removeEventListener('focus', handleReturnToTab);
      controller.abort();
      leaveConversationRoom(selectedConversationId);
      sock?.off('message:new', onMessageNew);
      sock?.off('message:status', onMessageStatus);
      sock?.off('message:updated', onMessageUpdated);
      sock?.off('message:deleted_for_me', onDeletedForMe);
      sock?.off('conversation:update', onConversationUpdate);
      window.removeEventListener('pms-comm-outbox-flushed', onOutboxFlushed);
    };
  }, [selectedConversationId, selectedConversationType, currentUid, user?.id, socketConnected]);

  // Pagination: load older messages cleanly with cursor + scroll-position preservation
  const handleLoadOlderMessages = async () => {
    if (!selectedConversationId || isLoadingOlder || messages.length === 0) return;
    const oldest = messages[0];
    if (!oldest?.createdAt) return;
    setIsLoadingOlder(true);
    const prevScrollHeight = messageFeedRef.current?.scrollHeight || 0;
    try {
      const res = await api.get(
        `/api/messages/conversations/${encodeURIComponent(selectedConversationId)}/messages?limit=50&before=${encodeURIComponent(oldest.createdAt)}`
      );
      if (Array.isArray(res.data) && res.data.length > 0) {
        const hdrHasMore = String(res.headers?.['x-has-more'] ?? '').toLowerCase();
        setHasMoreOlder(hdrHasMore ? hdrHasMore === 'true' : res.data.length >= 50);
        setMessages((prev) => {
          const existingIds = new Set(prev.map((m) => String(m.id)));
          const older = (res.data as ChatMessage[]).filter((m) => !existingIds.has(String(m.id)));
          return [...older, ...prev];
        });
        requestAnimationFrame(() => {
          if (messageFeedRef.current) {
            const newScrollHeight = messageFeedRef.current.scrollHeight;
            messageFeedRef.current.scrollTop += Math.max(0, newScrollHeight - prevScrollHeight);
          }
        });
      } else {
        setHasMoreOlder(false);
      }
    } catch { } finally {
      setIsLoadingOlder(false);
    }
  };

  // Scroll to bottom when messages update & mirror latest authoritative message status into left sidebar
  useEffect(() => {
    if (selectedConversationId) {
      const cacheKeys = Object.keys(messagesCacheRef.current);
      if (cacheKeys.length >= 15 && !messagesCacheRef.current[selectedConversationId]) {
        delete messagesCacheRef.current[cacheKeys[0]];
      }
      messagesCacheRef.current[selectedConversationId] = messages.slice(-60);
    }
    const isInitialConvSwitch = lastScrolledConvRef.current !== selectedConversationId;
    if (messages.length > 0) {
      lastScrolledConvRef.current = selectedConversationId || null;
      messagesEndRef.current?.scrollIntoView({ behavior: isInitialConvSwitch ? 'auto' : 'smooth' });
    }
    if (!selectedConversationId || selectedConversationType === 'ai' || messages.length === 0) return;

    const latest = messages[messages.length - 1];
    if (!latest || String(latest.conversationId || selectedConversationId) !== String(selectedConversationId)) return;

    const resolvedStatus = latest.isRead ? 'read' : (latest.status || 'sent');
    setConvMetaMap((prev) => {
      const cur = prev[selectedConversationId];
      if (
        cur &&
        String(cur.lastMessageId || '') === String(latest.id) &&
        cur.lastMessageStatus === resolvedStatus &&
        cur.lastMessageIsRead === (resolvedStatus === 'read')
      ) {
        return prev;
      }
      const next = {
        ...prev,
        [selectedConversationId]: {
          ...(cur || {}),
          lastMessageId: latest.id,
          lastMessageText: latest.isDeleted
            ? 'This message was deleted'
            : latest.content || latest.fileName || cur?.lastMessageText || '',
          lastMessageAt: latest.createdAt || cur?.lastMessageAt || new Date().toISOString(),
          lastSenderId: latest.senderId || latest.sender?.id || cur?.lastSenderId || '',
          lastSenderName: latest.sender?.name || cur?.lastSenderName || 'Member',
          lastMessageStatus: resolvedStatus,
          lastMessageIsRead: resolvedStatus === 'read',
        },
      };
      try {
        localStorage.setItem(`pms_conv_meta_${orgId}_${String(user?.uid || user?.id || 'anon')}`, JSON.stringify(next));
      } catch { }
      return next;
    });
  }, [messages, selectedConversationId, selectedConversationType, orgId]);

  // 4. SEND MESSAGE HANDLER WITH FIRESTORE PERSISTENCE (Requirements 3, 7, 8, 10, 13, 14)
  const handleSendMessage = async (content: string, fileAttachment?: { name: string; url: string; size: number }) => {
    if (!content.trim() && !fileAttachment) return;
    if (!selectedConversationId) return;

    // Handle Edit Mode (with rollback on authorization/window failure)
    if (editingMessage) {
      const editId = String(editingMessage.id);
      const prevMsgSnapshot = { ...editingMessage };
      setMessages((prev) =>
        prev.map((m) => (String(m.id) === editId ? { ...m, content, text: content, isEdited: true } : m))
      );
      setEditingMessage(null);

      try {
        const sock = getSocket();
        let editOk = false;
        let editErrMsg = '';
        if (sock?.connected) {
          const ack = await new Promise<any>((resolve) => {
            const timer = setTimeout(() => resolve(null), 3500);
            sock.emit('message:edit', { messageId: editId, content }, (resp: any) => {
              clearTimeout(timer);
              resolve(resp);
            });
          });
          if (ack?.ok) {
            editOk = true;
          } else if (ack?.error) {
            editErrMsg = ack.error;
          }
        }
        if (!editOk && !editErrMsg && !editId.startsWith('temp_')) {
          await api.put(`/api/messages/${encodeURIComponent(editId)}/edit`, { content });
          editOk = true;
        }
        if (!editOk && editErrMsg) {
          throw new Error(editErrMsg);
        }
        if (firebaseDb && !editId.startsWith('temp_')) {
          await updateDoc(doc(firebaseDb, 'messages', editId), {
            content,
            text: content,
            message: content,
            isEdited: true,
            updatedAt: serverTimestamp()
          }).catch(() => {});
        }
        showToast('Message updated');
      } catch (err: any) {
        setMessages((prev) =>
          prev.map((m) => (String(m.id) === editId ? prevMsgSnapshot : m))
        );
        showToast(err?.response?.data?.message || err?.message || 'Unable to edit message');
      }
      return;
    }

    const tempId = `temp_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
    const nowIso = new Date().toISOString();

    const targetUserId = selectedConversationType === 'dm' ? String(selectedUserId) : null;
    const participants = selectedConversationType === 'dm'
      ? Array.from(new Set([
        String(currentUid),
        String(user?.id || ''),
        String(user?.uid || ''),
        String((user as any)?.firebaseUid || ''),
        String(user?.email || '').toLowerCase(),
        String(selectedUserId || ''),
        String(targetUserId || ''),
        String(activeContactObj?.id || ''),
        String(activeContactObj?.uid || ''),
        String((activeContactObj as any)?.firebaseUid || ''),
        String((activeContactObj as any)?.sqlId || ''),
        String(activeContactObj?.email || '').toLowerCase()
      ].filter(Boolean)))
      : [];

    const isImageAttachment = Boolean(
      fileAttachment && (
        fileAttachment.name.match(/\.(png|jpe?g|webp|gif|svg|bmp)$/i) ||
        fileAttachment.url?.startsWith('data:image/') ||
        fileAttachment.url?.match(/\.(png|jpe?g|webp|gif|svg|bmp)($|\?)/i)
      )
    );
    const isVoiceAttachment = Boolean(
      fileAttachment && (
        fileAttachment.name.endsWith('.webm') ||
        fileAttachment.name.match(/\.(mp3|wav|ogg|m4a)$/i) ||
        fileAttachment.url?.startsWith('data:audio/')
      )
    );

    const msgType = fileAttachment ? (isVoiceAttachment ? 'audio' : isImageAttachment ? 'image' : 'file') : 'text';
    const fileMime = fileAttachment
      ? (isImageAttachment
        ? 'image/jpeg'
        : isVoiceAttachment
          ? 'audio/webm'
          : fileAttachment.name.endsWith('.pdf')
            ? 'application/pdf'
            : 'application/octet-stream')
      : null;

    const isCurrentlyOffline = !navigator.onLine || isOffline;
    const newMsg: ChatMessage = {
      id: tempId,
      messageId: tempId,
      clientTempId: tempId,
      conversationId: selectedConversationId,
      organizationId: orgId,
      senderId: String(currentUid),
      receiverId: targetUserId || undefined,
      recipientId: targetUserId || undefined,
      content,
      text: content,
      message: content,
      status: 'pending',
      sentAt: null,
      deliveredAt: null,
      readAt: null,
      type: msgType,
      messageType: msgType,
      sender: {
        id: currentUid as any,
        name: user?.name || 'You',
        profilePhoto: user?.profilePhoto,
        role: user?.role
      },
      createdAt: nowIso,
      fileUrl: fileAttachment?.url,
      fileName: fileAttachment?.name,
      fileType: fileMime || undefined,
      fileSize: fileAttachment?.size,
      isRead: false,
      replyTo: replyToMessage
        ? { id: replyToMessage.id, senderName: replyToMessage.sender?.name || (replyToMessage as any).senderName || 'Deleted User', content: replyToMessage.content }
        : null
    };

    // Immediate optimistic local update with pending Clock icon state
    setMessages((prev) => {
      const next = mergeMessages(prev, [newMsg], selectedConversationId);
      try {
        localStorage.setItem(`pms_chat_cache_${orgId}_${String(currentUid || 'anon')}_${selectedConversationId}`, JSON.stringify(next));
      } catch (e) { }
      return next;
    });

    setReplyToMessage(null);
    clearUserTyping();

    if (settings.soundEnabled) {
      playChime();
    }

    const convPreview = content || (fileAttachment ? (isVoiceAttachment ? '🎙️ Voice message' : isImageAttachment ? '📷 Photo' : `Attachment: ${fileAttachment.name}`) : 'File shared');

    setConvMetaMap((prev) => {
      const next = {
        ...prev,
        [selectedConversationId]: {
          lastMessageText: convPreview,
          lastMessageAt: nowIso,
          lastSenderId: String(currentUid),
          lastSenderName: user?.name || 'You',
          lastMessageIsRead: selectedConversationType === 'ai',
          lastMessageStatus: 'pending',
        }
      };
      try {
        localStorage.setItem(`pms_conv_meta_${orgId}_${String(user?.uid || user?.id || 'anon')}`, JSON.stringify(next));
      } catch (e) { }
      return next;
    });

    const groupParticipantIds =
      selectedConversationType === 'dm'
        ? participants
        : Array.from(
          new Set([
            String(currentUid),
            ...contacts.filter((c) => c.id !== AI_ASSISTANT_ID).flatMap((c) => [String(c.uid || c.id), String(c.id)].filter(Boolean)),
          ])
        );

    const socketPayload = {
      clientTempId: tempId,
      conversationId: selectedConversationId,
      conversationType: selectedConversationType || 'dm',
      recipientId: targetUserId,
      participantIds: groupParticipantIds,
      content,
      messageType: msgType,
      fileUrl: fileAttachment?.url || null,
      fileName: fileAttachment?.name || null,
      fileType: fileMime,
      fileSize: fileAttachment?.size || null,
      replyTo: replyToMessage
        ? { id: replyToMessage.id, senderName: replyToMessage.sender?.name || (replyToMessage as any).senderName || 'Deleted User', content: replyToMessage.content }
        : null,
      title: activeChannelObj?.name || activeTeamObj?.name || activeContactObj?.name || 'Conversation',
      senderPhoto: user?.profilePhoto || null,
    };

    if (isCurrentlyOffline) {
      if (selectedConversationType !== 'ai') {
        enqueueOutboxMessage(orgId, socketPayload, String(currentUid));
      }
      showToast('Offline: message queued and will send automatically on reconnect.');
      return;
    }

    // Primary Real-Time Dispatch via Socket.IO / Backend REST (non-AI conversations)
    if (selectedConversationType !== 'ai') {
      const rtResult = await sendRealtimeMessage(socketPayload);
      if (rtResult.ok && rtResult.message) {
        const srv = rtResult.message;
        const reconciledMsg: ChatMessage = {
          ...srv,
          clientTempId: srv.clientTempId || tempId,
        };
        setMessages((prev) => {
          const next = mergeMessages(prev, [reconciledMsg], selectedConversationId);
          try {
            localStorage.setItem(
              `pms_chat_cache_${orgId}_${String(currentUid || 'anon')}_${selectedConversationId}`,
              JSON.stringify(next)
            );
          } catch { }
          return next;
        });
        setConvMetaMap((prev) => {
          const cur = prev[selectedConversationId];
          if (!cur) return prev;
          const best = pickHigherMessageStatus(cur.lastMessageStatus, srv.status || 'sent');
          return {
            ...prev,
            [selectedConversationId]: {
              ...cur,
              lastMessageId: srv.id,
              lastMessageStatus: best,
              lastMessageIsRead: best === 'read',
            },
          };
        });
        return;
      } else if (rtResult.error === 'offline' || !navigator.onLine) {
        enqueueOutboxMessage(orgId, socketPayload, String(currentUid));
        showToast('Connection lost. Message queued.');
        return;
      }

      setMessages((prev) =>
        prev.map((message) =>
          String(message.id) === String(tempId)
            ? {
                ...message,
                status: 'failed' as const,
              }
            : message
        )
      );
      showToast('Unable to send message. Please retry.');
      return;
    }

    // Isolated AI Assistant local/workspace helper (never used for DM/Channel/Team persistence)
    try {
      setMessages((prev) =>
        prev.map((m) => (m.id === tempId ? { ...m, status: 'read', isRead: true, sentAt: nowIso } : m))
      );

      setTimeout(() => {
        const queryLower = content.toLowerCase();
        let aiResponse =
          queryLower.includes('hi') || queryLower.includes('hello')
            ? `Hello ${user?.name || 'teammate'}! I am your Project AI Assistant. Ask about workspace navigation, tasks, or team workflows.`
            : 'I can help you navigate tasks, projects, and team workflows. Live project metrics are available in your Dashboard and Reports modules.';

        const aiMsg: ChatMessage = {
          id: `ai_${Date.now()}`,
          conversationId: selectedConversationId,
          organizationId: orgId,
          content: aiResponse,
          sender: {
            id: AI_ASSISTANT_ID,
            name: 'Project AI Assistant',
            role: 'AI Assistant',
            profilePhoto: AI_CONTACT.profilePhoto,
          },
          createdAt: new Date().toISOString(),
          isRead: true,
        };

        setMessages((prev) => {
          const next = [...prev, aiMsg];
          try {
            localStorage.setItem(
              `pms_chat_cache_${orgId}_${String(currentUid || 'anon')}_${selectedConversationId}`,
              JSON.stringify(next)
            );
          } catch (e) {}
          return next;
        });

        if (settings.soundEnabled) {
          playChime();
        }
      }, 300);
    } catch (fireErr) {
      console.warn('Firestore write failed:', fireErr);
      setMessages((prev) =>
        prev.map((m) => (m.id === tempId ? { ...m, status: 'failed' } : m))
      );
      setConvMetaMap((prev) => {
        const current = prev[selectedConversationId];
        if (!current) return prev;
        const updated = {
          ...prev,
          [selectedConversationId]: {
            ...current,
            lastMessageStatus: 'failed'
          }
        };
        try {
          localStorage.setItem(`pms_conv_meta_${orgId}_${String(user?.uid || user?.id || 'anon')}`, JSON.stringify(updated));
        } catch (e) { }
        return updated;
      });
      showToast('Failed to send message. Please tap Retry.');
    }
  };

  // 4b. RETRY SENDING FAILED OR PENDING MESSAGE
  const handleRetryMessage = async (failedMsg: ChatMessage) => {
    if (!navigator.onLine || isOffline) {
      showToast('Network offline. Reconnect to retry sending.');
      return;
    }

    const failedId = failedMsg.id;
    setMessages((prev) =>
      prev.map((m) => (m.id === failedId ? { ...m, status: 'pending' } : m))
    );

    const nowIso = new Date().toISOString();
    const targetUserId = selectedConversationType === 'dm' ? String(selectedUserId) : null;
    const participants = selectedConversationType === 'dm' ? [String(currentUid), String(selectedUserId)].sort() : [];

    try {
      const rtResult = await sendRealtimeMessage({
        clientTempId: String(failedId),
        conversationId: failedMsg.conversationId || selectedConversationId || '',
        conversationType: selectedConversationType || 'dm',
        recipientId: failedMsg.receiverId || targetUserId,
        participantIds: participants,
        content: failedMsg.content,
        messageType: failedMsg.type || 'text',
        fileUrl: failedMsg.fileUrl || null,
        fileName: failedMsg.fileName || null,
        fileType: failedMsg.fileType || null,
        fileSize: failedMsg.fileSize || null,
      });

      if (rtResult.ok && rtResult.message) {
        removeOutboxMessage(orgId, String(failedId), String(currentUid));
        setMessages((prev) => {
          const next = mergeMessages(
            prev,
            [{ ...rtResult.message, clientTempId: rtResult.message.clientTempId || String(failedId) }],
            failedMsg.conversationId || selectedConversationId
          );
          try {
            const convKey = failedMsg.conversationId || selectedConversationId;
            if (convKey) {
              localStorage.setItem(
                `pms_chat_cache_${orgId}_${String(currentUid || 'anon')}_${convKey}`,
                JSON.stringify(next)
              );
            }
          } catch { }
          return next;
        });
        return;
      }

      setMessages((prev) =>
        prev.map((message) =>
          message.id === failedId
            ? {
                ...message,
                status: 'failed' as const,
              }
            : message
        )
      );
      showToast('Retry failed. Please try again.');
      return;
    } catch (err) {
      console.warn('Retry send failed:', err);
      setMessages((prev) =>
        prev.map((m) => (m.id === failedId ? { ...m, status: 'failed' } : m))
      );
      if (selectedConversationId) {
        setConvMetaMap((prev) => {
          const current = prev[selectedConversationId];
          if (!current) return prev;
          const updated = {
            ...prev,
            [selectedConversationId]: {
              ...current,
              lastMessageStatus: 'failed'
            }
          };
          try {
            localStorage.setItem(`pms_conv_meta_${orgId}_${String(user?.uid || user?.id || 'anon')}`, JSON.stringify(updated));
          } catch (e) { }
          return updated;
        });
      }
      showToast('Retry failed. Please check network and try again.');
    }
  };

  // Reactions (Requirement 10: Persist in Firestore)
  const handleToggleReaction = async (msgId: string | number, emoji: string) => {
    const currentUidStr = String(currentUid);
    let nextReactionsMap: Record<string, (string | number)[]> = {};

    setMessages((prev) =>
      prev.map((m) => {
        if (String(m.id) !== String(msgId)) return m;
        const currentReactions = m.reactions || {};
        const userList = (currentReactions[emoji] || []).map(String);
        const hasReacted = userList.includes(currentUidStr);
        const nextUserList: (string | number)[] = hasReacted ? userList.filter((id) => id !== currentUidStr) : [...userList, currentUidStr];
        const nextReactions: Record<string, (string | number)[]> = { ...currentReactions, [emoji]: nextUserList };
        if (nextUserList.length === 0) delete nextReactions[emoji];
        nextReactionsMap = nextReactions;
        return { ...m, reactions: nextReactions };
      })
    );

    const sock = getSocket();
    if (sock?.connected && typeof msgId === 'string' && !msgId.startsWith('temp_')) {
      sock.emit('message:react', { messageId: msgId, emoji });
    } else if (typeof msgId === 'string' && !msgId.startsWith('temp_')) {
      api.post(`/api/messages/${encodeURIComponent(msgId)}/react`, { emoji }).catch(() => { });
    }

    if (firebaseDb && typeof msgId === 'string' && !msgId.startsWith('temp_')) {
      try {
        await updateDoc(doc(firebaseDb, 'messages', msgId), {
          reactions: nextReactionsMap
        });
      } catch (e) { }
    }
  };

  // Star / Pin / Mute / Archive Handlers
  const handleToggleStarMessage = async (msgId: string | number) => {
    setMessages((prev) =>
      prev.map((m) => (String(m.id) === String(msgId) ? { ...m, isStarred: !(m as any).isStarred } as any : m))
    );
    showToast('Updated starred messages');
    if (typeof msgId === 'string' && !msgId.startsWith('temp_')) {
      api.post(`/api/messages/${encodeURIComponent(msgId)}/star`).catch(() => { });
    }
  };

  const handleTogglePinMessage = async (msg: ChatMessage) => {
    if (!selectedConversationId) return;
    useCommunicationStore.getState().togglePinMessage(selectedConversationId, msg);
    setMessages((prev) =>
      prev.map((m) => (String(m.id) === String(msg.id) ? { ...m, isPinned: !m.isPinned } : m))
    );
    showToast(msg.isPinned ? 'Message unpinned' : 'Message pinned');
    if (typeof msg.id === 'string' && !msg.id.startsWith('temp_')) {
      api.post(`/api/messages/${encodeURIComponent(msg.id)}/pin`).catch(() => { });
    }
  };

  const handleToggleMuteCurrent = async (duration: '8h' | '1w' | 'always' = 'always') => {
    if (!selectedConversationId) return;
    useCommunicationStore.getState().toggleMuteConversation(selectedConversationId);
    const isNowMuted = useCommunicationStore.getState().mutedConversations.has(selectedConversationId);
    const label = duration === '8h' ? 'for 8 hours' : duration === '1w' ? 'for 1 week' : '';
    showToast(isNowMuted ? `Notifications muted ${label}`.trim() : 'Notifications unmuted');
    api.post(`/api/messages/conversations/${encodeURIComponent(selectedConversationId)}/mute`, { duration }).catch(() => { });
  };

  const handleToggleArchiveCurrent = async () => {
    if (!selectedConversationId) return;
    useCommunicationStore.getState().toggleArchiveConversation(selectedConversationId);
    const isNowArchived = useCommunicationStore.getState().archivedConversations.has(selectedConversationId);
    showToast(isNowArchived ? 'Conversation archived' : 'Conversation unarchived');
    api.post(`/api/messages/conversations/${encodeURIComponent(selectedConversationId)}/archive`).catch(() => { });
  };

  const handleTogglePinCurrent = async () => {
    if (!selectedConversationId) return;
    const convId = selectedConversationId;
    setPinnedConversations((prev) => {
      const next = new Set(prev);
      if (next.has(convId)) next.delete(convId);
      else next.add(convId);
      return next;
    });
    const willBePinned = !pinnedConversations.has(convId);
    showToast(willBePinned ? 'Conversation pinned to top' : 'Conversation unpinned');
    api.post(`/api/messages/conversations/${encodeURIComponent(convId)}/pin`).catch(() => { });
  };

  const handleMarkCurrentUnread = async () => {
    if (!selectedConversationId) return;
    const convId = selectedConversationId;
    invalidateReadAckCache(convId);
    lastAckedReadMsgIdRef.current = null;
    setUnreadMap((prev) => ({ ...prev, [convId]: Math.max(1, prev[convId] || 1) }));
    useCommunicationStore.getState().updateUnreadCounts({ [convId]: Math.max(1, storeUnreadCounts[convId] || 1) });
    showToast('Marked as unread');
    api.post(`/api/messages/conversations/${encodeURIComponent(convId)}/unread`).catch(() => { });
  };

  // Delete Message: Delete for me vs Delete for everyone (with rollback on error)
  const handleConfirmDeleteMessage = async (mode: 'me' | 'everyone' = 'everyone') => {
    if (!deleteConfirmMsgId) return;
    const msgId = deleteConfirmMsgId;
    const prevSnapshot = messages.find((m) => String(m.id) === String(msgId));
    setDeleteConfirmMsgId(null);

    if (mode === 'me') {
      setMessages((prev) => prev.filter((m) => String(m.id) !== String(msgId)));
    } else {
      setMessages((prev) =>
        prev.map((m) =>
          String(m.id) === String(msgId)
            ? { ...m, isDeleted: true, content: 'This message was deleted', fileUrl: undefined, fileName: undefined }
            : m
        )
      );
    }

    try {
      const sock = getSocket();
      if (typeof msgId === 'string' && !msgId.startsWith('temp_')) {
        let deletedOk = false;
        let deleteErr = '';
        if (sock?.connected) {
          const ack = await new Promise<any>((resolve) => {
            const timer = setTimeout(() => resolve(null), 3500);
            sock.emit('message:delete', { messageId: msgId, mode }, (resp: any) => {
              clearTimeout(timer);
              resolve(resp);
            });
          });
          if (ack?.ok) deletedOk = true;
          else if (ack?.error) deleteErr = ack.error;
        }
        if (!deletedOk && !deleteErr) {
          await api.delete(`/api/messages/${encodeURIComponent(msgId)}?mode=${mode}`);
          deletedOk = true;
        }
        if (!deletedOk && deleteErr) {
          throw new Error(deleteErr);
        }
      }

      if (mode === 'everyone' && firebaseDb && typeof msgId === 'string' && !msgId.startsWith('temp_')) {
        await updateDoc(doc(firebaseDb, 'messages', msgId), {
          isDeleted: true,
          content: 'This message was deleted',
          fileUrl: null,
          fileName: null,
          updatedAt: serverTimestamp()
        }).catch(() => {});
      }
      showToast(mode === 'me' ? 'Deleted for you' : 'Deleted for everyone');
    } catch (err: any) {
      if (prevSnapshot) {
        setMessages((prev) => mergeMessages(prev, [prevSnapshot], selectedConversationId));
      }
      showToast(err?.response?.data?.message || err?.message || 'Unable to delete message');
    }
  };

  // Clear Chat (authenticated user's view only; preserves shared & retention records)
  const handleClearChat = async () => {
    if (!selectedConversationId || isClearingChat) return;
    setIsClearingChat(true);
    try {
      await api.post(`/api/messages/conversations/${encodeURIComponent(selectedConversationId)}/clear`);
      setMessages([]);
      try {
        localStorage.removeItem(`pms_chat_cache_${orgId}_${String(currentUid || 'anon')}_${selectedConversationId}`);
      } catch (e) { }
      useCommunicationStore.getState().updateUnreadCounts({ [selectedConversationId]: 0 });
      setClearChatModalOpen(false);
      showToast('Chat cleared from your view');
    } catch (err: any) {
      showToast(err?.response?.data?.message || 'Failed to clear chat. Please try again.');
    } finally {
      setIsClearingChat(false);
    }
  };

  // Forward Message (supports text + attachments with forwardedFrom attribution)
  const handleForwardMessage = async (targetConvType: 'channel' | 'dm' | 'team', targetId: string | number) => {
    const textToForward = forwardModalData.messageText;
    const srcMsg = forwardModalData.sourceMessage;
    setForwardModalData({ isOpen: false, messageText: '', sourceMessage: null });
    if (!textToForward.trim() && !srcMsg?.fileUrl) return;
    const targetConvId = getConversationId(targetConvType, orgId, targetId, currentUid);
    handleSelectConversation(targetConvType, targetId);
    const forwardedContent = textToForward.trim() ? `↳ [Forwarded]: ${textToForward}` : '';
    const res = await sendRealtimeMessage({
      clientTempId: `fwd_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      conversationId: targetConvId,
      conversationType: targetConvType,
      recipientId: targetConvType === 'dm' ? String(targetId) : null,
      participantIds: targetConvType === 'dm' ? [String(currentUid), String(targetId)] : [],
      content: forwardedContent,
      messageType: srcMsg?.messageType || srcMsg?.type || 'text',
      fileUrl: srcMsg?.fileUrl || null,
      fileName: srcMsg?.fileName || null,
      fileType: srcMsg?.fileType || null,
      fileSize: srcMsg?.fileSize || null,
      forwardedFrom: srcMsg
        ? { messageId: String(srcMsg.id), senderName: srcMsg.sender?.name || 'Member' }
        : null,
    });
    if (res.ok && res.message) {
      setMessages((prev) => mergeMessages(prev, [res.message], targetConvId));
      showToast('Message forwarded');
    } else {
      showToast(res.error || 'Failed to forward message');
    }
  };

  // Copy Message Content (Requirement 15)
  const handleCopyMessage = (text: string) => {
    navigator.clipboard.writeText(text);
    showToast('Copied to clipboard');
  };

  // Real WebRTC Call Action
  const initiateCall = useCallStore((s) => s.initiateCall);
  const initiateConferenceCall = useCallStore((s) => s.initiateConferenceCall);

  const openConferencePicker = (type: 'video' | 'audio' = 'video', title: string = '') => {
    setConferencePickerCallType(type);
    setConferencePickerTitle(title);
    setIsConferencePickerOpen(true);
  };

  const handleStartCall = (type: 'video' | 'audio') => {
    if (selectedConversationType === 'dm' && selectedUserId) {
      const targetUser = activeContactObj;
      const receiverId = String(targetUser?.uid || targetUser?.id || selectedUserId);
      const receiverName = targetUser?.name || 'Teammate';
      const receiverAvatar = targetUser?.profilePhoto;

      initiateCall({
        receiverId,
        receiverName,
        receiverAvatar,
        callType: type,
      });
    } else if (selectedConversationType === 'channel' || selectedConversationType === 'team') {
      const groupName =
        selectedConversationType === 'channel'
          ? activeChannelObj?.name || 'Channel Conference'
          : activeTeamObj?.name || 'Team Conference';
      openConferencePicker(type, groupName);
    } else {
      openConferencePicker(type, '');
    }
  };

  // Channel Creation
  const handleCreateChannel = async (formData: ChannelFormData) => {
    const chName = formData.name.toLowerCase().replace(/\s+/g, '-');
    const newChan: ChannelItem = {
      id: chName,
      name: chName,
      description: formData.description || 'Project workspace channel',
      isPrivate: formData.isPrivate,
      membersCount: (formData.selectedMembers?.length || 0) + 1
    };

    setChannels((prev) => [...prev, newChan]);
    handleSelectConversation('channel', chName);
    setIsCreateChannelOpen(false);
    showToast(`Channel #${chName} created!`);
  };

  // Retrieve Available Documents (Requirement 25)
  const getAvailableDocuments = () => {
    return [
      { id: 'doc-1', title: 'Product_Roadmap_Q4.pdf', type: 'pdf', size: '1.4 MB' },
      { id: 'doc-2', title: 'System_Architecture_Spec.docx', type: 'docx', size: '820 KB' },
      { id: 'doc-3', title: 'Design_System_Tokens.pdf', type: 'pdf', size: '2.8 MB' },
      { id: 'doc-4', title: 'API_v2_Integration_Specs.json', type: 'json', size: '340 KB' }
    ];
  };

  // Handle Confirm Send Document
  const handleConfirmSendDoc = () => {
    if (!selectedDocToSend) {
      showToast('Please select a document to send');
      return;
    }

    const target = docRecipientType === 'channel'
      ? (docRecipientId || channels[0]?.id || 'general-workspace')
      : (docRecipientId || contacts[1]?.id || 'emp-101');

    handleSelectConversation(docRecipientType, target);
    setTimeout(() => {
      handleSendMessage(`Shared project document: ${selectedDocToSend.title}`, {
        name: selectedDocToSend.title,
        url: '#',
        size: 1400000
      });
    }, 150);

    setIsDocumentPickerOpen(false);
    setSelectedDocToSend(null);
    showToast(`Document "${selectedDocToSend.title}" shared!`);
  };

  // Edit Profile Save (Requirement 32)
  const handleSaveProfile = async () => {
    if (updateProfile) {
      await updateProfile({
        name: editName,
        designation: editDesignation,
        department: editDepartment
      });
    }
    setIsEditProfileModalOpen(false);
    showToast('Profile updated successfully');
  };

  // Active Conversation Objects
  const activeChannelObj = channels.find((c) => String(c.id) === String(selectedChannelId)) ||
    (selectedConversationType === 'channel' && selectedChannelId ? { id: selectedChannelId, name: String(selectedChannelId), description: 'Project Channel', isPrivate: false, membersCount: 5 } : null);

  const activeTeamObj = teams.find((t) => String(t.id) === String(selectedTeamId)) ||
    (selectedConversationType === 'team' && selectedTeamId ? { id: selectedTeamId, name: String(selectedTeamId), description: 'Team Workspace Channel', department: 'Engineering', membersCount: 4 } : null);

  const activeContactObj = contacts.find((c) => String(c.id) === String(selectedUserId) || (c.uid && String(c.uid) === String(selectedUserId))) ||
    (selectedConversationType === 'dm' && selectedUserId ? { id: selectedUserId, uid: String(selectedUserId), name: String(selectedUserId), email: '', role: 'ROLE_EMPLOYEE', isOnline: false, status: 'offline' as const } : null) ||
    (selectedConversationType === 'ai' ? AI_CONTACT : null);

  const hasActiveConversation = Boolean(selectedConversationId && (selectedConversationType === 'ai' || activeChannelObj || activeContactObj || activeTeamObj));

  // Sync browser/Android Back button popping `?conv` cleanly back to the directory list
  useEffect(() => {
    const convParam = searchParams.get('conv');
    if (!convParam && selectedConversationId) {
      setMobileView('list');
      setSelectedConversationId(null);
      setSelectedConversationType(null);
      setSelectedChannelId(null);
      setSelectedTeamId(null);
      setSelectedUserId(null);
    }
  }, [searchParams, selectedConversationId]);

  // Back navigation handler: closes details -> closes open chat -> resets filter -> returns to actual previous module
  const handleBackNavigation = useCallback(() => {
    if (detailsPanelOpen) {
      toggleDetailsPanel();
      return;
    }
    if (hasActiveConversation || selectedConversationId) {
      setMobileView('list');
      setSelectedConversationId(null);
      setSelectedConversationType(null);
      setSelectedChannelId(null);
      setSelectedTeamId(null);
      setSelectedUserId(null);
      if (searchParams.get('conv')) {
        setSearchParams({}, { replace: false });
      }
      return;
    }
    if (mobileView === 'chat') {
      setMobileView('list');
      return;
    }
    if (chatFilter !== 'all' || searchQuery.trim()) {
      setChatFilter('all');
      setNavRailTab('chats');
      setSearchQuery('');
      return;
    }
    const currentFull = `${location.pathname}${location.search || ''}`;
    const fallback = getDashboardPathForRole(user?.role) || '/';
    navigateBackSafely(navigate, currentFull, fallback);
  }, [
    detailsPanelOpen,
    toggleDetailsPanel,
    hasActiveConversation,
    selectedConversationId,
    mobileView,
    chatFilter,
    searchQuery,
    searchParams,
    setSearchParams,
    location.pathname,
    location.search,
    user?.role,
    navigate,
    setSearchQuery,
  ]);

  // Intercept Android hardware back while inside Messages sub-views
  useEffect(() => {
    return registerBackInterceptor(() => {
      if (isConferencePickerOpen) {
        setIsConferencePickerOpen(false);
        return true;
      }
      if (detailsPanelOpen || hasActiveConversation || selectedConversationId || mobileView === 'chat') {
        handleBackNavigation();
        return true;
      }
      if (chatFilter !== 'all' || searchQuery.trim()) {
        setChatFilter('all');
        setNavRailTab('chats');
        setSearchQuery('');
        return true;
      }
      return false;
    });
  }, [
    isConferencePickerOpen,
    detailsPanelOpen,
    hasActiveConversation,
    selectedConversationId,
    mobileView,
    chatFilter,
    searchQuery,
    handleBackNavigation,
    setSearchQuery,
  ]);

  // Sync mobile chat open state with document class so MobileBottomNav knows to hide during active chat ONLY
  useEffect(() => {
    if (mobileView === 'chat' && hasActiveConversation) {
      document.body.classList.add('mobile-chat-open');
    } else {
      document.body.classList.remove('mobile-chat-open');
    }
    window.dispatchEvent(new Event('mobile-chat-state-changed'));
    return () => {
      document.body.classList.remove('mobile-chat-open');
      window.dispatchEvent(new Event('mobile-chat-state-changed'));
    };
  }, [mobileView, hasActiveConversation]);

  // On mobile devices, if there is no active conversation selected, automatically ensure mobileView stays 'list'
  useEffect(() => {
    if (typeof window !== 'undefined' && window.innerWidth < 768 && mobileView === 'chat' && !hasActiveConversation) {
      setMobileView('list');
    }
  }, [mobileView, hasActiveConversation]);

  const filteredMessages = messages.filter((m) =>
    m.content.toLowerCase().includes(messageSearchQuery.toLowerCase())
  );

  // Helper: Format relative timestamp (Requirement 33: "10:35 AM", "Yesterday", "01 Oct 2026")
  const formatRelativeTime = (dateStr?: string): string => {
    if (!dateStr) return '';
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return '';
    const now = new Date();
    const diffDays = Math.floor((now.getTime() - d.getTime()) / (1000 * 60 * 60 * 24));

    if (diffDays === 0 && now.getDate() === d.getDate()) {
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }
    if (diffDays <= 1) {
      return 'Yesterday';
    }
    if (diffDays < 7) {
      return d.toLocaleDateString([], { weekday: 'short' });
    }
    return d.toLocaleDateString([], { day: '2-digit', month: 'short', year: 'numeric' });
  };

  // Helper: Format real-time Last Seen timestamp (Online / Last seen just now / X minutes ago / today / yesterday)
  const formatLastSeen = (lastSeenRaw?: any, isOnline?: boolean): string => {
    return formatWhatsAppLastSeen(lastSeenRaw, isOnline);
  };

  const formatDateSeparatorLabel = (dateStr: string): string => {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return '';
    const now = new Date();
    const isToday = d.getDate() === now.getDate() && d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
    if (isToday) return 'Today';
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    const isYesterday = d.getDate() === yesterday.getDate() && d.getMonth() === yesterday.getMonth() && d.getFullYear() === yesterday.getFullYear();
    if (isYesterday) return 'Yesterday';
    return d.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
  };

  // Render message body with interactive clickable Task references & safe HTTP(S) URLs
  const renderMessageBody = (content: string) => {
    if (!content) return null;
    const tokenRegex = /((?:(?:Task|task)\s*#|#)\d+|https?:\/\/[^\s<>()"']+)/g;
    const parts: (string | React.ReactNode)[] = [];
    let lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = tokenRegex.exec(content)) !== null) {
      const matchIndex = match.index;
      const matchText = match[0];

      if (matchIndex > lastIndex) {
        parts.push(content.slice(lastIndex, matchIndex));
      }

      if (/^https?:\/\//i.test(matchText)) {
        parts.push(
          <a
            key={`url-ref-${matchIndex}`}
            href={matchText}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="underline decoration-dotted hover:opacity-85 break-all"
          >
            {matchText}
          </a>
        );
      } else {
        const taskIdMatch = matchText.match(/(\d+)/);
        const taskId = taskIdMatch ? taskIdMatch[1] : '0';
        parts.push(
          <button
            key={`task-ref-${taskId}-${matchIndex}`}
            onClick={(e) => {
              e.stopPropagation();
              window.dispatchEvent(
                new CustomEvent('open-task-detail', {
                  detail: { id: Number(taskId), title: `Task #${taskId}` }
                })
              );
            }}
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-blue-500/20 hover:bg-blue-500/30 text-blue-400 font-bold text-xs underline decoration-dotted cursor-pointer transition-colors mx-0.5"
            title={`Click to open Task #${taskId} details`}
          >
            <span>Task #{taskId}</span>
            <ExternalLink className="w-2.5 h-2.5" />
          </button>
        );
      }

      lastIndex = matchIndex + matchText.length;
    }

    if (lastIndex < content.length) {
      parts.push(content.slice(lastIndex));
    }

    return parts.length > 0 ? parts : content;
  };

  // Unified Conversation Item Definition
  interface UnifiedConvItem {
    convId: string;
    type: 'channel' | 'team' | 'dm' | 'ai';
    targetId: string | number;
    name: string;
    description?: string;
    avatar?: string;
    isOnline?: boolean;
    status?: 'online' | 'away' | 'busy' | 'offline';
    lastSeen?: any;
    isPrivate?: boolean;
    membersCount?: number;
    department?: string;
    role?: string;
    lastTime: number;
    formattedTime: string;
    previewText: string;
    unreadCount: number;
    isLastMe: boolean;
    isLastRead: boolean;
    lastMessageStatus?: string;
  }

  // Combine Channels, Teams, Contacts, and AI Assistant
  const allConversations: UnifiedConvItem[] = useMemo(() => {
    const list: UnifiedConvItem[] = [];
    const myOwnIds = Array.from(
      new Set(
        [
          String(currentUid || ''),
          String(user?.id || ''),
          String(user?.uid || ''),
          String((user as any)?.firebaseUid || ''),
          String(user?.email || '').toLowerCase(),
        ].filter(Boolean)
      )
    );

    const resolvePreviewStatus = (meta?: any) => {
      if (!meta) return 'sent';
      const raw = meta.lastMessageStatus;
      if (raw === 'read' || raw === 'delivered' || raw === 'sent' || raw === 'pending' || raw === 'failed') {
        return raw;
      }
      if (raw === 'sending') return 'pending';
      if (meta.lastMessageIsRead) return 'read';
      return 'sent';
    };

    const resolveUnreadCount = (keys: string[], meta?: any, isCurrentlyOpen?: boolean): number => {
      if (isCurrentlyOpen && isAppTabActive()) return 0;
      let maxFromStore = 0;
      let foundInStore = false;
      for (const rawKey of keys) {
        const k = String(rawKey || '').trim();
        if (!k) continue;
        if (storeUnreadRevisions[k] !== undefined || storeUnreadCounts[k] !== undefined) {
          foundInStore = true;
          const val = storeUnreadCounts[k];
          if (Number.isSafeInteger(val) && val > maxFromStore) {
            maxFromStore = val;
          }
        }
      }
      if (foundInStore) return maxFromStore;
      for (const rawKey of keys) {
        const k = String(rawKey || '').trim();
        if (!k) continue;
        const val = unreadMap[k];
        if (Number.isSafeInteger(val) && val > 0) return val;
      }
      const metaUnread = meta?.unreadCount;
      return Number.isSafeInteger(metaUnread) && metaUnread > 0 ? metaUnread : 0;
    };

    // 1. AI Assistant
    const aiConvId = getConversationId('ai', orgId, AI_ASSISTANT_ID, currentUid);
    const aiMeta = convMetaMap[aiConvId];
    const aiLastTime = aiMeta?.lastMessageAt ? new Date(aiMeta.lastMessageAt).getTime() : Date.now() - 3600000;
    list.push({
      convId: aiConvId,
      type: 'ai',
      targetId: AI_ASSISTANT_ID,
      name: AI_CONTACT.name,
      description: 'Workspace Copilot',
      avatar: AI_CONTACT.profilePhoto,
      isOnline: true,
      status: 'online',
      lastTime: aiLastTime,
      formattedTime: formatRelativeTime(aiMeta?.lastMessageAt),
      previewText: aiMeta?.lastMessageText || 'Ask about sprint tasks, documents, or team updates',
      unreadCount: (selectedConversationId === aiConvId || selectedUserId === AI_ASSISTANT_ID) ? 0 : (unreadMap[aiConvId] ?? 0),
      isLastMe: myOwnIds.includes(String(aiMeta?.lastSenderId || '')),
      isLastRead: true,
      lastMessageStatus: 'read'
    });

    // 2. Channels
    channels.forEach((ch) => {
      const convId = getConversationId('channel', orgId, ch.id, currentUid);
      const meta = convMetaMap[convId] || convMetaMap[ch.id];
      const lastTime = meta?.lastMessageAt ? new Date(meta.lastMessageAt).getTime() : 1000;
      const isCurrentlyOpen = selectedConversationId === convId || String(selectedChannelId) === String(ch.id);
      const rawUnread = resolveUnreadCount([convId, String(ch.id)], meta, isCurrentlyOpen);
      list.push({
        convId,
        type: 'channel',
        targetId: ch.id,
        name: ch.name,
        description: ch.description,
        isPrivate: ch.isPrivate,
        membersCount: ch.membersCount,
        lastTime,
        formattedTime: formatRelativeTime(meta?.lastMessageAt),
        previewText: meta?.lastMessageText || ch.description || 'Public channel',
        unreadCount: rawUnread,
        isLastMe: myOwnIds.includes(String(meta?.lastSenderId || '')),
        isLastRead: Boolean(meta?.lastMessageIsRead),
        lastMessageStatus: resolvePreviewStatus(meta)
      });
    });

    // 3. Teams (Requirement 28: Team Chat)
    teams.forEach((t) => {
      const convId = getConversationId('team', orgId, t.id, currentUid);
      const meta = convMetaMap[convId] || convMetaMap[t.id];
      const lastTime = meta?.lastMessageAt ? new Date(meta.lastMessageAt).getTime() : 1000;
      const isCurrentlyOpen = selectedConversationId === convId || String(selectedTeamId) === String(t.id);
      const rawUnread = resolveUnreadCount([convId, String(t.id)], meta, isCurrentlyOpen);
      list.push({
        convId,
        type: 'team',
        targetId: t.id,
        name: t.name,
        description: t.description,
        department: t.department,
        membersCount: t.membersCount,
        lastTime,
        formattedTime: formatRelativeTime(meta?.lastMessageAt),
        previewText: meta?.lastMessageText || t.description || 'Team channel',
        unreadCount: rawUnread,
        isLastMe: myOwnIds.includes(String(meta?.lastSenderId || '')),
        isLastRead: Boolean(meta?.lastMessageIsRead),
        lastMessageStatus: resolvePreviewStatus(meta)
      });
    });

    // 4. Contacts (Direct Messages - Requirement 2)
    contacts.filter((c) => c.id !== AI_ASSISTANT_ID).forEach((c) => {
      const contactUid = String(c.uid || c.id);
      const convId = getConversationId('dm', orgId, contactUid, currentUid);
      const altConvIdSql = user?.id && c.id ? getConversationId('dm', orgId, String(c.id), String(user.id)) : '';
      const altConvIdFb = (user as any)?.firebaseUid && (c as any)?.firebaseUid
        ? getConversationId('dm', orgId, String((c as any).firebaseUid), String((user as any).firebaseUid))
        : '';
      const meta =
        convMetaMap[convId] ||
        (altConvIdSql ? convMetaMap[altConvIdSql] : undefined) ||
        (altConvIdFb ? convMetaMap[altConvIdFb] : undefined) ||
        convMetaMap[contactUid] ||
        convMetaMap[String(c.id)] ||
        convMetaMap[String(c.uid)] ||
        convMetaMap[String((c as any).firebaseUid || '')] ||
        convMetaMap[String(c.email || '').toLowerCase()];
      const lastTime = meta?.lastMessageAt ? new Date(meta.lastMessageAt).getTime() : 1000;
      const isCurrentlyOpen =
        selectedConversationId === convId ||
        (altConvIdSql !== '' && selectedConversationId === altConvIdSql) ||
        (altConvIdFb !== '' && selectedConversationId === altConvIdFb) ||
        String(selectedUserId || '') === contactUid ||
        String(selectedUserId || '') === String(c.id);
      const rawUnread = resolveUnreadCount(
        [
          convId,
          altConvIdSql,
          altConvIdFb,
          contactUid,
          String(c.id || ''),
          String((c as any).firebaseUid || ''),
        ],
        meta,
        isCurrentlyOpen
      );
      list.push({
        convId,
        type: 'dm',
        targetId: contactUid,
        name: c.name,
        avatar: c.profilePhoto,
        isOnline: Boolean(c.isOnline),
        status: c.status || (c.isOnline ? 'online' : 'offline'),
        lastSeen: c.lastSeen,
        role: c.role,
        department: c.department,
        lastTime,
        formattedTime: formatRelativeTime(meta?.lastMessageAt),
        previewText: meta?.lastMessageText || formatRoleName(c.role, 'title') || c.designation || 'Workspace Member',
        unreadCount: rawUnread,
        isLastMe: myOwnIds.includes(String(meta?.lastSenderId || '')),
        isLastRead: Boolean(meta?.lastMessageIsRead),
        lastMessageStatus: resolvePreviewStatus(meta)
      });
    });

    const uniqueByConvId = new Map<string, typeof list[number]>();
    for (const item of list) {
      if (!item || !item.convId) continue;
      if (!uniqueByConvId.has(item.convId)) {
        uniqueByConvId.set(item.convId, item);
      }
    }
    return Array.from(uniqueByConvId.values());
  }, [channels, teams, contacts, convMetaMap, unreadMap, storeUnreadCounts, storeUnreadRevisions, orgId, currentUid, user, selectedConversationId, selectedUserId, selectedChannelId, selectedTeamId]);

  // Sort by latest conversation activity (Requirement 3: Most recent chat moves to top)
  const unifiedSortedList = useMemo(() => {
    return [...allConversations]
      .filter((item) => {
        if (!searchQuery.trim()) return true;
        const q = searchQuery.toLowerCase();
        return (
          item.name.toLowerCase().includes(q) ||
          (item.description && item.description.toLowerCase().includes(q)) ||
          (item.previewText && item.previewText.toLowerCase().includes(q)) ||
          (item.role && item.role.toLowerCase().includes(q))
        );
      })
      .filter((item) => {
        if (chatFilter === 'unread') return item.unreadCount > 0;
        if (chatFilter === 'channels') return item.type === 'channel';
        if (chatFilter === 'teams') return item.type === 'team';
        if (chatFilter === 'dms') return item.type === 'dm' || item.type === 'ai';
        return true;
      })
      .sort((a, b) => {
        const aPinned = pinnedConversations.has(a.convId) ? 1 : 0;
        const bPinned = pinnedConversations.has(b.convId) ? 1 : 0;
        if (aPinned !== bPinned) return bPinned - aPinned;
        return b.lastTime - a.lastTime;
      });
  }, [allConversations, searchQuery, chatFilter, pinnedConversations]);

  // Unread counts
  const totalUnreadCount = useCommunicationStore(selectTotalUnread);

  const dmUnreadCount = useMemo(() => {
    return allConversations.filter((i) => i.type === 'dm' || i.type === 'ai').reduce((sum, i) => sum + i.unreadCount, 0);
  }, [allConversations]);

  const teamUnreadCount = useMemo(() => {
    return allConversations.filter((i) => i.type === 'team').reduce((sum, i) => sum + i.unreadCount, 0);
  }, [allConversations]);

  const channelUnreadCount = useMemo(() => {
    return allConversations.filter((i) => i.type === 'channel').reduce((sum, i) => sum + i.unreadCount, 0);
  }, [allConversations]);

  return (
    <div className="h-full w-full flex bg-[var(--bg-card)] text-[var(--text-primary)] rounded-none sm:rounded-2xl border-0 sm:border border-[var(--border-color)] overflow-hidden relative shadow-2xl select-none font-sans overscroll-none">

      {/* Offline Alert Banner (Requirement 39) */}
      <AnimatePresence>
        {isOffline && (
          <motion.div
            initial={{ opacity: 0, y: -30 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -30 }}
            className="absolute top-2 left-1/2 -translate-x-1/2 z-50 px-4 py-1.5 bg-amber-600/90 text-white rounded-full text-xs font-bold shadow-xl flex items-center gap-2"
          >
            <AlertCircle className="w-4 h-4" />
            <span>You're offline. Messages will synchronize upon reconnection.</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ========================================================================= */}
      {/* ZONE 1: SLIM LEFT VERTICAL ICON RAIL (~56px - 64px)                       */}
      {/* ========================================================================= */}
      <aside className="hidden md:flex w-14 sm:w-16 bg-[var(--bg-elevated)] border-r border-[var(--border-color)] flex-col items-center justify-between py-3.5 shrink-0 z-30 h-full select-none">

        {/* Top: Primary Navigation Icons */}
        <div className="flex flex-col items-center gap-3 w-full">
          <button
            onClick={() => {
              setSelectedConversationId(null);
              setSelectedConversationType(null);
              setSelectedChannelId(null);
              setSelectedUserId(null);
              setMobileView('list');
            }}
            className="w-10 h-10 rounded-xl bg-[var(--accent-primary)] text-white flex items-center justify-center shadow-sm hover:opacity-90 transition-all mb-1 cursor-pointer"
            title="Project Communication Hub"
            aria-label="Project Communication Hub"
          >
            <Layers className="w-5 h-5 text-white" />
          </button>

          <div className="w-7 h-px bg-[var(--bg-active-nav)] mb-1" />

          {/* Direct Messages Icon */}
          <button
            onClick={() => {
              setNavRailTab('chats');
              setChatFilter('dms');
            }}
            className={`w-10 h-10 rounded-xl flex items-center justify-center relative transition-all cursor-pointer ${navRailTab === 'chats'
              ? 'bg-[var(--bg-active-nav)] text-blue-400'
              : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)] hover:bg-[var(--bg-active-nav)]'
              }`}
            title="Direct Messages"
          >
            <MessageSquare className="w-5 h-5" />
            {dmUnreadCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 bg-[var(--accent-primary)] text-white text-[10px] font-semibold rounded-full flex items-center justify-center">
                {dmUnreadCount > 9 ? '9+' : dmUnreadCount}
              </span>
            )}
          </button>

          {/* Team Chats Icon (Requirement 28) */}
          <button
            onClick={() => {
              setNavRailTab('teams');
              setChatFilter('teams');
            }}
            className={`w-10 h-10 rounded-xl flex items-center justify-center relative transition-all cursor-pointer ${navRailTab === 'teams'
              ? 'bg-[var(--bg-active-nav)] text-blue-400'
              : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)] hover:bg-[var(--bg-active-nav)]'
              }`}
            title="Team Chats (Departments & Teams)"
          >
            <Users className="w-5 h-5" />
            {teamUnreadCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 bg-[var(--accent-primary)] text-white text-[10px] font-semibold rounded-full flex items-center justify-center">
                {teamUnreadCount > 9 ? '9+' : teamUnreadCount}
              </span>
            )}
          </button>

          {/* Team & Project Channels Icon (Requirement 29) */}
          <button
            onClick={() => {
              setNavRailTab('channels');
              setChatFilter('channels');
            }}
            className={`w-10 h-10 rounded-xl flex items-center justify-center relative transition-all cursor-pointer ${navRailTab === 'channels'
              ? 'bg-[var(--bg-active-nav)] text-blue-400'
              : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)] hover:bg-[var(--bg-active-nav)]'
              }`}
            title="Team & Project Channels"
          >
            <Hash className="w-5 h-5" />
            {channelUnreadCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 bg-[var(--accent-primary)] text-white text-[10px] font-semibold rounded-full flex items-center justify-center">
                {channelUnreadCount > 9 ? '9+' : channelUnreadCount}
              </span>
            )}
          </button>

          {/* Calls & Conference Hub Icon */}
          <button
            onClick={() => {
              setNavRailTab('calls');
              setChatFilter('calls');
            }}
            className={`w-10 h-10 rounded-xl flex items-center justify-center relative transition-all cursor-pointer ${navRailTab === 'calls'
              ? 'bg-[var(--bg-active-nav)] text-emerald-400'
              : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)] hover:bg-[var(--bg-active-nav)]'
              }`}
            title="Calls & Conference"
          >
            <Phone className="w-5 h-5" />
          </button>

          {/* AI Assistant Icon */}
          <button
            onClick={() => handleSelectConversation('ai', AI_ASSISTANT_ID)}
            className={`w-10 h-10 rounded-xl flex items-center justify-center transition-all cursor-pointer ${selectedConversationType === 'ai'
              ? 'bg-[var(--bg-active-nav)] text-purple-400'
              : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)] hover:bg-[var(--bg-active-nav)]'
              }`}
            title="Project AI Assistant"
          >
            <Sparkles className="w-5 h-5 text-purple-400" />
          </button>
        </div>

        {/* Bottom Rail Icons: Starred, Settings, Profile */}
        <div className="flex flex-col items-center gap-3 w-full">
          {/* Settings Button (Requirement 26) */}
          <button
            onClick={() => setIsSettingsModalOpen(true)}
            className="w-10 h-10 rounded-xl flex items-center justify-center text-[var(--text-muted)] hover:text-blue-400 hover:bg-[var(--bg-active-nav)] transition-all cursor-pointer"
            title="Communication Settings"
          >
            <Settings className="w-5 h-5" />
          </button>

          {/* User Profile Avatar with Online Status Indicator (Requirement 20, 32) */}
          <div className="relative">
            <button
              onClick={() => setIsProfileMenuOpen(!isProfileMenuOpen)}
              className="relative pt-1 cursor-pointer focus:outline-none"
              title="Your Profile & Status"
            >
              <img
                src={resolveAvatar(user?.profilePhoto, user?.name || 'You', (user as any)?.gender)}
                alt="avatar"
                className="w-9 h-9 rounded-full object-cover ring-2 ring-blue-500/40 hover:ring-blue-500 transition-all"
              />
              <span
                className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full border-2 border-[var(--border-color)] ${userStatus === 'online'
                  ? 'bg-emerald-500'
                  : userStatus === 'away'
                    ? 'bg-amber-400'
                    : userStatus === 'busy'
                      ? 'bg-rose-500'
                      : 'bg-slate-400'
                  }`}
              />
            </button>

            {/* Profile Popup Menu */}
            <AnimatePresence>
              {isProfileMenuOpen && user && (
                <>
                  <div
                    className="fixed inset-0 z-40 bg-transparent"
                    onClick={() => setIsProfileMenuOpen(false)}
                  />
                  <motion.div
                    initial={{ opacity: 0, scale: 0.95, x: -10 }}
                    animate={{ opacity: 1, scale: 1, x: 0 }}
                    exit={{ opacity: 0, scale: 0.95, x: -10 }}
                    className="absolute left-full ml-3.5 bottom-0 w-64 max-w-[calc(100vw-5rem)] bg-[var(--bg-elevated)] border border-[var(--border-color)] rounded-2xl shadow-2xl p-2 z-50 text-xs font-semibold"
                  >
                    <div className="p-2 border-b border-[var(--border-color)] flex items-center gap-2.5 mb-1">
                      <img
                        src={resolveAvatar(user.profilePhoto, user.name, user.gender)}
                        alt="avatar"
                        className="w-10 h-10 rounded-full object-cover ring-2 ring-blue-500"
                      />
                      <div className="truncate">
                        <p className="font-bold text-sm text-[var(--text-primary)] truncate">{user.name}</p>
                        <p className="text-[11px] text-[var(--text-muted)] truncate">{user.email}</p>
                        <p className="text-[10px] text-blue-400 uppercase font-bold tracking-wider">
                          {formatRoleName(user.role)} • {activeOrganization?.organizationName || 'Workspace'}
                        </p>
                      </div>
                    </div>

                    {/* Status Switcher (Requirement 20) */}
                    <div className="py-1 border-b border-[var(--border-color)]">
                      <span className="text-[10px] font-bold text-[var(--text-muted)] uppercase px-2 tracking-wider">
                        Availability Status
                      </span>
                      <div className="grid grid-cols-2 gap-1 mt-1 px-1">
                        <button
                          onClick={() => {
                            setUserStatus('online');
                            setIsProfileMenuOpen(false);
                            showToast('Status set to Online');
                          }}
                          className={`px-2 py-1 rounded-lg flex items-center gap-1.5 text-[11px] ${userStatus === 'online' ? 'bg-blue-500/20 text-blue-400 font-bold' : 'hover:bg-[var(--bg-active-nav)]'
                            }`}
                        >
                          <span className="w-2 h-2 rounded-full bg-emerald-500" />
                          <span>Online</span>
                        </button>
                        <button
                          onClick={() => {
                            setUserStatus('away');
                            setIsProfileMenuOpen(false);
                            showToast('Status set to Away');
                          }}
                          className={`px-2 py-1 rounded-lg flex items-center gap-1.5 text-[11px] ${userStatus === 'away' ? 'bg-amber-500/20 text-amber-400 font-bold' : 'hover:bg-[var(--bg-active-nav)]'
                            }`}
                        >
                          <span className="w-2 h-2 rounded-full bg-amber-400" />
                          <span>Away</span>
                        </button>
                        <button
                          onClick={() => {
                            setUserStatus('busy');
                            setIsProfileMenuOpen(false);
                            showToast('Status set to Busy / DND');
                          }}
                          className={`px-2 py-1 rounded-lg flex items-center gap-1.5 text-[11px] ${userStatus === 'busy' ? 'bg-rose-500/20 text-rose-400 font-bold' : 'hover:bg-[var(--bg-active-nav)]'
                            }`}
                        >
                          <span className="w-2 h-2 rounded-full bg-rose-500" />
                          <span>Busy</span>
                        </button>
                        <button
                          onClick={() => {
                            setUserStatus('offline');
                            setIsProfileMenuOpen(false);
                            showToast('Status set to Offline');
                          }}
                          className={`px-2 py-1 rounded-lg flex items-center gap-1.5 text-[11px] ${userStatus === 'offline' ? 'bg-slate-500/20 text-slate-300 font-bold' : 'hover:bg-[var(--bg-active-nav)]'
                            }`}
                        >
                          <span className="w-2 h-2 rounded-full bg-slate-400" />
                          <span>Offline</span>
                        </button>
                      </div>
                    </div>

                    <div className="pt-1 space-y-0.5">
                      <button
                        onClick={() => {
                          setIsProfileMenuOpen(false);
                          setIsViewProfileModalOpen(true);
                        }}
                        className="w-full px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-active-nav)] text-left flex items-center gap-2 text-[var(--text-secondary)]"
                      >
                        <User className="w-4 h-4 text-blue-400" />
                        <span>View Profile</span>
                      </button>
                      <button
                        onClick={() => {
                          setIsProfileMenuOpen(false);
                          setEditName(user.name || '');
                          setEditDesignation(user.designation || '');
                          setEditDepartment(user.department || '');
                          setIsEditProfileModalOpen(true);
                        }}
                        className="w-full px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-active-nav)] text-left flex items-center gap-2 text-[var(--text-secondary)]"
                      >
                        <Edit2 className="w-4 h-4 text-blue-400" />
                        <span>Edit Profile</span>
                      </button>
                      <div className="w-full h-px bg-[var(--bg-active-nav)] my-1" />
                      <button
                        onClick={() => {
                          setIsProfileMenuOpen(false);
                          if (firebaseDb && currentUid && currentUid !== 'unknown-user') {
                            setDoc(doc(firebaseDb, 'users', currentUid), {
                              isOnline: false,
                              lastSeen: serverTimestamp(),
                            }, { merge: true }).catch(() => { }).finally(() => logout());
                          } else {
                            logout();
                          }
                        }}
                        className="w-full px-2.5 py-1.5 rounded-lg hover:bg-rose-500/20 text-left flex items-center gap-2 text-rose-400"
                      >
                        <LogOut className="w-4 h-4" />
                        <span>Logout</span>
                      </button>
                    </div>
                  </motion.div>
                </>
              )}
            </AnimatePresence>
          </div>
        </div>
      </aside>

      {/* ========================================================================= */}
      {/* ZONE 2: CHATS DIRECTORY PANEL (~340px - 380px)                            */}
      {/* ========================================================================= */}
      <div
        className={`${mobileView === 'chat' ? 'hidden md:flex' : 'flex'
          } w-full md:w-[340px] lg:w-[380px] border-r border-[var(--border-color)] bg-[var(--bg-card)] flex-col shrink-0 z-10 transition-all duration-200 h-full overflow-hidden relative`}
      >
        <div className="flex flex-col flex-1 min-h-0 overflow-hidden">

          {/* Mobile Chat Header (md:hidden) */}
          <div className="md:hidden px-4 pt-3.5 pb-2.5 bg-[var(--bg-card)] border-b border-[var(--border-color)] flex items-center justify-between shrink-0 select-none">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleBackNavigation}
                className="p-1.5 -ml-2 rounded-full hover:bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer flex items-center justify-center"
                title="Back to Dashboard"
              >
                <ChevronLeft className="w-5 h-5 stroke-[2.5]" />
              </button>
              <h1 className="text-xl font-bold text-[var(--text-primary)] tracking-tight">
                Chat
              </h1>
            </div>
            <div className="flex items-center gap-1.5 text-[var(--text-primary)]">
              <button
                type="button"
                onClick={() => {
                  if (chatFilter === 'channels') {
                    setIsCreateChannelOpen(true);
                  } else {
                    setIsAddContactModalOpen(true);
                  }
                }}
                className="w-8 h-8 rounded-full bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white flex items-center justify-center shadow-md transition-transform hover:scale-105 active:scale-95 cursor-pointer"
                title={chatFilter === 'channels' ? 'New Channel' : 'New Direct Message'}
              >
                <Plus className="w-5 h-5 font-black stroke-[3]" />
              </button>
              <button
                type="button"
                onClick={() => setIsHeaderMenuOpen(!isHeaderMenuOpen)}
                className="p-1.5 rounded-full hover:bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                title="More options"
              >
                <MoreVertical className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Desktop Header (hidden md:flex) */}
          <div className="hidden md:flex p-3.5 sm:p-4 border-b border-[var(--border-color)] bg-[var(--bg-elevated)] items-center justify-between shrink-0">
            <div className="flex items-center gap-2">
              <h2 className="font-semibold text-xl text-[var(--text-primary)] tracking-tight">
                {chatFilter === 'calls'
                  ? 'Calls & Conference'
                  : chatFilter === 'channels'
                    ? 'Team Channels'
                    : chatFilter === 'teams'
                      ? 'Team Chats'
                      : chatFilter === 'unread'
                        ? 'Unread Messages'
                        : chatFilter === 'dms'
                          ? 'Direct Messages'
                          : 'All Messages'}
              </h2>
              <span className="px-2 py-0.5 rounded-full bg-[var(--bg-card)] border border-[var(--border-color)] text-[11px] font-semibold text-[var(--text-secondary)]">
                {chatFilter === 'calls'
                  ? contacts.filter((c) => c.id !== AI_ASSISTANT_ID).length
                  : unifiedSortedList.length}
              </span>
            </div>

            {/* Desktop Header Action Buttons */}
            <div className="flex items-center gap-1.5 relative">
              <button
                type="button"
                onClick={() => {
                  if (chatFilter === 'channels') {
                    setIsCreateChannelOpen(true);
                  } else {
                    setIsAddContactModalOpen(true);
                  }
                }}
                className="w-8 h-8 rounded-lg bg-[var(--accent-primary)] hover:opacity-90 text-white flex items-center justify-center shadow-sm transition-all cursor-pointer"
                title={chatFilter === 'channels' ? 'New Channel' : 'New Direct Message'}
                aria-label={chatFilter === 'channels' ? 'New Channel' : 'New Direct Message'}
              >
                <Plus className="w-5 h-5 font-black stroke-[3]" />
              </button>

              <button
                onClick={() => setIsHeaderMenuOpen(!isHeaderMenuOpen)}
                className="p-1.5 rounded-full hover:bg-[var(--bg-active-nav)] text-[var(--text-secondary)] hover:text-white transition-colors cursor-pointer"
                title="Options"
              >
                <MoreVertical className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Header Dropdown Menu (Shared by both Mobile and Desktop) */}
          <AnimatePresence>
            {isHeaderMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setIsHeaderMenuOpen(false)}
                />
                <motion.div
                  initial={{ opacity: 0, scale: 0.95, y: -5 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.95, y: -5 }}
                  className="absolute right-3 top-13 w-52 bg-[var(--bg-elevated)] border border-[var(--border-color)] rounded-2xl shadow-2xl py-1.5 z-50 text-xs font-semibold"
                >
                  <button
                    onClick={() => {
                      setIsAddContactModalOpen(true);
                      setIsHeaderMenuOpen(false);
                    }}
                    className="w-full px-4 py-2.5 text-left hover:bg-[var(--bg-active-nav)] flex items-center gap-2.5 text-[var(--text-secondary)] cursor-pointer"
                  >
                    <UserPlus className="w-4 h-4 text-blue-400" />
                    <span>New chat</span>
                  </button>
                  <button
                    onClick={() => {
                      setIsCreateChannelOpen(true);
                      setIsHeaderMenuOpen(false);
                    }}
                    className="w-full px-4 py-2.5 text-left hover:bg-[var(--bg-active-nav)] flex items-center gap-2.5 text-[var(--text-secondary)] cursor-pointer"
                  >
                    <Hash className="w-4 h-4 text-blue-400" />
                    <span>New group channel</span>
                  </button>
                  <button
                    onClick={() => {
                      openConferencePicker('video', '');
                      setIsHeaderMenuOpen(false);
                    }}
                    className="w-full px-4 py-2.5 text-left hover:bg-[var(--bg-active-nav)] flex items-center gap-2.5 text-[var(--text-secondary)] cursor-pointer"
                  >
                    <Video className="w-4 h-4 text-emerald-400" />
                    <span>New conference call</span>
                  </button>
                  <button
                    onClick={() => {
                      setIsDocumentPickerOpen(true);
                      setIsHeaderMenuOpen(false);
                    }}
                    className="w-full px-4 py-2.5 text-left hover:bg-[var(--bg-active-nav)] flex items-center gap-2.5 text-[var(--text-secondary)] cursor-pointer"
                  >
                    <FileText className="w-4 h-4 text-blue-400" />
                    <span>Shared files</span>
                  </button>
                  <div className="w-full h-px bg-[var(--bg-active-nav)] my-1" />
                  <button
                    onClick={() => {
                      setIsSettingsModalOpen(true);
                      setIsHeaderMenuOpen(false);
                    }}
                    className="w-full px-4 py-2.5 text-left hover:bg-[var(--bg-active-nav)] flex items-center gap-2.5 text-[var(--text-muted)] hover:text-[var(--text-secondary)] cursor-pointer"
                  >
                    <Settings className="w-4 h-4" />
                    <span>Settings</span>
                  </button>
                </motion.div>
              </>
            )}
          </AnimatePresence>

          {/* Search Input */}
          <div className="px-3 py-2 bg-[var(--bg-card)] shrink-0">
            <div className="relative flex items-center bg-[var(--bg-elevated)] rounded-full px-4 py-2 focus-within:ring-1 focus-within:ring-blue-500/50">
              <Search className="w-4 h-4 text-[var(--text-muted)] mr-2.5 shrink-0" />
              <input
                type="text"
                placeholder="Search chats, contacts, or channels..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full bg-transparent text-xs font-normal outline-none text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
              />
              {searchQuery && (
                <button onClick={() => setSearchQuery('')} className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer">
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Filter Chips Bar */}
          <div className="px-3 pb-2.5 flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0 border-b border-[var(--border-color)]">
            {[
              { id: 'all', label: 'All', count: 0 },
              { id: 'unread', label: 'Unread', count: totalUnreadCount },
              { id: 'dms', label: 'Direct', count: dmUnreadCount },
              { id: 'teams', label: 'Groups', count: teamUnreadCount },
              { id: 'channels', label: 'Channels', count: channelUnreadCount },
              { id: 'calls', label: 'Calls', count: 0 },
            ].map((f) => (
              <button
                key={f.id}
                onClick={() => {
                  setChatFilter(f.id as any);
                  if (f.id === 'dms') setNavRailTab('chats');
                  if (f.id === 'teams') setNavRailTab('teams');
                  if (f.id === 'channels') setNavRailTab('channels');
                  if (f.id === 'calls') setNavRailTab('calls');
                  if (f.id === 'all' || f.id === 'unread') setNavRailTab('chats');
                }}
                className={`px-3 py-1 rounded-full text-xs font-semibold whitespace-nowrap transition-all cursor-pointer flex items-center gap-1.5 ${chatFilter === f.id
                  ? 'bg-blue-600 text-white font-bold shadow-md shadow-blue-500/25 border border-blue-400/30'
                  : 'bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text-secondary)] hover:bg-[var(--bg-active-nav)]'
                  }`}
              >
                <span>{f.label}</span>
                {f.count > 0 && (
                  <span className={`text-[11px] font-black ${chatFilter === f.id ? 'text-white' : 'text-[var(--text-muted)]'}`}>
                    {f.count}
                  </span>
                )}
              </button>
            ))}
          </div>

          {/* Dynamic Scrollable Conversation List OR Calls & Conference Section */}
          <div className="flex-1 overflow-y-auto overscroll-contain divide-y divide-[var(--border-color)] custom-scroll-area pb-24">
            {chatFilter === 'calls' ? (
              <div className="divide-y divide-[var(--border-color)]">
                {/* Conference Call Starter Banner */}
                <div className="p-3.5 space-y-2.5 bg-[var(--bg-elevated)]/40">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                      Start Conference Call
                    </span>
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-400">
                      2–8 People
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => openConferencePicker('video', '')}
                      className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shadow-sm transition-all cursor-pointer active:scale-95"
                    >
                      <Video className="w-4 h-4" />
                      <span>Video Conference</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openConferencePicker('audio', '')}
                      className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-sm transition-all cursor-pointer active:scale-95"
                    >
                      <Phone className="w-4 h-4" />
                      <span>Audio Conference</span>
                    </button>
                  </div>
                </div>

                {/* Quick Direct Dial List */}
                <div className="px-3.5 py-2 bg-[var(--bg-card)]">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    Quick Call Teammates
                  </span>
                </div>
                {contacts
                  .filter((c) => {
                    if (c.id === AI_ASSISTANT_ID) return false;
                    if (!searchQuery.trim()) return true;
                    const q = searchQuery.toLowerCase();
                    return (
                      c.name?.toLowerCase().includes(q) ||
                      c.email?.toLowerCase().includes(q)
                    );
                  })
                  .map((contact) => {
                    const cUid = String(contact.uid || contact.id);
                    const isOnline = Boolean(presenceMap[cUid]?.isOnline ?? contact.isOnline);
                    return (
                      <div
                        key={cUid}
                        className="flex items-center justify-between gap-3 px-3.5 py-3 hover:bg-[var(--bg-elevated)] transition-colors"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="relative shrink-0">
                            <img
                              src={resolveAvatar(contact.profilePhoto, contact.name)}
                              alt={contact.name}
                              className="w-10 h-10 rounded-full object-cover ring-1 ring-[var(--border-color)]"
                            />
                            <span
                              className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full border-2 border-[var(--bg-card)] ${
                                isOnline ? 'bg-emerald-500' : 'bg-[var(--text-muted)]'
                              }`}
                            />
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-[var(--text-primary)] truncate">
                              {contact.name}
                            </p>
                            <p className="text-[11px] text-[var(--text-muted)] truncate">
                              {contact.designation || contact.department || contact.email}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              initiateCall({
                                receiverId: cUid,
                                receiverName: contact.name,
                                receiverAvatar: contact.profilePhoto,
                                callType: 'audio',
                              })
                            }
                            className="p-2 rounded-full bg-[var(--bg-elevated)] hover:bg-emerald-500/20 text-[var(--text-secondary)] hover:text-emerald-400 transition-colors cursor-pointer"
                            title={`Audio Call ${contact.name}`}
                          >
                            <Phone className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              initiateCall({
                                receiverId: cUid,
                                receiverName: contact.name,
                                receiverAvatar: contact.profilePhoto,
                                callType: 'video',
                              })
                            }
                            className="p-2 rounded-full bg-[var(--bg-elevated)] hover:bg-blue-500/20 text-[var(--text-secondary)] hover:text-blue-400 transition-colors cursor-pointer"
                            title={`Video Call ${contact.name}`}
                          >
                            <Video className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
              </div>
            ) : (
            <>
            {unifiedSortedList.map((item) => {
              const isSelected = selectedConversationId === item.convId;

              return (
                <button
                  key={item.convId}
                  onClick={() => handleSelectConversation(item.type, item.targetId)}
                  className={`w-full flex items-center gap-3 px-3 py-3 text-left transition-all cursor-pointer ${isSelected ? 'bg-[var(--bg-active-nav)]' : 'hover:bg-[var(--bg-elevated)]'
                    }`}
                >
                  {/* Avatar */}
                  <div className="relative shrink-0">
                    {item.type === 'ai' ? (
                      <div className="w-12 h-12 rounded-full bg-[var(--accent-primary)] flex items-center justify-center shadow-sm">
                        <Sparkles className="w-6 h-6 text-white" />
                      </div>
                    ) : item.type === 'channel' ? (
                      <div className="w-12 h-12 rounded-full bg-[var(--bg-secondary)] border border-blue-500/30 text-blue-400 flex items-center justify-center shrink-0">
                        {item.isPrivate ? <Lock className="w-5 h-5 text-amber-400" /> : <Hash className="w-6 h-6" />}
                      </div>
                    ) : item.type === 'team' ? (
                      <div className="w-12 h-12 rounded-full bg-[var(--bg-secondary)] border border-blue-500/30 text-blue-400 flex items-center justify-center shrink-0">
                        <Users className="w-5 h-5" />
                      </div>
                    ) : (
                      <img
                        src={resolveAvatar(item.avatar, item.name)}
                        alt={item.name}
                        className="w-12 h-12 rounded-full object-cover ring-1 ring-[var(--border-color)]"
                      />
                    )}
                    {item.type === 'dm' && (
                      <span
                        className={`absolute bottom-0 right-0 w-3 h-3 rounded-full border-2 border-[var(--bg-card)] ${item.status === 'busy'
                          ? 'bg-rose-500'
                          : item.status === 'away'
                            ? 'bg-amber-400'
                            : item.isOnline
                              ? 'bg-emerald-500'
                              : 'bg-[var(--text-muted)]'
                          }`}
                      />
                    )}
                    {item.type === 'ai' && (
                      <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-500 border-2 border-[var(--bg-card)]" />
                    )}
                  </div>

                  {/* Conversation Info */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between mb-0.5">
                      <span className="font-bold text-sm text-[var(--text-primary)] truncate flex items-center gap-1.5">
                        {item.type === 'channel' && <span className="text-blue-400">#</span>}
                        <span>{item.name}</span>
                        {item.type === 'ai' && (
                          <span className="px-1.5 py-0.2 bg-purple-500/20 text-purple-300 text-[9px] font-black rounded-sm uppercase tracking-wider">
                            AI
                          </span>
                        )}
                        {item.type === 'team' && (
                          <span className="px-1.5 py-0.2 bg-blue-500/20 text-blue-300 text-[9px] font-black rounded-sm uppercase tracking-wider">
                            Team
                          </span>
                        )}
                      </span>
                      <span className="text-[11px] text-[var(--text-muted)] shrink-0 font-medium">
                        {item.formattedTime || (item.type === 'ai' ? 'Live' : '')}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 min-w-0">
                      <p className={`text-xs min-w-0 flex items-center gap-1.5 ${item.unreadCount > 0 ? 'text-[var(--text-primary)] font-semibold' : 'text-[var(--text-muted)]'}`}>
                        <span className="truncate">{item.previewText}</span>
                        {item.isLastMe && (
                          <MessageStatus
                            status={item.lastMessageStatus}
                            isRead={item.isLastRead}
                            isMe={true}
                            showFailedAction={false}
                            className="shrink-0"
                          />
                        )}
                      </p>
                      {!isSelected && item.unreadCount > 0 && (
                        <span className="ml-2 min-w-5 h-5 px-1.5 bg-blue-600 text-white text-xs font-semibold rounded-full inline-flex items-center justify-center shrink-0">
                          {item.unreadCount > 99 ? '99+' : item.unreadCount}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}

            {unifiedSortedList.length === 0 && (
              <div className="p-8 text-center text-[var(--text-muted)] space-y-2">
                <Search className="w-8 h-8 mx-auto opacity-40 mb-2" />
                <p className="text-xs font-bold text-[var(--text-secondary)]">
                  {searchQuery ? `No results matching "${searchQuery}"` : 'No conversations found'}
                </p>
                {searchQuery ? (
                  <button
                    onClick={() => setSearchQuery('')}
                    className="mt-2 px-3 py-1 bg-[var(--bg-elevated)] hover:bg-[var(--bg-active-nav)] rounded-lg text-xs font-semibold text-blue-400 cursor-pointer"
                  >
                    Clear search
                  </button>
                ) : (
                  <button
                    onClick={() => setIsAddContactModalOpen(true)}
                    className="mt-2 px-3 py-1.5 bg-[var(--accent-primary)] hover:opacity-90 text-white rounded-lg text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5 shadow-sm"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Start Direct Message</span>
                  </button>
                )}
              </div>
            )}
            </>
            )}
          </div>

          {/* Floating Action Button */}
          <button
            onClick={() => {
              if (chatFilter === 'channels') {
                setIsCreateChannelOpen(true);
              } else {
                setIsAddContactModalOpen(true);
              }
            }}
            className="md:hidden absolute bottom-22 right-4 w-13 h-13 rounded-xl bg-[var(--accent-primary)] hover:opacity-90 text-white shadow-lg flex items-center justify-center cursor-pointer transition-all active:scale-95 z-30"
            title="New Chat"
            aria-label="New Chat"
          >
            <MessageSquarePlus className="w-6 h-6 stroke-[2.5]" />
          </button>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* ZONE 3: MAIN CANVAS (EMPTY STATE vs ACTIVE CHAT)                          */}
      {/* ========================================================================= */}
      <div
        className={`${mobileView === 'chat' ? 'flex' : 'hidden md:flex'
          } flex-1 min-w-0 flex-col justify-between overflow-hidden bg-[var(--bg-main)] relative h-full`}
      >
        {!hasActiveConversation ? (
          /* EMPTY STATE SCREEN */
          <div className="h-full w-full flex flex-col items-center justify-center p-6 sm:p-10 text-center bg-[var(--bg-card)] relative select-none">
            {/* Top Navigation Bar with Back Button */}
            <div className="absolute top-0 left-0 right-0 p-3.5 flex items-center justify-between z-20">
              <button
                type="button"
                onClick={handleBackNavigation}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--bg-elevated)] hover:bg-[var(--bg-active-nav)] border border-[var(--border-color)] text-[var(--text-secondary)] hover:text-blue-400 text-xs font-semibold shadow-md transition-all active:scale-95 cursor-pointer"
                title="Back"
              >
                <ChevronLeft className="w-4 h-4 stroke-[2.5]" />
                <span>Back</span>
              </button>
            </div>

            <div className="mb-6 relative">
              <div className="w-24 h-24 rounded-full bg-[var(--bg-secondary)] border-2 border-[var(--accent-primary)]/35 flex items-center justify-center shadow-[var(--shadow-card)]">
                <div className="w-16 h-16 rounded-full bg-[var(--bg-elevated)] flex items-center justify-center shadow-inner">
                  <MessageSquare className="w-8 h-8 text-blue-400" />
                </div>
              </div>
              <div className="absolute -bottom-1 -right-1 w-7 h-7 rounded-full bg-[var(--accent-primary)] text-white flex items-center justify-center font-semibold shadow-sm">
                <Sparkles className="w-4 h-4" />
              </div>
            </div>

            <h1 className="text-2xl sm:text-3xl font-bold text-[var(--text-primary)] tracking-tight mb-2">
              Project System Communication
            </h1>
            <p className="text-xs sm:text-sm text-[var(--text-muted)] max-w-lg leading-relaxed mb-8">
              Select an employee or project channel from the directory to start messaging. Send project files, collaborate with teammates, or consult the AI Assistant.
            </p>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-5 sm:gap-8 max-w-xl w-full mb-12">
              <button
                onClick={() => setIsDocumentPickerOpen(true)}
                className="flex flex-col items-center gap-2 group cursor-pointer focus:outline-none"
              >
                <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-[var(--bg-elevated)] group-hover:bg-[var(--bg-active-nav)] border border-blue-500/40 text-blue-400 flex items-center justify-center shadow-lg transition-all duration-200 group-hover:scale-110 active:scale-95">
                  <FileText className="w-6 h-6 sm:w-7 sm:h-7" />
                </div>
                <div className="text-center">
                  <span className="block text-xs sm:text-sm font-semibold text-[var(--text-primary)] group-hover:text-blue-400 transition-colors">
                    Send document
                  </span>
                  <span className="text-[10px] text-[var(--text-muted)]">Share workspace files</span>
                </div>
              </button>

              <button
                onClick={() => setIsAddContactModalOpen(true)}
                className="flex flex-col items-center gap-2 group cursor-pointer focus:outline-none"
              >
                <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-[var(--bg-elevated)] group-hover:bg-[var(--bg-active-nav)] border border-blue-500/40 text-blue-400 flex items-center justify-center shadow-lg transition-all duration-200 group-hover:scale-110 active:scale-95">
                  <UserPlus className="w-6 h-6 sm:w-7 sm:h-7" />
                </div>
                <div className="text-center">
                  <span className="block text-xs sm:text-sm font-semibold text-[var(--text-primary)] group-hover:text-blue-400 transition-colors">
                    Add contact
                  </span>
                  <span className="text-[10px] text-[var(--text-muted)]">Start direct message</span>
                </div>
              </button>

              <button
                onClick={() => openConferencePicker('video', '')}
                className="flex flex-col items-center gap-2 group cursor-pointer focus:outline-none"
              >
                <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-[var(--bg-elevated)] group-hover:bg-[var(--bg-active-nav)] border border-emerald-500/40 text-emerald-400 flex items-center justify-center shadow-lg transition-all duration-200 group-hover:scale-110 active:scale-95">
                  <Video className="w-6 h-6 sm:w-7 sm:h-7" />
                </div>
                <div className="text-center">
                  <span className="block text-xs sm:text-sm font-semibold text-[var(--text-primary)] group-hover:text-emerald-400 transition-colors">
                    Conference call
                  </span>
                  <span className="text-[10px] text-[var(--text-muted)]">Group audio or video</span>
                </div>
              </button>

              <button
                onClick={() => handleSelectConversation('ai', AI_ASSISTANT_ID)}
                className="flex flex-col items-center gap-2 group cursor-pointer focus:outline-none"
              >
                <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-[var(--bg-elevated)] group-hover:bg-[var(--bg-active-nav)] border border-purple-500/40 text-purple-400 flex items-center justify-center shadow-lg transition-all duration-200 group-hover:scale-110 active:scale-95">
                  <Sparkles className="w-6 h-6 sm:w-7 sm:h-7" />
                </div>
                <div className="text-center">
                  <span className="block text-xs sm:text-sm font-semibold text-[var(--text-primary)] group-hover:text-purple-400 transition-colors">
                    Ask AI Assistant
                  </span>
                  <span className="text-[10px] text-[var(--text-muted)]">Project queries & tips</span>
                </div>
              </button>
            </div>

            {/* Mobile Button: View Conversations List */}
            <button
              type="button"
              onClick={() => setMobileView('list')}
              className="md:hidden -mt-4 mb-8 px-5 py-2.5 rounded-lg bg-[var(--accent-primary)] hover:opacity-90 text-white text-xs font-semibold flex items-center gap-2 shadow-sm transition-all active:scale-95 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4 stroke-[2.5]" />
              <span>Back to Conversations List</span>
            </button>

            <div className="absolute bottom-6 flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
              <Lock className="w-3.5 h-3.5 text-blue-400" />
              <span>Multi-tenant organization security active • {activeOrganization?.organizationName || 'PMS'}</span>
            </div>
          </div>
        ) : (
          /* ACTIVE CHAT SCREEN */
          <>
            {/* Active Chat Header */}
            <div className="h-15 border-b border-[var(--border-color)] px-4 sm:px-5 flex items-center justify-between shrink-0 bg-[var(--bg-elevated)] z-10">
              <div className="flex items-center gap-3 min-w-0">
                {/* Back to conversations button (mobile + desktop active chat) */}
                <button
                  type="button"
                  onClick={handleBackNavigation}
                  className="p-1.5 -ml-1 rounded-lg hover:bg-[var(--bg-active-nav)] text-[var(--text-secondary)] hover:text-blue-400 transition-colors cursor-pointer"
                  title="Back to conversations"
                  aria-label="Back to conversations"
                >
                  <ChevronLeft className="w-5 h-5 sm:w-6 sm:h-6 stroke-[2.5]" />
                </button>

                {/* Avatar and Channel/Team/Contact Details (Click to open conversation details) */}
                <div
                  onClick={toggleDetailsPanel}
                  className="cursor-pointer group flex items-center gap-3 min-w-0 select-none"
                  title="View conversation info"
                >
                  {selectedConversationType === 'channel' ? (
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-full bg-[var(--bg-secondary)] border border-blue-500/30 text-blue-400 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                        {activeChannelObj?.isPrivate ? <Lock className="w-5 h-5 text-amber-400" /> : <Hash className="w-5 h-5" />}
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm font-bold text-[var(--text-primary)] group-hover:text-blue-400 transition-colors truncate">
                          #{activeChannelObj?.name || 'channel'}
                        </h3>
                        <p className="text-[11px] text-[var(--text-muted)] truncate">
                          {activeChannelObj?.description || `${activeChannelObj?.membersCount || 6} members`}
                        </p>
                      </div>
                    </div>
                  ) : selectedConversationType === 'team' ? (
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-full bg-[var(--bg-secondary)] border border-blue-500/30 text-blue-400 flex items-center justify-center shrink-0 shadow-sm group-hover:scale-105 transition-transform">
                        <Users className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm font-bold text-[var(--text-primary)] group-hover:text-blue-400 transition-colors truncate flex items-center gap-2">
                          <span>{activeTeamObj?.name || 'Team Workspace'}</span>
                          <span className="px-1.5 py-0.2 rounded bg-blue-500/20 text-blue-300 text-[10px] font-bold">
                            {activeTeamObj?.department || 'Team'}
                          </span>
                        </h3>
                        <p className="text-[11px] text-[var(--text-muted)] truncate">
                          {activeTeamObj?.description || `${activeTeamObj?.membersCount || 4} team members`}
                        </p>
                      </div>
                    </div>
                  ) : (
                    (() => {
                      const livePresence =
                        presenceMap[String(activeContactObj?.uid || activeContactObj?.id || '')] ||
                        presenceMap[String(activeContactObj?.id || '')];
                      const contactOnline = livePresence ? livePresence.isOnline : Boolean(activeContactObj?.isOnline);
                      const contactStatus = livePresence ? livePresence.status : (activeContactObj as any)?.status;
                      const contactLastSeen = livePresence?.lastSeen || (activeContactObj as any)?.lastSeen;
                      const activeActivity = selectedConversationId ? storeTypingUsers[selectedConversationId] : null;
                      const activityLabel =
                        activeActivity?.activity === 'recording'
                          ? 'Recording audio...'
                          : activeActivity?.activity === 'uploading'
                            ? 'Sending attachment...'
                            : activeActivity || typingUserInActiveConv
                              ? 'Typing...'
                              : null;

                      return (
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="relative shrink-0 group-hover:scale-105 transition-transform">
                            <img
                              src={resolveAvatar(activeContactObj?.profilePhoto, activeContactObj?.name || 'Contact', (activeContactObj as any)?.gender)}
                              alt="avatar"
                              className="w-10 h-10 rounded-full object-cover ring-1 ring-[var(--border-color)]"
                            />
                            <span
                              className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full border-2 border-[var(--border-color)] ${activeContactObj?.id === AI_ASSISTANT_ID
                                ? 'bg-purple-500'
                                : contactStatus === 'busy'
                                  ? 'bg-rose-500'
                                  : contactStatus === 'away'
                                    ? 'bg-amber-400'
                                    : contactOnline
                                      ? 'bg-emerald-500'
                                      : 'bg-[var(--text-muted)]'
                                }`}
                            />
                          </div>
                          <div className="min-w-0">
                            <h3 className="text-sm font-bold text-[var(--text-primary)] group-hover:text-blue-400 transition-colors truncate">
                              {activeContactObj?.name || 'Teammate'}
                            </h3>
                            <div className="text-[11px] truncate flex items-center gap-1.5">
                              {activeContactObj?.id === AI_ASSISTANT_ID ? (
                                <span className="text-purple-400 font-medium">AI Copilot Active</span>
                              ) : activityLabel ? (
                                <span className="text-emerald-400 font-medium flex items-center gap-1">
                                  <span>{activityLabel}</span>
                                </span>
                              ) : contactStatus === 'busy' ? (
                                <span className="text-rose-400 font-medium flex items-center gap-1">
                                  <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse" />
                                  Busy • Do Not Disturb
                                </span>
                              ) : contactStatus === 'away' ? (
                                <span className="text-amber-400 font-medium flex items-center gap-1">
                                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                                  Away
                                </span>
                              ) : contactOnline ? (
                                <span className="text-emerald-400 font-medium flex items-center gap-1">
                                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                                  Online
                                </span>
                              ) : (
                                <span className="text-[var(--text-muted)]">
                                  {formatLastSeen(contactLastSeen, false)}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })()
                  )}
                </div>
              </div>

              {/* Header Action Icons — Windows (Voice, Video, Search, Menu) & Android (Video, Voice, Menu) */}
              <div className="flex items-center gap-1 sm:gap-1.5 shrink-0 relative" ref={headerMenuRef}>
                {/* Windows / Desktop Order: 1. Voice Call, 2. Video Call, 3. Search Messages, 4. Three-Dot Menu */}
                <div className="hidden md:flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleStartCall('audio')}
                    className="p-2 rounded-full hover:bg-[var(--bg-active-nav)] text-[var(--text-secondary)] hover:text-emerald-400 transition-colors cursor-pointer"
                    title="Voice Call"
                    aria-label="Voice Call"
                  >
                    <Phone className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleStartCall('video')}
                    className="p-2 rounded-full hover:bg-[var(--bg-active-nav)] text-[var(--text-secondary)] hover:text-blue-400 transition-colors cursor-pointer"
                    title="Video Call"
                    aria-label="Video Call"
                  >
                    <Video className="w-5 h-5" />
                  </button>
                  <button
                    ref={threadSearchButtonRef}
                    type="button"
                    onClick={() => {
                      const next = !showThreadSearch;
                      setShowThreadSearch(next);
                      if (!next) setMessageSearchQuery('');
                    }}
                    className={`p-2 rounded-full transition-colors cursor-pointer ${
                      showThreadSearch
                        ? 'bg-[var(--accent-primary)] text-white shadow-xs'
                        : 'hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                    title={showThreadSearch ? 'Close search' : 'Search Messages'}
                    aria-label="Search Messages"
                  >
                    <Search className="w-5 h-5" />
                  </button>
                </div>

                {/* Android / Mobile Order: 1. Video Call, 2. Voice Call, (3. Three-Dot Menu below) */}
                <div className="flex md:hidden items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => handleStartCall('video')}
                    className="p-2 rounded-full hover:bg-[var(--bg-active-nav)] text-[var(--text-secondary)] hover:text-blue-400 transition-colors cursor-pointer"
                    title="Video Call"
                    aria-label="Video Call"
                  >
                    <Video className="w-4.5 h-4.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleStartCall('audio')}
                    className="p-2 rounded-full hover:bg-[var(--bg-active-nav)] text-[var(--text-secondary)] hover:text-emerald-400 transition-colors cursor-pointer"
                    title="Voice Call"
                    aria-label="Voice Call"
                  >
                    <Phone className="w-4.5 h-4.5" />
                  </button>
                </div>

                {/* Three-Dot Overflow Menu Button (Windows #4, Android #3) */}
                <button
                  type="button"
                  onClick={() => {
                    setShowHeaderMenu((v) => !v);
                    setShowMuteSubmenu(false);
                  }}
                  className={`p-2 rounded-full transition-colors cursor-pointer ${
                    showHeaderMenu
                      ? 'bg-[var(--bg-active-nav)] text-[var(--text-primary)]'
                      : 'hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                  title="Conversation options"
                  aria-label="Conversation options"
                  aria-expanded={showHeaderMenu}
                >
                  <MoreVertical className="w-5 h-5" />
                </button>

                {/* Glassmorphic Three-Dot Menu Dropdown */}
                <AnimatePresence>
                  {showHeaderMenu && (
                    <motion.div
                      initial={{ opacity: 0, scale: 0.95, y: -6 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.95, y: -6 }}
                      transition={{ duration: 0.14 }}
                      className="absolute right-0 top-full mt-2 w-60 rounded-2xl bg-[var(--bg-elevated)]/95 backdrop-blur-xl border border-[var(--border-color)] shadow-2xl z-50 py-1.5 text-xs font-medium text-[var(--text-primary)] overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setDetailsInitialSection('overview');
                          if (!detailsPanelOpen) toggleDetailsPanel();
                          setShowHeaderMenu(false);
                        }}
                        className="w-full px-3.5 py-2.5 text-left hover:bg-[var(--bg-hover)] flex items-center gap-3 transition-colors cursor-pointer"
                      >
                        <Info className="w-4 h-4 text-[var(--text-secondary)]" />
                        <span>{selectedConversationType === 'dm' ? 'View Contact Info' : 'Group Info'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setShowThreadSearch(true);
                          setShowHeaderMenu(false);
                        }}
                        className="w-full px-3.5 py-2.5 text-left hover:bg-[var(--bg-hover)] flex items-center gap-3 transition-colors cursor-pointer"
                      >
                        <Search className="w-4 h-4 text-[var(--text-secondary)]" />
                        <span>Search Messages</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setDetailsInitialSection('files');
                          if (!detailsPanelOpen) toggleDetailsPanel();
                          setShowHeaderMenu(false);
                        }}
                        className="w-full px-3.5 py-2.5 text-left hover:bg-[var(--bg-hover)] flex items-center gap-3 transition-colors cursor-pointer"
                      >
                        <FileText className="w-4 h-4 text-[var(--text-secondary)]" />
                        <span>Media, Links and Documents</span>
                      </button>

                      {selectedConversationId && mutedConversations.has(selectedConversationId) ? (
                        <button
                          type="button"
                          onClick={() => {
                            handleToggleMuteCurrent();
                            setShowHeaderMenu(false);
                          }}
                          className="w-full px-3.5 py-2.5 text-left hover:bg-[var(--bg-hover)] flex items-center gap-3 transition-colors cursor-pointer"
                        >
                          <Bell className="w-4 h-4 text-amber-400" />
                          <span>Unmute Notifications</span>
                        </button>
                      ) : (
                        <div>
                          <button
                            type="button"
                            onClick={() => setShowMuteSubmenu((v) => !v)}
                            className="w-full px-3.5 py-2.5 text-left hover:bg-[var(--bg-hover)] flex items-center justify-between transition-colors cursor-pointer"
                          >
                            <span className="flex items-center gap-3">
                              <BellOff className="w-4 h-4 text-[var(--text-secondary)]" />
                              <span>Mute Notifications</span>
                            </span>
                            <ChevronDown className={`w-3.5 h-3.5 text-[var(--text-muted)] transition-transform ${showMuteSubmenu ? 'rotate-180' : ''}`} />
                          </button>
                          {showMuteSubmenu && (
                            <div className="bg-[var(--bg-card)]/70 border-y border-[var(--border-color)] py-1">
                              <button
                                type="button"
                                onClick={() => {
                                  handleToggleMuteCurrent('8h');
                                  setShowMuteSubmenu(false);
                                  setShowHeaderMenu(false);
                                }}
                                className="w-full pl-10 pr-3.5 py-1.5 text-left text-[11px] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
                              >
                                8 Hours
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  handleToggleMuteCurrent('1w');
                                  setShowMuteSubmenu(false);
                                  setShowHeaderMenu(false);
                                }}
                                className="w-full pl-10 pr-3.5 py-1.5 text-left text-[11px] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
                              >
                                1 Week
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  handleToggleMuteCurrent('always');
                                  setShowMuteSubmenu(false);
                                  setShowHeaderMenu(false);
                                }}
                                className="w-full pl-10 pr-3.5 py-1.5 text-left text-[11px] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
                              >
                                Always
                              </button>
                            </div>
                          )}
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          handleTogglePinCurrent();
                          setShowHeaderMenu(false);
                        }}
                        className="w-full px-3.5 py-2.5 text-left hover:bg-[var(--bg-hover)] flex items-center gap-3 transition-colors cursor-pointer"
                      >
                        <Pin className={`w-4 h-4 ${selectedConversationId && pinnedConversations.has(selectedConversationId) ? 'text-blue-400' : 'text-[var(--text-secondary)]'}`} />
                        <span>{selectedConversationId && pinnedConversations.has(selectedConversationId) ? 'Unpin Conversation' : 'Pin Conversation'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          handleToggleArchiveCurrent();
                          setShowHeaderMenu(false);
                        }}
                        className="w-full px-3.5 py-2.5 text-left hover:bg-[var(--bg-hover)] flex items-center gap-3 transition-colors cursor-pointer"
                      >
                        {selectedConversationId && archivedConversations.has(selectedConversationId) ? (
                          <ArchiveRestore className="w-4 h-4 text-blue-400" />
                        ) : (
                          <Archive className="w-4 h-4 text-[var(--text-secondary)]" />
                        )}
                        <span>{selectedConversationId && archivedConversations.has(selectedConversationId) ? 'Unarchive Conversation' : 'Archive Conversation'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setDetailsInitialSection('starred');
                          if (!detailsPanelOpen) toggleDetailsPanel();
                          setShowHeaderMenu(false);
                        }}
                        className="w-full px-3.5 py-2.5 text-left hover:bg-[var(--bg-hover)] flex items-center gap-3 transition-colors cursor-pointer"
                      >
                        <Star className="w-4 h-4 text-[var(--text-secondary)]" />
                        <span>Starred Messages</span>
                      </button>

                      <div className="h-px bg-[var(--border-color)] my-1" />

                      <button
                        type="button"
                        onClick={() => {
                          setShowHeaderMenu(false);
                          setClearChatModalOpen(true);
                        }}
                        className="w-full px-3.5 py-2.5 text-left hover:bg-rose-500/10 flex items-center gap-3 text-rose-500 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                        <span>Clear Chat</span>
                      </button>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>

            {/* In-Thread Search Input */}
            <AnimatePresence>
              {showThreadSearch && (
                <motion.div
                  ref={threadSearchContainerRef}
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  className="px-4 py-2 border-b border-[var(--border-color)] bg-[var(--bg-elevated)] flex items-center gap-2.5 z-10 shrink-0 shadow-inner"
                >
                  <Search className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                  <input
                    type="text"
                    placeholder="Search in this chat..."
                    value={messageSearchQuery}
                    onChange={(e) => setMessageSearchQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        setShowThreadSearch(false);
                        setMessageSearchQuery('');
                      }
                    }}
                    className="w-full bg-transparent text-xs font-medium outline-none text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                    autoFocus
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setShowThreadSearch(false);
                      setMessageSearchQuery('');
                    }}
                    className="p-1 rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer shrink-0"
                    title="Close search"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Message Feed Area */}
            <div
              ref={messageFeedRef}
              onScroll={(e) => {
                const el = e.currentTarget;
                const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
                setShowScrollToBottom(distanceFromBottom > 180);
              }}
              className="relative flex-1 overflow-y-auto min-h-0 p-4 sm:p-6 space-y-3 bg-[var(--bg-main)] custom-scroll-area"
            >
              {hasMoreOlder && (
                <div className="flex justify-center pb-2">
                  <button
                    type="button"
                    onClick={handleLoadOlderMessages}
                    disabled={isLoadingOlder}
                    className="px-3 py-1 rounded-full text-[11px] font-semibold bg-[var(--bg-elevated)] border border-[var(--border-color)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    {isLoadingOlder ? 'Loading...' : 'Load earlier messages'}
                  </button>
                </div>
              )}
              {isLoadingMessages ? (
                <div className="space-y-3 py-4 animate-pulse">
                  {[0, 1, 2, 3].map((idx) => (
                    <div key={idx} className={`flex ${idx % 2 === 0 ? 'justify-start' : 'justify-end'}`}>
                      <div className="h-11 w-48 sm:w-64 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-color)]/60" />
                    </div>
                  ))}
                </div>
              ) : filteredMessages.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center p-6 text-center max-w-sm mx-auto space-y-3">
                  <div className="w-14 h-14 rounded-full bg-[var(--bg-elevated)] border border-[var(--border-color)] flex items-center justify-center text-blue-400">
                    <Lock className="w-6 h-6" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-[var(--text-primary)]">
                      {selectedConversationType === 'channel'
                        ? `Welcome to #${activeChannelObj?.name || 'channel'}`
                        : `Direct conversation with ${activeContactObj?.name || 'teammate'}`}
                    </h4>
                    <p className="text-xs text-[var(--text-muted)] mt-1">
                      This is the beginning of your encrypted conversation. Send a message to start collaborating!
                    </p>
                  </div>
                </div>
              ) : (
                filteredMessages.filter(Boolean).map((msg, index) => {
                  const senderId = String(msg?.sender?.id ?? (msg as any)?.senderId ?? '');
                  const senderName = msg?.sender?.name || (msg as any)?.senderName || 'Deleted User';
                  const isMe = Boolean(
                    senderId && (
                      senderId === String(currentUid || '') ||
                      senderId === String(user?.id || '') ||
                      senderId === String(user?.uid || '') ||
                      senderId === String((user as any)?.firebaseUid || '')
                    )
                  );
                  const formattedTime = new Date(msg.createdAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit'
                  });

                  const isImage = msg.fileUrl && (
                    msg.type === 'image' ||
                    msg.fileType?.startsWith('image/') ||
                    msg.fileName?.match(/\.(png|jpe?g|webp|gif|svg|bmp)$/i) ||
                    msg.fileUrl.startsWith('data:image/') ||
                    msg.fileUrl.match(/\.(png|jpe?g|webp|gif|svg|bmp)($|\?)/i)
                  );

                  const isVoice = msg.fileUrl && (
                    msg.fileName?.match(/\.(webm|mp3|wav|ogg|m4a)$/i) ||
                    msg.fileName?.toLowerCase().includes('voice_note')
                  );

                  const isHighlighted = String(highlightedMsgId) === String(msg.id);
                  const prevMsg = index > 0 ? filteredMessages[index - 1] : null;
                  const curDateStr = new Date(msg.createdAt).toDateString();
                  const prevDateStr = prevMsg ? new Date(prevMsg.createdAt).toDateString() : '';
                  const showDateSep = !prevMsg || curDateStr !== prevDateStr;
                  const showUnreadSep = Boolean(firstUnreadMsgId && String(firstUnreadMsgId) === String(msg.id));

                  return (
                    <React.Fragment key={msg.id || index}>
                      {showDateSep && (
                        <div className="flex justify-center my-2">
                          <span className="px-3 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--bg-elevated)] border border-[var(--border-color)] text-[var(--text-muted)]">
                            {formatDateSeparatorLabel(msg.createdAt)}
                          </span>
                        </div>
                      )}
                      {showUnreadSep && (
                        <div className="flex items-center gap-3 my-2">
                          <div className="flex-1 h-px bg-[var(--accent-primary)]/40" />
                          <span className="px-3 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--nav-active-bg)] text-[var(--accent-primary)] border border-[var(--accent-primary)]/30">
                            Unread Messages
                          </span>
                          <div className="flex-1 h-px bg-[var(--accent-primary)]/40" />
                        </div>
                      )}
                      <div
                        id={`msg-${msg.id}`}
                        onContextMenu={(e) => {
                          if (msg.isDeleted) return;
                          e.preventDefault();
                          e.stopPropagation();
                          setActiveContextMenuMsgId(msg.id);
                          setActiveReactionTrayMsgId(null);
                        }}
                        onTouchStart={() => {
                          if (msg.isDeleted) return;
                          if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
                          longPressTimerRef.current = setTimeout(() => {
                            setActiveContextMenuMsgId(msg.id);
                            setActiveReactionTrayMsgId(null);
                          }, 500);
                        }}
                        onTouchEnd={() => {
                          if (longPressTimerRef.current) {
                            clearTimeout(longPressTimerRef.current);
                            longPressTimerRef.current = null;
                          }
                        }}
                        onTouchMove={() => {
                          if (longPressTimerRef.current) {
                            clearTimeout(longPressTimerRef.current);
                            longPressTimerRef.current = null;
                          }
                        }}
                        className={`flex items-start gap-2 group relative transition-colors duration-150 ${isMe ? 'flex-row-reverse' : 'flex-row'
                          } ${isHighlighted ? 'bg-blue-500/20 p-2 rounded-2xl ring-2 ring-blue-500' : ''}`}
                      >
                        {/* Message Bubble Container */}
                        <div className={`flex flex-col ${isMe ? 'items-end' : 'items-start'} max-w-[85%] sm:max-w-[70%]`}>
                          {/* Sender Name in Channels/Teams for other users */}
                          {!isMe && (selectedConversationType === 'channel' || selectedConversationType === 'team') && (
                            <span className="text-[11px] font-bold text-[var(--accent-primary)] mb-0.5 px-1">
                              {senderName}
                            </span>
                          )}

                          {/* Quoted Reply Banner */}
                          {msg.replyTo && (
                            <div
                              onClick={() => {
                                const targetElement = document.getElementById(`msg-${msg.replyTo?.id}`);
                                if (targetElement) {
                                  targetElement.scrollIntoView({ behavior: 'smooth' });
                                  setHighlightedMsgId(msg.replyTo?.id || null);
                                  setTimeout(() => setHighlightedMsgId(null), 1800);
                                }
                              }}
                              className="mb-1 px-3 py-1.5 bg-[var(--bg-card)] border-l-3 border-blue-500 rounded-r-lg text-[11px] text-[var(--text-muted)] max-w-full truncate cursor-pointer hover:bg-[var(--bg-card)] transition-colors"
                              title="Click to view quoted message"
                            >
                              <span className="font-bold text-blue-400 mr-1">↳ {msg.replyTo.senderName}:</span>
                              <span className="italic">"{msg.replyTo.content}"</span>
                            </div>
                          )}

                          {/* Message Bubble */}
                          <div
                            className={`pl-3.5 pr-6 py-2 rounded-xl text-[13.5px] leading-relaxed shadow-sm break-words relative group/bubble ${isMe
                              ? 'bg-[#3458CE] text-white dark:bg-[#252A38] dark:text-[#F5F5F5] border border-transparent dark:border-[#7895F5]/40 rounded-tr-xs shadow-xs'
                              : 'bg-[var(--bg-elevated)] text-[var(--text-primary)] rounded-tl-xs'
                              }`}
                          >
                            {/* WhatsApp Bubble Context Chevron (Appears on hover over message) */}
                            {!msg.isDeleted && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setActiveContextMenuMsgId(
                                    String(activeContextMenuMsgId) === String(msg.id) ? null : msg.id
                                  );
                                  setActiveReactionTrayMsgId(null);
                                }}
                                className={`absolute top-1 right-1 w-5 h-5 rounded-full bg-black/25 hover:bg-black/45 text-[var(--text-muted)] hover:text-white flex items-center justify-center transition-all cursor-pointer z-10 ${String(activeContextMenuMsgId) === String(msg.id)
                                  ? 'opacity-100'
                                  : 'opacity-0 group-hover:opacity-100'
                                  }`}
                                title="Message options"
                              >
                                <ChevronDown className="w-3.5 h-3.5" />
                              </button>
                            )}

                            {/* Dropdown Context Menu */}
                            {String(activeContextMenuMsgId) === String(msg.id) && !msg.isDeleted && (
                              <div
                                className={`absolute top-7 ${isMe ? 'right-0' : 'left-0'
                                  } z-50 w-44 py-1.5 rounded-xl bg-[var(--bg-hover)] border border-[var(--border-color)] shadow-[0_12px_28px_rgba(0,0,0,0.65)] text-[var(--text-secondary)] text-[13px] font-normal backdrop-blur-md animate-in fade-in zoom-in-95 duration-100`}
                                onClick={(e) => e.stopPropagation()}
                              >
                                <button
                                  onClick={() => {
                                    setReplyToMessage(msg);
                                    setActiveContextMenuMsgId(null);
                                  }}
                                  className="w-full px-3 py-2 text-left hover:bg-[var(--bg-secondary)] flex items-center gap-3 cursor-pointer transition-colors"
                                >
                                  <Reply className="w-4 h-4 text-[var(--text-muted)]" />
                                  <span>Reply</span>
                                </button>

                                <button
                                  onClick={() => {
                                    setActiveReactionTrayMsgId(msg.id);
                                    setActiveContextMenuMsgId(null);
                                  }}
                                  className="w-full px-3 py-2 text-left hover:bg-[var(--bg-secondary)] flex items-center gap-3 cursor-pointer transition-colors"
                                >
                                  <Smile className="w-4 h-4 text-[var(--text-muted)]" />
                                  <span>React</span>
                                </button>

                                <button
                                  onClick={() => {
                                    setForwardModalData({
                                      isOpen: true,
                                      messageText: msg.content || msg.fileName || '',
                                      sourceMessage: msg,
                                    });
                                    setActiveContextMenuMsgId(null);
                                  }}
                                  className="w-full px-3 py-2 text-left hover:bg-[var(--bg-secondary)] flex items-center gap-3 cursor-pointer transition-colors"
                                >
                                  <Share2 className="w-4 h-4 text-[var(--text-muted)]" />
                                  <span>Forward</span>
                                </button>

                                <button
                                  onClick={() => {
                                    handleCopyMessage(msg.content);
                                    setActiveContextMenuMsgId(null);
                                  }}
                                  className="w-full px-3 py-2 text-left hover:bg-[var(--bg-secondary)] flex items-center gap-3 cursor-pointer transition-colors"
                                >
                                  <Copy className="w-4 h-4 text-[var(--text-muted)]" />
                                  <span>Copy</span>
                                </button>

                                <button
                                  onClick={() => {
                                    handleToggleStarMessage(msg.id);
                                    setActiveContextMenuMsgId(null);
                                  }}
                                  className="w-full px-3 py-2 text-left hover:bg-[var(--bg-secondary)] flex items-center gap-3 cursor-pointer transition-colors"
                                >
                                  <Star className={`w-4 h-4 ${(msg as any).isStarred ? 'text-amber-400 fill-amber-400' : 'text-[var(--text-muted)]'}`} />
                                  <span>{(msg as any).isStarred ? 'Unstar' : 'Star'}</span>
                                </button>

                                <button
                                  onClick={() => {
                                    handleTogglePinMessage(msg);
                                    setActiveContextMenuMsgId(null);
                                  }}
                                  className="w-full px-3 py-2 text-left hover:bg-[var(--bg-secondary)] flex items-center gap-3 cursor-pointer transition-colors"
                                >
                                  <Pin className={`w-4 h-4 ${msg.isPinned ? 'text-blue-400' : 'text-[var(--text-muted)]'}`} />
                                  <span>{msg.isPinned ? 'Unpin' : 'Pin'}</span>
                                </button>

                                {isMe && (
                                  <button
                                    onClick={() => {
                                      setMessageInfoTarget(msg);
                                      setActiveContextMenuMsgId(null);
                                    }}
                                    className="w-full px-3 py-2 text-left hover:bg-[var(--bg-secondary)] flex items-center gap-3 cursor-pointer transition-colors"
                                  >
                                    <Info className="w-4 h-4 text-[var(--text-muted)]" />
                                    <span>Message Info</span>
                                  </button>
                                )}

                                {isMe && (
                                  <button
                                    onClick={() => {
                                      setEditingMessage(msg);
                                      setActiveContextMenuMsgId(null);
                                    }}
                                    className="w-full px-3 py-2 text-left hover:bg-[var(--bg-secondary)] flex items-center gap-3 cursor-pointer text-blue-400 hover:text-blue-300 transition-colors"
                                  >
                                    <Edit2 className="w-4 h-4" />
                                    <span>Edit</span>
                                  </button>
                                )}

                                <div className="h-px bg-[var(--bg-active-nav)] my-1" />

                                <button
                                  onClick={() => {
                                    setDeleteConfirmMsgId(msg.id);
                                    setDeleteConfirmIsMe(isMe);
                                    setActiveContextMenuMsgId(null);
                                  }}
                                  className="w-full px-3 py-2 text-left hover:bg-rose-500/10 flex items-center gap-3 cursor-pointer text-rose-400 hover:text-rose-300 transition-colors"
                                >
                                  <Trash2 className="w-4 h-4" />
                                  <span>Delete</span>
                                </button>
                              </div>
                            )}

                            {/* Deleted message state (Requirement 12) */}
                            {msg.isDeleted ? (
                              <div className="italic text-[var(--text-muted)] flex items-center gap-1.5 text-xs py-0.5">
                                <Trash2 className="w-3.5 h-3.5 opacity-60" />
                                <span>This message was deleted</span>
                              </div>
                            ) : (
                              <>
                                {/* Message Text Content */}
                                {msg.content && <div className="leading-relaxed">{renderMessageBody(msg.content)}</div>}

                                {/* Image Preview (Requirement 17) */}
                                {isImage && msg.fileUrl && (
                                  <div className="mt-2 rounded-lg overflow-hidden border border-[var(--border-color)] max-w-xs">
                                    <img
                                      src={resolveMediaUrl(msg.fileUrl)}
                                      alt={msg.fileName || 'Attachment'}
                                      onClick={() => setActiveImageLightbox({ isOpen: true, url: resolveMediaUrl(msg.fileUrl), title: msg.fileName || 'Image Attachment' })}
                                      className="w-full max-h-60 object-cover cursor-pointer hover:scale-102 transition-transform"
                                    />
                                  </div>
                                )}

                                {/* Voice Message Player (Requirement 22) */}
                                {isVoice && msg.fileUrl && (
                                  <div className="mt-2 p-2 bg-[var(--bg-card)] rounded-xl flex items-center gap-2.5 border border-[var(--border-color)] min-w-[235px]">
                                    <audio
                                      ref={(el) => {
                                        if (el) audioElementsRef.current[String(msg.id)] = el;
                                      }}
                                      src={resolveMediaUrl(msg.fileUrl)}
                                      onEnded={() => setPlayingAudioId(null)}
                                      className="hidden"
                                    />
                                    <button
                                      onClick={() => {
                                        const audioEl = audioElementsRef.current[String(msg.id)];
                                        if (!audioEl) return;
                                        if (playingAudioId === msg.id) {
                                          audioEl.pause();
                                          setPlayingAudioId(null);
                                        } else {
                                          Object.values(audioElementsRef.current).forEach(a => a.pause());
                                          window.dispatchEvent(new CustomEvent('pms:audio-play', { detail: { id: String(msg.id) } }));
                                          audioEl.playbackRate = audioSpeedMap[String(msg.id)] || 1;
                                          audioEl.play().catch(() => {
                                            setPlayingAudioId(null);
                                          });
                                          setPlayingAudioId(msg.id);
                                        }
                                      }}
                                      className="w-8 h-8 rounded-full bg-[var(--accent-primary)] text-white flex items-center justify-center shrink-0 cursor-pointer shadow-sm hover:opacity-90 transition-all"
                                      aria-label={playingAudioId === msg.id ? 'Pause voice note' : 'Play voice note'}
                                    >
                                      {playingAudioId === msg.id ? (
                                        <Pause className="w-4 h-4 fill-current" />
                                      ) : (
                                        <Play className="w-4 h-4 fill-current ml-0.5" />
                                      )}
                                    </button>
                                    <div className="flex-1">
                                      <div className="h-1.5 bg-[var(--bg-elevated)] rounded-full overflow-hidden">
                                        <div className={`h-full bg-blue-500 ${playingAudioId === msg.id ? 'w-full animate-pulse' : 'w-1/3'}`} />
                                      </div>
                                      <span className="text-[10px] text-[var(--text-muted)] font-mono mt-1 block">Voice Note</span>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const cur = audioSpeedMap[String(msg.id)] || 1;
                                        const next: 1 | 1.5 | 2 = cur === 1 ? 1.5 : cur === 1.5 ? 2 : 1;
                                        setAudioSpeedMap((prev) => ({ ...prev, [String(msg.id)]: next }));
                                        const audioEl = audioElementsRef.current[String(msg.id)];
                                        if (audioEl) audioEl.playbackRate = next;
                                      }}
                                      className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] border border-[var(--border-color)] cursor-pointer shrink-0"
                                      title="Playback speed"
                                    >
                                      {audioSpeedMap[String(msg.id)] || 1}x
                                    </button>
                                  </div>
                                )}

                                {/* Inline Video Player */}
                                {!isImage && !isVoice && msg.fileUrl && msg.fileName?.match(/\.(mp4|mov|webm|mkv)$/i) && (
                                  <div className="mt-2 rounded-lg overflow-hidden border border-[var(--border-color)] max-w-xs bg-black">
                                    <video
                                      controls
                                      preload="metadata"
                                      src={resolveMediaUrl(msg.fileUrl)}
                                      className="w-full max-h-60 object-contain"
                                    />
                                  </div>
                                )}

                                {/* File Attachment Card with Enterprise PDF Viewer (Requirements 16, 18, 19) */}
                                {!isImage && !isVoice && !msg.fileName?.match(/\.(mp4|mov|webm|mkv)$/i) && msg.fileName && (
                                  <div className="mt-2.5 p-2.5 bg-[var(--bg-card)] rounded-xl flex items-center justify-between gap-3 border border-[var(--border-color)] shadow-inner">
                                    <div className="flex items-center gap-2.5 truncate">
                                      <div className="w-8 h-8 rounded-lg bg-red-500/20 text-red-400 flex items-center justify-center shrink-0 border border-red-500/30">
                                        <FileText className="w-4 h-4" />
                                      </div>
                                      <div className="truncate">
                                        <span className="text-xs font-bold text-[var(--text-primary)] truncate block">{msg.fileName}</span>
                                        <span className="text-[10px] text-[var(--text-muted)] block">
                                          {msg.fileSize
                                            ? typeof msg.fileSize === 'number'
                                              ? `${(msg.fileSize / (1024 * 1024)).toFixed(1)} MB`
                                              : msg.fileSize
                                            : 'Workspace Document'}
                                        </span>
                                      </div>
                                    </div>
                                    <div className="flex items-center gap-1.5 shrink-0">
                                      <button
                                        onClick={() => {
                                          setSelectedPdfToView({
                                            isOpen: true,
                                            url: resolveMediaUrl(msg.fileUrl) || '#',
                                            fileName: msg.fileName || 'Document.pdf',
                                            fileSize: typeof msg.fileSize === 'number' ? `${(msg.fileSize / (1024 * 1024)).toFixed(1)} MB` : (msg.fileSize || '1.8 MB'),
                                            uploadedBy: senderName || 'Workspace Member',
                                            uploadedAt: msg.createdAt,
                                            project: activeChannelObj?.name || activeTeamObj?.name || 'Workspace Project',
                                            organization: activeOrganization?.organizationName || 'TaskFlow Organization',
                                            accessLevel: 'Restricted Workspace Access'
                                          });
                                        }}
                                        className="px-2.5 py-1.5 rounded-lg bg-[var(--accent-primary)] hover:opacity-90 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer shadow-sm transition-all"
                                        title="Open Document in PDF Viewer"
                                      >
                                        <Eye className="w-3.5 h-3.5" />
                                        <span>Open PDF</span>
                                      </button>
                                      {msg.fileUrl && msg.fileUrl !== '#' && (
                                        <a
                                          href={resolveMediaUrl(msg.fileUrl)}
                                          download={msg.fileName}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="p-1.5 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-active-nav)] text-[var(--text-secondary)] text-xs font-bold flex items-center justify-center transition-colors"
                                          title="Download Document"
                                        >
                                          <Download className="w-3.5 h-3.5" />
                                        </a>
                                      )}
                                    </div>
                                  </div>
                                )}
                              </>
                            )}

                            {/* Message Footer: Timestamp, Edited Badge & Read Checkmarks (Requirements 5, 8, 11) */}
                            <div className="flex items-center justify-end gap-1.5 mt-1 text-[10px] text-[var(--text-muted)]">
                              {msg.isEdited && <span className="italic text-[9px] text-[var(--text-muted)]">(edited)</span>}
                              <span>{formattedTime}</span>
                              {isMe && (
                                <MessageStatus
                                  status={msg.status}
                                  isRead={msg.isRead}
                                  isMe={true}
                                  onRetry={() => handleRetryMessage(msg)}
                                />
                              )}
                            </div>
                          </div>

                          {/* Emoji Reactions List (Requirement 10) */}
                          {msg.reactions && Object.keys(msg.reactions).length > 0 && (
                            <div className="flex flex-wrap gap-1 mt-1 px-1">
                              {Object.entries(msg.reactions).map(([emoji, userIds]) => (
                                <button
                                  key={emoji}
                                  onClick={() => handleToggleReaction(msg.id, emoji)}
                                  className="px-2 py-0.5 rounded-full bg-[var(--bg-elevated)] border border-[var(--border-color)] text-[11px] font-bold flex items-center gap-1 hover:scale-105 transition-all cursor-pointer"
                                >
                                  <span>{emoji}</span>
                                  <span className="text-[9px] text-[var(--text-muted)]">{userIds.length}</span>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* WhatsApp Hover Quick Action Triggers (Image 2) */}
                        {!msg.isDeleted && (
                          <div className="relative shrink-0 self-center">
                            {/* When hovered over the message, show the single round emoji smile button and quick reply button */}
                            <div
                              className={`items-center gap-1.5 transition-all duration-150 ${String(activeReactionTrayMsgId) === String(msg.id)
                                ? 'flex opacity-100 scale-100'
                                : 'hidden group-hover:flex group-hover:opacity-100 group-hover:scale-100'
                                }`}
                            >
                              {/* Single Emoji Smile Button (WhatsApp Image 2) */}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setActiveReactionTrayMsgId(
                                    String(activeReactionTrayMsgId) === String(msg.id) ? null : msg.id
                                  );
                                  setActiveContextMenuMsgId(null);
                                }}
                                className={`w-7 h-7 rounded-full bg-[var(--bg-secondary)] hover:bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text-secondary)] flex items-center justify-center cursor-pointer shadow-sm transition-all active:scale-95 ${String(activeReactionTrayMsgId) === String(msg.id)
                                  ? 'bg-[var(--bg-elevated)] text-[var(--accent-primary)] ring-1 ring-[var(--accent-primary)]'
                                  : ''
                                  }`}
                                title="Add reaction"
                              >
                                <Smile className="w-4 h-4" />
                              </button>

                              {/* Quick Reply / Forward Button (WhatsApp Image 2) */}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setReplyToMessage(msg);
                                }}
                                className="w-7 h-7 rounded-full bg-[var(--bg-secondary)] hover:bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text-secondary)] flex items-center justify-center cursor-pointer shadow-sm transition-all active:scale-95"
                                title="Reply"
                              >
                                <Reply className="w-3.5 h-3.5" />
                              </button>
                            </div>

                            {/* Floating Emoji Reactions Bar (Appears when single Smile button is clicked!) */}
                            <AnimatePresence>
                              {String(activeReactionTrayMsgId) === String(msg.id) && (
                                <motion.div
                                  initial={{ opacity: 0, scale: 0.85, y: 6 }}
                                  animate={{ opacity: 1, scale: 1, y: 0 }}
                                  exit={{ opacity: 0, scale: 0.85, y: 6 }}
                                  transition={{ duration: 0.15 }}
                                  className={`absolute z-30 bottom-full mb-2 ${isMe ? 'left-0' : 'right-0'
                                    } flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-[var(--bg-elevated)] border border-[var(--border-color)] shadow-[0_8px_24px_rgba(0,0,0,0.55)] backdrop-blur-md`}
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  {(['👍', '❤️', '😂', '😮', '😢', '🙏'] as const).map((emoji) => (
                                    <button
                                      key={emoji}
                                      type="button"
                                      onClick={() => {
                                        handleToggleReaction(msg.id, emoji);
                                        setActiveReactionTrayMsgId(null);
                                      }}
                                      className="w-7 h-7 rounded-full hover:bg-[var(--bg-active-nav)] flex items-center justify-center text-sm transition-transform hover:scale-125 cursor-pointer active:scale-90"
                                      title={`React ${emoji}`}
                                    >
                                      {emoji}
                                    </button>
                                  ))}
                                </motion.div>
                              )}
                            </AnimatePresence>
                          </div>
                        )}
                      </div>
                    </React.Fragment>
                  );
                })
              )}

              <AnimatePresence>
                {(typingUserInActiveConv || (selectedConversationId && storeTypingUsers[selectedConversationId])) && (() => {
                  const act = selectedConversationId ? storeTypingUsers[selectedConversationId] : null;
                  const actName = act?.userName || typingUserInActiveConv || 'Member';
                  const actText =
                    act?.activity === 'recording'
                      ? 'is recording audio'
                      : act?.activity === 'uploading'
                        ? 'is sending attachment'
                        : 'is typing';
                  return (
                    <motion.div
                      initial={{ opacity: 0, y: 6, scale: 0.95 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 6, scale: 0.95 }}
                      transition={{ duration: 0.15 }}
                      className="flex items-center gap-2 px-3 py-1.5 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border-color)] text-[var(--text-muted)] text-xs max-w-xs shadow-sm self-start my-1 shrink-0"
                    >
                      {act?.activity === 'recording' && <Mic className="w-3.5 h-3.5 text-rose-400 animate-pulse" />}
                      <span className="font-semibold text-blue-400">{actName}</span>
                      <span>{actText}</span>
                      <span className="flex items-center gap-0.5 ml-0.5">
                        <span className="w-1.5 h-1.5 bg-blue-400 rounded-full animate-bounce [animation-delay:-0.3s]" />
                        <span className="w-1.5 h-1.5 bg-blue-400 rounded-full animate-bounce [animation-delay:-0.15s]" />
                        <span className="w-1.5 h-1.5 bg-blue-400 rounded-full animate-bounce" />
                      </span>
                    </motion.div>
                  );
                })()}
              </AnimatePresence>

              <div ref={messagesEndRef} />

              {showScrollToBottom && (
                <button
                  type="button"
                  onClick={() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })}
                  aria-label="Scroll to latest messages"
                  className="sticky bottom-3 left-full ml-auto w-9 h-9 rounded-full bg-[var(--bg-elevated)] border border-[var(--border-color)] shadow-lg flex items-center justify-center text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer transition-transform hover:scale-105 z-20"
                >
                  <ArrowDown className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Message Composer (Requirements 4, 16, 22, 38) */}
            <MessageComposer
              onSendMessage={handleSendMessage}
              onTyping={handleUserTyping}
              onActivityChange={handleActivityChange}
              replyToMessage={replyToMessage}
              onClearReply={() => setReplyToMessage(null)}
              editingMessage={editingMessage}
              onClearEdit={() => setEditingMessage(null)}
              contacts={contacts}
              placeholder={
                selectedConversationType === 'channel'
                  ? `Message #${activeChannelObj?.name || 'channel'}...`
                  : `Message ${activeContactObj?.name || 'teammate'}...`
              }
              orgId={orgId}
              convId={selectedConversationId || undefined}
              enterToSend={settings.enterToSend}
            />
          </>
        )}
      </div>

      {/* ========================================================================= */}
      {/* MODAL 1: SEND DOCUMENT PICKER MODAL                                       */}
      {/* ========================================================================= */}
      <AnimatePresence>
        {isDocumentPickerOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="w-full max-w-lg bg-[var(--bg-elevated)] border border-[var(--border-color)] rounded-2xl shadow-2xl overflow-hidden text-[var(--text-primary)]"
            >
              <div className="p-4 border-b border-[var(--border-color)] flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-full bg-blue-500/20 text-blue-400 flex items-center justify-center">
                    <FileText className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="font-bold text-sm text-[var(--text-primary)]">Send Workspace Document</h3>
                    <p className="text-[11px] text-[var(--text-muted)]">Select a document to share directly in chat</p>
                  </div>
                </div>
                <button
                  onClick={() => setIsDocumentPickerOpen(false)}
                  className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-4 space-y-4 max-h-[60vh] overflow-y-auto">
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-muted)] uppercase mb-2 tracking-wider">
                    Available Workspace Documents
                  </label>
                  <div className="space-y-1.5">
                    {getAvailableDocuments().map((docItem: any) => {
                      const isSelected = selectedDocToSend?.id === docItem.id;
                      return (
                        <button
                          key={docItem.id}
                          onClick={() => setSelectedDocToSend(docItem)}
                          className={`w-full p-2.5 rounded-xl border flex items-center justify-between text-left transition-all cursor-pointer ${isSelected
                            ? 'border-blue-500 bg-blue-500/15 text-[var(--text-primary)]'
                            : 'border-[var(--border-color)] hover:bg-[var(--bg-active-nav)] text-[var(--text-secondary)]'
                            }`}
                        >
                          <div className="flex items-center gap-3 truncate">
                            <FileText className={`w-5 h-5 ${isSelected ? 'text-blue-400' : 'text-[var(--text-muted)]'}`} />
                            <div className="truncate">
                              <p className="text-xs font-bold truncate">{docItem.title}</p>
                              <p className="text-[10px] text-[var(--text-muted)]">{docItem.size || '1.4 MB'}</p>
                            </div>
                          </div>
                          {isSelected && <CheckCheck className="w-4 h-4 text-blue-400" />}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[var(--text-muted)] uppercase mb-2 tracking-wider">
                    Recipient Target
                  </label>
                  <div className="grid grid-cols-2 gap-2 mb-2">
                    <button
                      onClick={() => {
                        setDocRecipientType('channel');
                        setDocRecipientId(channels[0]?.id || 'general-workspace');
                      }}
                      className={`py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${docRecipientType === 'channel'
                        ? 'bg-blue-600 text-white font-bold shadow-md shadow-blue-500/25'
                        : 'bg-[var(--bg-card)] text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                        }`}
                    >
                      Project Channel
                    </button>
                    <button
                      onClick={() => {
                        setDocRecipientType('dm');
                        setDocRecipientId(contacts[1]?.id || 'emp-101');
                      }}
                      className={`py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${docRecipientType === 'dm'
                        ? 'bg-blue-600 text-white font-bold shadow-md shadow-blue-500/25'
                        : 'bg-[var(--bg-card)] text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                        }`}
                    >
                      Teammate DM
                    </button>
                  </div>

                  <LuxurySelect
                    value={docRecipientId}
                    onChange={(val) => setDocRecipientId(val)}
                    options={
                      docRecipientType === 'channel'
                        ? channels.map((c) => ({
                          value: c.id,
                          label: `#${c.name}`,
                          subLabel: c.description || 'Channel',
                          icon: <Hash className="w-3.5 h-3.5 text-blue-400" />
                        }))
                        : contacts.filter(c => c.id !== AI_ASSISTANT_ID).map((u) => ({
                          value: u.id,
                          label: u.name,
                          subLabel: formatRoleName(u.role, 'title'),
                          badge: u.isOnline ? 'Online' : undefined,
                          badgeColor: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30'
                        }))
                    }
                    buttonClassName="w-full px-3 py-2 bg-[var(--bg-card)] border-[var(--border-color)] rounded-xl text-xs font-medium text-[var(--text-secondary)]"
                  />
                </div>
              </div>

              <div className="p-4 border-t border-[var(--border-color)] flex items-center justify-end gap-2 bg-[var(--bg-card)]">
                <button
                  onClick={() => setIsDocumentPickerOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                >
                  Cancel
                </button>
                <button
                  onClick={handleConfirmSendDoc}
                  disabled={!selectedDocToSend}
                  className={`px-5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all ${selectedDocToSend
                    ? 'bg-[var(--accent-primary)] hover:opacity-90 text-white shadow-sm cursor-pointer'
                    : 'bg-[var(--bg-active-nav)] text-[var(--text-muted)] cursor-not-allowed'
                    }`}
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Send Document</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ========================================================================= */}
      {/* MODAL 2: ADD CONTACT / START DIRECT MESSAGE MODAL (Requirement 2)         */}
      {/* ========================================================================= */}
      <AnimatePresence>
        {isAddContactModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="w-full max-w-md bg-[var(--bg-elevated)] border border-[var(--border-color)] rounded-2xl shadow-2xl overflow-hidden text-[var(--text-primary)]"
            >
              <div className="p-4 border-b border-[var(--border-color)] flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-full bg-blue-500/20 text-blue-400 flex items-center justify-center">
                    <UserPlus className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="font-bold text-sm text-[var(--text-primary)]">New Direct Message</h3>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      Eligible members in {activeOrganization?.organizationName || 'organization'}
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => setIsAddContactModalOpen(false)}
                  className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-3 max-h-[60vh] overflow-y-auto space-y-1 divide-y divide-[var(--border-color)]">
                {contacts.map((contact) => (
                  <button
                    key={`modal_c_${contact.id}`}
                    onClick={() => {
                      if (contact.id === AI_ASSISTANT_ID) {
                        handleSelectConversation('ai', AI_ASSISTANT_ID);
                      } else {
                        const contactUid = String(contact.uid || contact.id);
                        handleSelectConversation('dm', contactUid);
                      }
                      setIsAddContactModalOpen(false);
                      showToast(`Chat with ${contact.name} opened`);
                    }}
                    className="w-full flex items-center justify-between p-3 hover:bg-[var(--bg-active-nav)] rounded-xl transition-all text-left cursor-pointer group"
                  >
                    <div className="flex items-center gap-3 truncate">
                      <div className="relative shrink-0">
                        <img
                          src={resolveAvatar(contact.profilePhoto, contact.name, (contact as any).gender)}
                          alt={contact.name}
                          className="w-10 h-10 rounded-full object-cover ring-1 ring-[var(--border-color)]"
                        />
                        <span
                          className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full border-2 border-[var(--border-color)] ${contact.status === 'busy'
                            ? 'bg-rose-500'
                            : contact.status === 'away'
                              ? 'bg-amber-400'
                              : contact.isOnline
                                ? 'bg-emerald-500'
                                : 'bg-[var(--text-muted)]'
                            }`}
                        />
                      </div>
                      <div className="truncate">
                        <p className="text-xs font-bold text-[var(--text-primary)] group-hover:text-blue-400 transition-colors truncate">
                          {contact.name}
                        </p>
                        <p className="text-[10px] text-[var(--text-muted)] truncate">
                          {contact.id === AI_ASSISTANT_ID
                            ? 'AI Copilot'
                            : `${formatRoleName(contact.role, 'title')} • ${contact.status === 'busy'
                              ? 'Busy'
                              : contact.status === 'away'
                                ? 'Away'
                                : contact.isOnline
                                  ? 'Online'
                                  : 'Offline'
                            }`}
                        </p>
                      </div>
                    </div>
                    <ArrowRight className="w-4 h-4 text-[var(--text-muted)] group-hover:text-blue-400 group-hover:translate-x-1 transition-all" />
                  </button>
                ))}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ========================================================================= */}
      {/* MODAL 3: COMMUNICATION SETTINGS MODAL (Requirement 26)                     */}
      {/* ========================================================================= */}
      <AnimatePresence>
        {isSettingsModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="w-full max-w-md bg-[var(--bg-elevated)] border border-[var(--border-color)] rounded-2xl shadow-2xl overflow-hidden text-[var(--text-primary)]"
            >
              <div className="p-4 border-b border-[var(--border-color)] flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-full bg-blue-500/20 text-blue-400 flex items-center justify-center">
                    <Settings className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="font-bold text-sm text-[var(--text-primary)]">Communication Settings</h3>
                    <p className="text-[11px] text-[var(--text-muted)]">Preferences are stored and persisted across sessions</p>
                  </div>
                </div>
                <button
                  onClick={() => setIsSettingsModalOpen(false)}
                  className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-4 space-y-4 max-h-[60vh] overflow-y-auto">
                <div>
                  <h4 className="text-xs font-bold text-[var(--text-muted)] uppercase tracking-wider mb-2">General & Chat</h4>
                  <div className="space-y-3">
                    <label className="flex items-center justify-between text-xs text-[var(--text-secondary)] cursor-pointer">
                      <span>Sound effects on new messages</span>
                      <input
                        type="checkbox"
                        checked={settings.soundEnabled}
                        onChange={(e) => setSettings({ ...settings, soundEnabled: e.target.checked })}
                        className="w-4 h-4 accent-blue-500"
                      />
                    </label>
                    <label className="flex items-center justify-between text-xs text-[var(--text-secondary)] cursor-pointer">
                      <span>Press Enter to send (Shift+Enter for newline)</span>
                      <input
                        type="checkbox"
                        checked={settings.enterToSend}
                        onChange={(e) => setSettings({ ...settings, enterToSend: e.target.checked })}
                        className="w-4 h-4 accent-blue-500"
                      />
                    </label>
                    <label className="flex items-center justify-between text-xs text-[var(--text-secondary)] cursor-pointer">
                      <span>Desktop notifications for mentions</span>
                      <input
                        type="checkbox"
                        checked={settings.desktopNotifications}
                        onChange={(e) => setSettings({ ...settings, desktopNotifications: e.target.checked })}
                        className="w-4 h-4 accent-blue-500"
                      />
                    </label>
                  </div>
                </div>

                <div className="pt-2 border-t border-[var(--border-color)]">
                  <h4 className="text-xs font-bold text-[var(--text-muted)] uppercase tracking-wider mb-2">Privacy & Visibility</h4>
                  <div className="space-y-3">
                    <label className="flex items-center justify-between text-xs text-[var(--text-secondary)] cursor-pointer">
                      <span>Send read receipts (Double Blue Checkmarks)</span>
                      <input
                        type="checkbox"
                        checked={settings.readReceipts}
                        onChange={(e) => setSettings({ ...settings, readReceipts: e.target.checked })}
                        className="w-4 h-4 accent-blue-500"
                      />
                    </label>
                    <label className="flex items-center justify-between text-xs text-[var(--text-secondary)] cursor-pointer">
                      <span>Show online availability status to teammates</span>
                      <input
                        type="checkbox"
                        checked={settings.onlineStatusVisible}
                        onChange={(e) => setSettings({ ...settings, onlineStatusVisible: e.target.checked })}
                        className="w-4 h-4 accent-blue-500"
                      />
                    </label>
                  </div>
                </div>
              </div>

              <div className="p-4 border-t border-[var(--border-color)] flex items-center justify-end gap-2 bg-[var(--bg-card)]">
                <button
                  onClick={() => setIsSettingsModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                >
                  Cancel
                </button>
                <button
                  onClick={() => handleSaveSettings(settings)}
                  className="px-5 py-2 rounded-lg text-xs font-semibold bg-[var(--accent-primary)] hover:opacity-90 text-white shadow-sm cursor-pointer"
                >
                  Save Settings
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ========================================================================= */}
      {/* MODAL 4: VIEW PROFILE MODAL (Requirement 24)                              */}
      {/* ========================================================================= */}
      <AnimatePresence>
        {isViewProfileModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="w-full max-w-sm bg-[var(--bg-elevated)] border border-[var(--border-color)] rounded-2xl shadow-2xl p-6 text-center text-[var(--text-primary)] relative"
            >
              <button
                onClick={() => setIsViewProfileModalOpen(false)}
                className="absolute top-4 right-4 p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="w-5 h-5" />
              </button>

              <div className="w-20 h-20 mx-auto rounded-full overflow-hidden ring-4 ring-blue-500/40 shadow-xl mb-3">
                <img
                  src={resolveAvatar(user?.profilePhoto, user?.name, user?.gender)}
                  alt={user?.name}
                  className="w-full h-full object-cover"
                />
              </div>

              <h3 className="text-lg font-bold text-[var(--text-primary)]">{user?.name}</h3>
              <p className="text-xs text-blue-400 font-semibold">{formatRoleName(user?.role)}</p>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">{user?.email}</p>

              <div className="mt-5 p-3 bg-[var(--bg-card)] rounded-xl text-left text-xs space-y-2 border border-[var(--border-color)]">
                <div className="flex justify-between">
                  <span className="text-[var(--text-muted)]">Organization:</span>
                  <span className="font-bold text-[var(--text-secondary)]">{activeOrganization?.organizationName || 'Default Org'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--text-muted)]">Department:</span>
                  <span className="font-bold text-[var(--text-secondary)]">{user?.department || 'Engineering'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--text-muted)]">Designation:</span>
                  <span className="font-bold text-[var(--text-secondary)]">{user?.designation || 'Specialist'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--text-muted)]">Status:</span>
                  <span className={`font-bold capitalize ${userStatus === 'busy'
                    ? 'text-rose-400'
                    : userStatus === 'away'
                      ? 'text-amber-400'
                      : userStatus === 'online'
                        ? 'text-emerald-400'
                        : 'text-[var(--text-muted)]'
                    }`}>{userStatus}</span>
                </div>
              </div>

              <button
                onClick={() => setIsViewProfileModalOpen(false)}
                className="mt-5 w-full py-2 bg-[var(--accent-primary)] hover:opacity-90 text-white text-xs font-semibold rounded-lg shadow-sm cursor-pointer"
              >
                Close
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ========================================================================= */}
      {/* MODAL 5: EDIT PROFILE MODAL                                               */}
      {/* ========================================================================= */}
      <AnimatePresence>
        {isEditProfileModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="w-full max-w-sm bg-[var(--bg-elevated)] border border-[var(--border-color)] rounded-2xl shadow-2xl p-5 text-[var(--text-primary)] relative"
            >
              <div className="flex items-center justify-between border-b border-[var(--border-color)] pb-3 mb-4">
                <h3 className="font-bold text-sm text-[var(--text-primary)]">Edit Profile Details</h3>
                <button
                  onClick={() => setIsEditProfileModalOpen(false)}
                  className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block text-[11px] font-bold text-[var(--text-muted)] uppercase mb-1">Full Name</label>
                  <input
                    type="text"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="w-full px-3 py-2 bg-[var(--bg-card)] border border-[var(--border-color)] rounded-xl text-xs text-[var(--text-secondary)] outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[var(--text-muted)] uppercase mb-1">Designation</label>
                  <input
                    type="text"
                    value={editDesignation}
                    onChange={(e) => setEditDesignation(e.target.value)}
                    className="w-full px-3 py-2 bg-[var(--bg-card)] border border-[var(--border-color)] rounded-xl text-xs text-[var(--text-secondary)] outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[var(--text-muted)] uppercase mb-1">Department</label>
                  <input
                    type="text"
                    value={editDepartment}
                    onChange={(e) => setEditDepartment(e.target.value)}
                    className="w-full px-3 py-2 bg-[var(--bg-card)] border border-[var(--border-color)] rounded-xl text-xs text-[var(--text-secondary)] outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 mt-5">
                <button
                  onClick={() => setIsEditProfileModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                >
                  Cancel
                </button>
                <button
                  onClick={handleSaveProfile}
                  className="px-5 py-2 bg-[var(--accent-primary)] hover:opacity-90 text-white text-xs font-semibold rounded-lg shadow-sm cursor-pointer"
                >
                  Save Changes
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ========================================================================= */}
      {/* MODAL 6: DELETE MESSAGE CONFIRMATION MODAL (Requirement 12)               */}
      {/* ========================================================================= */}
      <AnimatePresence>
        {deleteConfirmMsgId && (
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
              <h3 className="text-base font-bold text-[var(--text-primary)]">Delete this message?</h3>
              <p className="text-xs text-[var(--text-muted)] mt-1.5 leading-relaxed">
                Choose whether to remove this message just for you or for everyone in this conversation.
              </p>
              <div className="flex flex-col sm:flex-row gap-2 justify-center mt-5">
                <button
                  onClick={() => setDeleteConfirmMsgId(null)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  onClick={() => handleConfirmDeleteMessage('me')}
                  className="px-4 py-2 rounded-xl bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] border border-[var(--border-color)] text-[var(--text-primary)] text-xs font-semibold cursor-pointer"
                >
                  Delete for me
                </button>
                {deleteConfirmIsMe && (
                  <button
                    onClick={() => handleConfirmDeleteMessage('everyone')}
                    className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-md cursor-pointer"
                  >
                    Delete for everyone
                  </button>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ========================================================================= */}
      {/* MODAL 7: FORWARD MESSAGE MODAL (Requirement 14)                            */}
      {/* ========================================================================= */}
      <AnimatePresence>
        {forwardModalData.isOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-xs">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="w-full max-w-md bg-[var(--bg-elevated)] border border-[var(--border-color)] rounded-2xl shadow-2xl overflow-hidden text-[var(--text-primary)]"
            >
              <div className="p-4 border-b border-[var(--border-color)] flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Share2 className="w-4 h-4 text-blue-400" />
                  <h3 className="font-bold text-sm">Forward Message</h3>
                </div>
                <button
                  onClick={() => setForwardModalData({ isOpen: false, messageText: '' })}
                  className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-3 bg-[var(--bg-card)] border-b border-[var(--border-color)] text-xs text-[var(--text-muted)] italic truncate">
                "{forwardModalData.messageText}"
              </div>

              <div className="p-3 max-h-60 overflow-y-auto space-y-1">
                <p className="text-[10px] font-bold text-[var(--text-muted)] uppercase px-2 mb-1">Select recipient:</p>
                {contacts.filter(c => c.id !== AI_ASSISTANT_ID).map((c) => (
                  <button
                    key={`fwd_c_${c.id}`}
                    onClick={() => handleForwardMessage('dm', c.id)}
                    className="w-full p-2 rounded-xl hover:bg-[var(--bg-active-nav)] flex items-center gap-2.5 text-left cursor-pointer transition-colors"
                  >
                    <img
                      src={resolveAvatar(c.profilePhoto, c.name, (c as any).gender)}
                      alt={c.name}
                      className="w-8 h-8 rounded-full object-cover"
                    />
                    <div className="truncate">
                      <p className="text-xs font-bold text-[var(--text-primary)]">{c.name}</p>
                      <p className="text-[10px] text-[var(--text-muted)]">{formatRoleName(c.role, 'title')}</p>
                    </div>
                  </button>
                ))}
                {channels.map((ch) => (
                  <button
                    key={`fwd_ch_${ch.id}`}
                    onClick={() => handleForwardMessage('channel', ch.id)}
                    className="w-full p-2 rounded-xl hover:bg-[var(--bg-active-nav)] flex items-center gap-2.5 text-left cursor-pointer transition-colors"
                  >
                    <div className="w-8 h-8 rounded-full bg-[var(--bg-secondary)] border border-blue-500/30 flex items-center justify-center text-blue-400 font-bold text-xs">#</div>
                    <div className="truncate">
                      <p className="text-xs font-bold text-[var(--text-primary)]">#{ch.name}</p>
                      <p className="text-[10px] text-[var(--text-muted)]">{ch.description || 'Channel'}</p>
                    </div>
                  </button>
                ))}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ========================================================================= */}
      {/* MODAL 8: IMAGE LIGHTBOX MODAL (Requirement 17)                            */}
      {/* ========================================================================= */}
      <AnimatePresence>
        {activeImageLightbox.isOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/90 backdrop-blur-md">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="relative max-w-4xl max-h-[90vh] flex flex-col items-center"
            >
              <div className="w-full flex items-center justify-between pb-3 text-white">
                <span className="text-xs font-bold truncate max-w-md">{activeImageLightbox.title}</span>
                <div className="flex items-center gap-2">
                  <a
                    href={activeImageLightbox.url}
                    download={activeImageLightbox.title || 'image.png'}
                    className="p-1.5 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] transition-colors"
                    title="Download Image"
                  >
                    <Download className="w-4 h-4" />
                  </a>
                  <button
                    onClick={() => setActiveImageLightbox({ isOpen: false, url: '', title: '' })}
                    className="p-1.5 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <img
                src={activeImageLightbox.url}
                alt={activeImageLightbox.title}
                className="max-h-[80vh] max-w-full rounded-xl object-contain shadow-2xl"
              />
            </motion.div>
          </div>
        )}
      </AnimatePresence>


      {/* Right Details Panel (Requirements 24 & 25) */}
      <ConversationDetailsPanel
        isOpen={detailsPanelOpen}
        onClose={toggleDetailsPanel}
        activeTab={selectedConversationType === 'channel' ? 'channels' : 'dms'}
        channel={activeChannelObj}
        contact={activeContactObj}
        members={contacts}
        messages={messages}
        convKey={selectedConversationId || ''}
        initialSection={detailsInitialSection}
        onJumpToMessage={(msgId) => {
          const el = document.getElementById(`msg-${msgId}`);
          if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            setHighlightedMsgId(msgId);
            setTimeout(() => setHighlightedMsgId(null), 1800);
          }
        }}
        onToggleStarMessage={(m) => handleToggleStarMessage(m.id)}
        onOpenPdf={(doc) => {
          setSelectedPdfToView({
            isOpen: true,
            url: doc.url,
            fileName: doc.fileName,
            fileSize: doc.fileSize || '1.8 MB',
            uploadedBy: doc.uploadedBy || 'Teammate',
            uploadedAt: new Date().toISOString(),
            project: activeChannelObj?.name || activeTeamObj?.name || 'Workspace Project',
            organization: activeOrganization?.organizationName || 'TaskFlow Organization',
            accessLevel: 'Restricted Workspace Access'
          });
        }}
        onClearChat={() => setClearChatModalOpen(true)}
        onToggleMute={() => handleToggleMuteCurrent('always')}
      />

      {/* Clear Chat Confirmation Modal */}
      <AnimatePresence>
        {clearChatModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="w-full max-w-sm bg-[var(--bg-elevated)] border border-[var(--border-color)] rounded-2xl p-5 text-[var(--text-primary)] shadow-2xl space-y-4"
            >
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-full bg-rose-500/15 text-rose-500 flex items-center justify-center shrink-0">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-sm font-bold text-[var(--text-primary)]">Clear Chat?</h3>
                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                    This will clear the conversation history from your view according to the organization&apos;s retention policy.
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={isClearingChat}
                  onClick={() => setClearChatModalOpen(false)}
                  className="px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] border border-[var(--border-color)] text-[var(--text-secondary)] cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isClearingChat}
                  onClick={handleClearChat}
                  className="px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white cursor-pointer disabled:opacity-50"
                >
                  {isClearingChat ? 'Clearing...' : 'Clear Chat'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Create Channel Modal */}
      <CreateChannelModal
        isOpen={isCreateChannelOpen}
        onClose={() => setIsCreateChannelOpen(false)}
        onSubmitChannel={handleCreateChannel}
        contacts={contacts}
      />

      {/* Enterprise Premium PDF Viewer Modal (Requirement 18) */}
      <PremiumPdfViewerModal
        isOpen={selectedPdfToView.isOpen}
        onClose={() => setSelectedPdfToView((prev) => ({ ...prev, isOpen: false }))}
        pdfUrl={selectedPdfToView.url}
        fileName={selectedPdfToView.fileName}
        fileSize={selectedPdfToView.fileSize}
        uploadedBy={selectedPdfToView.uploadedBy}
        uploadedAt={selectedPdfToView.uploadedAt}
        project={selectedPdfToView.project}
        organization={selectedPdfToView.organization}
        accessLevel={selectedPdfToView.accessLevel}
      />

      {/* Message Info Modal (Sent, Delivered, Read & Group Receipts) */}
      <MessageInfoModal
        message={messageInfoTarget}
        isGroup={selectedConversationType === 'channel' || selectedConversationType === 'team'}
        contacts={contacts}
        onClose={() => setMessageInfoTarget(null)}
      />

      {/* Multi-Party Conference Call Picker Modal */}
      <ConferenceCallPickerModal
        isOpen={isConferencePickerOpen}
        onClose={() => setIsConferencePickerOpen(false)}
        mode="new"
        defaultCallType={conferencePickerCallType}
        defaultTitle={conferencePickerTitle}
        contacts={contacts}
        onConfirm={async (participants: ConferenceParticipantProfile[], callType, title) => {
          await initiateConferenceCall({
            participants,
            callType,
            title,
          });
        }}
      />
    </div>
  );
}
