import { create } from 'zustand';

export interface Reaction {
  emoji: string;
  count: number;
  users: number[]; // user IDs
}

export interface ChatMessage {
  id: number | string;
  messageId?: string;
  clientTempId?: string;
  conversationId?: string;
  organizationId?: string;
  senderId?: string;
  receiverId?: string;
  recipientId?: string;
  content: string;
  text?: string;
  message?: string;
  status?: 'sending' | 'pending' | 'sent' | 'delivered' | 'read' | 'failed' | string;
  sentAt?: string | any;
  deliveredAt?: string | any;
  readAt?: string | any;
  deliveredTo?: string[];
  readBy?: string[];
  type?: string;
  messageType?: string;
  sender: {
    id: number | string;
    name: string;
    profilePhoto?: string;
    role?: string;
  };
  createdAt: string;
  timestamp?: any;
  fileUrl?: string;
  fileName?: string;
  fileType?: string;
  fileSize?: number;
  isRead?: boolean;
  isPinned?: boolean;
  isStarred?: boolean;
  isEdited?: boolean;
  isDeleted?: boolean;
  replyTo?: { id: number | string; senderName: string; content: string } | null;
  reactions?: Record<string, (number | string)[]>; // emoji -> array of userIds
  task?: { id: number | string; title: string };
}

export interface ChannelItem {
  id: number | string;
  name: string;
  description?: string;
  isPrivate?: boolean;
  membersCount?: number;
  createdBy?: string;
  createdAt?: string;
}

export interface ContactItem {
  id: number | string;
  uid?: string;
  name: string;
  email: string;
  role: string;
  designation?: string;
  department?: string;
  profilePhoto?: string;
  isOnline?: boolean;
  status?: 'online' | 'away' | 'busy' | 'offline';
  lastSeen?: any;
}

export interface PresenceInfo {
  isOnline: boolean;
  status: 'online' | 'away' | 'busy' | 'offline' | string;
  lastSeen?: string | null;
}

export interface ActivityInfo {
  userId: number | string;
  userName: string;
  activity: 'typing' | 'recording' | 'uploading';
}

interface CommunicationState {
  activeTab: 'channels' | 'dms';
  activeChannelId: number | string | null;
  activeContactId: number | string | null;
  currentOpenConversationId: string | null;
  sidebarOpen: boolean; // mobile drawer
  detailsPanelOpen: boolean;
  searchQuery: string;
  messageSearchQuery: string;
  
  // Realtime & Presence
  onlineUsers: Set<number | string>;
  presenceMap: Record<string, PresenceInfo>;
  typingUsers: Record<string, { userId: number | string; userName: string; activity?: 'typing' | 'recording' | 'uploading' }>;
  unreadCounts: Record<string, number>; // key: "ch_1" or "dm_101"
  unreadRevisions: Record<string, number>;
  orgContacts: ContactItem[];
  applyUnreadUpdate: (update: { conversationId: string; count: number; revision: number }) => void;
  mutedConversations: Set<string>;
  archivedConversations: Set<string>;
  socketConnected: boolean;

  // Composer & Thread actions
  replyToMessage: ChatMessage | null;
  editingMessage: ChatMessage | null;
  pinnedMessagesMap: Record<string, ChatMessage[]>;

  // Actions
  setActiveTab: (tab: 'channels' | 'dms') => void;
  setActiveChannelId: (id: number | string | null) => void;
  setActiveContactId: (id: number | string | null) => void;
  setCurrentOpenConversationId: (convId: string | null) => void;
  setSidebarOpen: (open: boolean) => void;
  toggleSidebar: () => void;
  setDetailsPanelOpen: (open: boolean) => void;
  toggleDetailsPanel: () => void;
  setSearchQuery: (query: string) => void;
  setMessageSearchQuery: (query: string) => void;

  setOnlineStatus: (userId: number | string, online: boolean, info?: Partial<PresenceInfo>) => void;
  setOrgContacts: (contacts: ContactItem[]) => void;
  setPresenceBatch: (entries: Array<{ userId: string; sqlUserId?: number | null } & PresenceInfo>) => void;
  setTypingStatus: (key: string, user: { userId: number | string; userName: string; activity?: 'typing' | 'recording' | 'uploading' } | null) => void;
  clearUnread: (key: string) => void;
  incrementUnread: (key: string) => void;
  setUnreadCounts: (counts: Record<string, number>) => void;
  updateUnreadCounts: (counts: Record<string, number>) => void;
  removeUnreadCount: (conversationId: string) => void;
  resetUnreadCounts: () => void;
  toggleMuteConversation: (key: string) => void;
  setMutedConversations: (keys: string[]) => void;
  toggleArchiveConversation: (key: string) => void;
  setArchivedConversations: (keys: string[]) => void;
  setSocketConnected: (connected: boolean) => void;

  setReplyToMessage: (msg: ChatMessage | null) => void;
  setEditingMessage: (msg: ChatMessage | null) => void;
  togglePinMessage: (convKey: string, msg: ChatMessage) => void;
  resetCommunicationState: () => void;
}

export const useCommunicationStore = create<CommunicationState>((set, get) => ({
  activeTab: 'channels',
  activeChannelId: null,
  activeContactId: null,
  currentOpenConversationId: null,
  sidebarOpen: true,
  detailsPanelOpen: false,
  searchQuery: '',
  messageSearchQuery: '',

  onlineUsers: new Set<number | string>(),
  presenceMap: {},
  typingUsers: {},
  unreadCounts: {},
  unreadRevisions: {},
  orgContacts: [],
  mutedConversations: new Set<string>(),
  archivedConversations: new Set<string>(),
  socketConnected: false,

  replyToMessage: null,
  editingMessage: null,
  pinnedMessagesMap: {},

  setActiveTab: (tab) => set({ activeTab: tab }),
  setActiveChannelId: (id) => {
    set({ activeChannelId: id, activeTab: 'channels' });
    if (id) get().clearUnread(`ch_${id}`);
  },
  setActiveContactId: (id) => {
    set({ activeContactId: id, activeTab: 'dms' });
    if (id) get().clearUnread(`dm_${id}`);
  },
  setCurrentOpenConversationId: (convId) => set({ currentOpenConversationId: convId }),

  setSidebarOpen: (open) => set({ sidebarOpen: open }),
  toggleSidebar: () => set((state) => ({ sidebarOpen: !state.sidebarOpen })),

  setDetailsPanelOpen: (open) => set({ detailsPanelOpen: open }),
  toggleDetailsPanel: () => set((state) => ({ detailsPanelOpen: !state.detailsPanelOpen })),

  setSearchQuery: (query) => set({ searchQuery: query }),
  setMessageSearchQuery: (query) => set({ messageSearchQuery: query }),

  setOnlineStatus: (userId, online, info) =>
    set((state) => {
      const next = new Set(state.onlineUsers);
      if (online) next.add(userId);
      else next.delete(userId);
      const nextMap = {
        ...state.presenceMap,
        [String(userId)]: {
          isOnline: online,
          status: info?.status || (online ? 'online' : 'offline'),
          lastSeen: info?.lastSeen !== undefined ? info.lastSeen : state.presenceMap[String(userId)]?.lastSeen || null,
        },
      };
      return { onlineUsers: next, presenceMap: nextMap };
    }),

  setPresenceBatch: (entries) =>
    set((state) => {
      const next = new Set(state.onlineUsers);
      const nextMap = { ...state.presenceMap };
      entries.forEach((e) => {
        const ids = [String(e.userId), ...(e.sqlUserId ? [String(e.sqlUserId)] : [])];
        ids.forEach((id) => {
          if (e.isOnline) next.add(id);
          else next.delete(id);
          nextMap[id] = {
            isOnline: e.isOnline,
            status: e.status,
            lastSeen: e.lastSeen || null,
          };
        });
      });
      return { onlineUsers: next, presenceMap: nextMap };
    }),

  setTypingStatus: (key, user) =>
    set((state) => {
      const next = { ...state.typingUsers };
      if (user) {
        next[key] = user;
      } else {
        delete next[key];
      }
      return { typingUsers: next };
    }),

  clearUnread: (key) =>
    set((state) => ({
      unreadCounts: { ...state.unreadCounts, [key]: 0 },
    })),

  incrementUnread: (key) =>
    set((state) => ({
      unreadCounts: {
        ...state.unreadCounts,
        [key]: (state.unreadCounts[key] || 0) + 1,
      },
    })),

  setUnreadCounts: (counts) =>
    set({
      unreadCounts: Object.fromEntries(
        Object.entries(counts).filter(
          ([id, count]) =>
            id.trim() !== '' &&
            Number.isSafeInteger(count) &&
            count > 0
        )
      ),
    }),

  updateUnreadCounts: (counts) =>
    set((state) => {
      const updated = { ...state.unreadCounts };
      Object.entries(counts).forEach(([id, count]) => {
        if (!id.trim() || !Number.isSafeInteger(count) || count < 0) {
          return;
        }
        if (count === 0) {
          delete updated[id];
        } else {
          updated[id] = count;
        }
      });
      return { unreadCounts: updated };
    }),

  removeUnreadCount: (conversationId) =>
    set((state) => {
      const updated = { ...state.unreadCounts };
      delete updated[conversationId];
      return { unreadCounts: updated };
    }),

  resetUnreadCounts: () =>
    set({ unreadCounts: {}, unreadRevisions: {} }),

  applyUnreadUpdate: (update) =>
    set((state) => {
      const { conversationId, count, revision } = update;
      if (
        typeof conversationId !== 'string' ||
        !conversationId.trim() ||
        !Number.isSafeInteger(count) ||
        count < 0 ||
        !Number.isSafeInteger(revision) ||
        revision < 0
      ) {
        return state;
      }

      const previousRevision = state.unreadRevisions[conversationId] ?? -1;
      if (revision < previousRevision) {
        return state;
      }

      const previousCount = state.unreadCounts[conversationId] ?? 0;
      if (revision === previousRevision && count === previousCount) {
        return state;
      }

      const unreadCounts = { ...state.unreadCounts };
      if (count === 0) {
        delete unreadCounts[conversationId];
      } else {
        unreadCounts[conversationId] = count;
      }

      return {
        unreadCounts,
        unreadRevisions: {
          ...state.unreadRevisions,
          [conversationId]: revision,
        },
      };
    }),

  toggleMuteConversation: (key) =>
    set((state) => {
      const next = new Set(state.mutedConversations);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return { mutedConversations: next };
    }),

  setMutedConversations: (keys) => set({ mutedConversations: new Set(keys) }),

  toggleArchiveConversation: (key) =>
    set((state) => {
      const next = new Set(state.archivedConversations);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return { archivedConversations: next };
    }),

  setArchivedConversations: (keys) => set({ archivedConversations: new Set(keys) }),

  setSocketConnected: (connected) => set({ socketConnected: connected }),
  setOrgContacts: (contacts) => set({ orgContacts: contacts }),

  setReplyToMessage: (msg) => set({ replyToMessage: msg }),
  setEditingMessage: (msg) => set({ editingMessage: msg }),

  togglePinMessage: (convKey, msg) =>
    set((state) => {
      const currentPinned = state.pinnedMessagesMap[convKey] || [];
      const exists = currentPinned.some((m) => m.id === msg.id);
      const nextPinned = exists
        ? currentPinned.filter((m) => m.id !== msg.id)
        : [...currentPinned, { ...msg, isPinned: true }];

      return {
        pinnedMessagesMap: {
          ...state.pinnedMessagesMap,
          [convKey]: nextPinned,
        },
      };
    }),

  resetCommunicationState: () =>
    set({
      activeTab: 'channels',
      activeChannelId: null,
      activeContactId: null,
      currentOpenConversationId: null,
      detailsPanelOpen: false,
      searchQuery: '',
      messageSearchQuery: '',
      onlineUsers: new Set<number | string>(),
      typingUsers: {},
      unreadCounts: {},
      unreadRevisions: {},
      replyToMessage: null,
      editingMessage: null,
      pinnedMessagesMap: {},
    }),
}));

export const selectTotalUnread = (state: { unreadCounts: Record<string, number> }): number => {
  return Object.values(state.unreadCounts || {}).reduce((total, count) => {
    return total + (Number.isSafeInteger(count) && count > 0 ? count : 0);
  }, 0);
};
