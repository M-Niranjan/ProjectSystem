import React, { useEffect, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { useAuthStore } from '../../store/useAuthStore';
import { useCommunicationStore } from '../../store/useCommunicationStore';
import { useUIStore } from '../../store/useUIStore';
import { formatRoleName } from '../../services/authRoles';
import { firebaseDb, firebaseAuth } from '../../services/firebase';
import { playIncomingChatChime } from '../../utils/chatSound';
import api from '../../services/api';
import {
  acknowledgeMessageDelivered,
  connectSocket,
  disconnectSocket,
  getOutboxQueue,
  isAppTabActive,
  markConversationReadRealtime,
  removeOutboxMessage,
  sendRealtimeMessage,
} from '../../services/socketService';
import {
  collection,
  query,
  where,
  onSnapshot,
  doc,
  setDoc,
  updateDoc,
  serverTimestamp,
  arrayUnion,
} from 'firebase/firestore';

/**
 * GlobalCommunicationSyncProvider
 *
 * Dual-engine real-time synchronization (Socket.IO + SQLite primary + Firestore backup):
 * 1. Real-time Presence Lifecycle & Heartbeat (15s ping, background/tab-close handling)
 * 2. Instant Delivery Acknowledgments (✓ -> ✓✓ grey) on connect / message arrival
 * 3. Strict Active-Tab & Active-Conversation Read Receipts (✓✓ blue ONLY when visible + focused)
 * 4. Offline Outbox Automatic Flush on Reconnect
 * 5. Global Unread Counters & Muted/Archived State Sync
 */
export const GlobalCommunicationSyncProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { user, token, activeOrganization } = useAuthStore();
  const currentOpenConversationId = useCommunicationStore((s) => s.currentOpenConversationId);
  const [fbAuthUid, setFbAuthUid] = useState<string | null>(() => firebaseAuth?.currentUser?.uid || null);

  useEffect(() => {
    if (!firebaseAuth) return;
    const unsub = onAuthStateChanged(firebaseAuth, (fbUser) => {
      setFbAuthUid(fbUser?.uid || null);
    });
    return () => unsub();
  }, []);

  const currentUid =
    firebaseAuth.currentUser?.uid ||
    user?.uid ||
    (user ? String((user as any).firebaseUid || user.id) : null);

  const orgId = String(
    activeOrganization?.organizationId ||
      activeOrganization?.id ||
      (user as any)?.organizationId ||
      'org_default'
  ).trim();

  const myIds = Array.from(
    new Set(
      [
        String(firebaseAuth.currentUser?.uid || ''),
        String(user?.uid || ''),
        String((user as any)?.firebaseUid || ''),
        String(user?.id || ''),
        String(user?.email || '').toLowerCase(),
        String(user?.email || '').toLowerCase().replace(/\./g, '_'),
      ].filter(Boolean)
    )
  );

  const myIdsKey = myIds.join(',');
  const deliveryUnsubRef = useRef<(() => void) | null>(null);
  const openConvRef = useRef<string | null>(currentOpenConversationId);

  useEffect(() => {
    openConvRef.current = currentOpenConversationId;
  }, [currentOpenConversationId]);

  // 1. SOCKET.IO REAL-TIME CONNECTION, HEARTBEAT, PRESENCE & RECEIPTS
  useEffect(() => {
    if (!token || !user) {
      disconnectSocket();
      useCommunicationStore.getState().setSocketConnected(false);
      return;
    }

    const socket = connectSocket(token, orgId);
    if (!socket) return;

    const flushOutbox = async () => {
      if (!navigator.onLine) return;
      const queued = getOutboxQueue(orgId, currentUid || undefined);
      for (const item of queued) {
        const res = await sendRealtimeMessage(item);
        if (res.ok) {
          removeOutboxMessage(orgId, item.clientTempId, currentUid || undefined);
          window.dispatchEvent(
            new CustomEvent('pms-comm-outbox-flushed', {
              detail: { clientTempId: item.clientTempId, message: res.message },
            })
          );
        }
      }
    };

    const hydrateBackendCommunicationState = async () => {
      try {
        const [presenceRes, convsRes] = await Promise.all([
          api.get('/api/messages/presence').catch(() => null),
          api.get('/api/messages/conversations').catch(() => null),
        ]);

        if (Array.isArray(presenceRes?.data)) {
          useCommunicationStore.getState().setPresenceBatch(presenceRes.data);
        }

        if (Array.isArray(convsRes?.data)) {
          const unreadUpdates: Record<string, number> = {};
          const authorizedConversationIds = new Set<string>();
          const mutedKeys: string[] = [];
          const archivedKeys: string[] = [];

          convsRes.data.forEach((conv: any) => {
            const convId = String(conv.conversationId || conv.id || '');
            if (!convId) return;
            authorizedConversationIds.add(convId);

            let unread = typeof conv.unreadCount === 'number' ? conv.unreadCount : 0;
            if (unread === 0 && conv.unreadCounts && typeof conv.unreadCounts === 'object') {
              myIds.forEach((id) => {
                if (typeof conv.unreadCounts[id] === 'number') {
                  unread = Math.max(unread, conv.unreadCounts[id]);
                }
              });
            }
            unreadUpdates[convId] = unread;

            if (typeof conv.revision === 'number') {
              useCommunicationStore.getState().applyUnreadUpdate({
                conversationId: convId,
                count: unread,
                revision: conv.revision,
              });
            }

            if (Array.isArray(conv.mutedBy) && conv.mutedBy.some((id: string) => myIds.includes(String(id)))) {
              mutedKeys.push(convId);
            }
            if (Array.isArray(conv.archivedBy) && conv.archivedBy.some((id: string) => myIds.includes(String(id)))) {
              archivedKeys.push(convId);
            }
            if (
              conv.lastMessageId &&
              conv.lastMessageStatus === 'sent' &&
              conv.lastSenderId &&
              !myIds.includes(String(conv.lastSenderId))
            ) {
              acknowledgeMessageDelivered(String(conv.lastMessageId));
            }
          });

          const verifiedCounts = Object.fromEntries(
            Object.entries(unreadUpdates).filter(
              ([conversationId, count]) =>
                authorizedConversationIds.has(conversationId) &&
                Number.isSafeInteger(count) &&
                count > 0
            )
          );
          // Only seed unversioned counts when no revision watermark exists yet
          const currentRevs = useCommunicationStore.getState().unreadRevisions;
          const unversionedOnly = Object.fromEntries(
            Object.entries(verifiedCounts).filter(([cid]) => currentRevs[cid] === undefined)
          );
          if (Object.keys(unversionedOnly).length > 0 || Object.keys(currentRevs).length === 0) {
            useCommunicationStore.getState().updateUnreadCounts(verifiedCounts);
          }
          if (mutedKeys.length) useCommunicationStore.getState().setMutedConversations(mutedKeys);
          if (archivedKeys.length) useCommunicationStore.getState().setArchivedConversations(archivedKeys);
        }
      } catch {}
    };

    const onConnect = () => {
      useCommunicationStore.getState().setSocketConnected(true);
      socket.emit('presence:state', { status: document.visibilityState === 'visible' ? 'online' : 'away' });
      hydrateBackendCommunicationState();
      flushOutbox();

      // Re-ack read if user currently has an active visible conversation
      if (openConvRef.current && isAppTabActive()) {
        markConversationReadRealtime(openConvRef.current);
      }
    };

    const onDisconnect = () => {
      useCommunicationStore.getState().setSocketConnected(false);
    };

    const onPresenceUpdate = (data: any) => {
      if (!data) return;
      const ids: string[] = Array.isArray(data.allIds) && data.allIds.length > 0
        ? data.allIds.map(String)
        : [String(data.userId)];

      ids.forEach((id) => {
        useCommunicationStore.getState().setOnlineStatus(id, Boolean(data.isOnline), {
          status: data.status || (data.isOnline ? 'online' : 'offline'),
          lastSeen: data.lastSeen || null,
        });
      });
    };

    const processedEventIds = new Set<string>();
    const MAX_PROCESSED_EVENTS = 5000;
    const shouldProcessEvent = (eventId: string): boolean => {
      if (!eventId || processedEventIds.has(eventId)) return false;
      processedEventIds.add(eventId);
      if (processedEventIds.size > MAX_PROCESSED_EVENTS) {
        const oldest = processedEventIds.values().next().value;
        if (oldest !== undefined) processedEventIds.delete(oldest);
      }
      return true;
    };

    const onMessageNew = (msg: any) => {
      if (!msg) return;
      const msgEventId = String(msg.id || msg.messageId || '');
      if (msgEventId && !shouldProcessEvent(`msg:${orgId}:${msgEventId}`)) return;
      const senderId = String(msg.senderId || msg.sender?.id || '');
      const convId = String(msg.conversationId || '');
      if (!convId || myIds.includes(senderId)) return;

      const viewingNow = openConvRef.current === convId && isAppTabActive();
      if (viewingNow) {
        markConversationReadRealtime(convId);
      } else {
        acknowledgeMessageDelivered(msg.id || msg.messageId);
        const muted = useCommunicationStore.getState().mutedConversations.has(convId);
        if (!muted) {
          playIncomingChatChime();
        }
      }
    };

    const onConversationUpdate = (conv: any) => {
      if (!conv) return;
      const convId = String(conv.conversationId || conv.id || '');
      if (!convId) return;

      let unread = typeof conv.unreadCount === 'number' ? conv.unreadCount : 0;
      if (unread === 0 && conv.unreadCounts && typeof conv.unreadCounts === 'object') {
        myIds.forEach((id) => {
          if (typeof conv.unreadCounts[id] === 'number') {
            unread = Math.max(unread, conv.unreadCounts[id]);
          }
        });
      }
      if (typeof conv.revision === 'number') {
        useCommunicationStore.getState().applyUnreadUpdate({
          conversationId: convId,
          count: unread,
          revision: conv.revision,
        });
      } else {
        useCommunicationStore.getState().updateUnreadCounts({ [convId]: unread });
      }
    };

    const handleUnreadUpdate = (payload: { conversationId: string; count: number; revision: number }) => {
      if (
        !payload ||
        !payload.conversationId ||
        !Number.isSafeInteger(payload.count) ||
        payload.count < 0 ||
        !Number.isSafeInteger(payload.revision)
      ) {
        return;
      }
      useCommunicationStore.getState().applyUnreadUpdate(payload);
    };

    const onActivityUpdate = (payload: any) => {
      if (!payload?.conversationId) return;
      const convId = String(payload.conversationId);
      if (myIds.includes(String(payload.userId))) return;
      useCommunicationStore.getState().setTypingStatus(
        convId,
        payload.activity
          ? {
              userId: payload.userId,
              userName: payload.userName || 'Member',
              activity: payload.activity,
            }
          : null
      );
    };

    const onRoleUpdated = async (payload: any) => {
      if (!payload) return;
      const targetIds = [
        String(payload.userId || ''),
        String(payload.sqlUserId || ''),
        String(payload.email || '').toLowerCase(),
      ].filter(Boolean);
      const isForMe = targetIds.some((id) => myIds.includes(id));
      if (!isForMe) return;

      const updatedRole = await useAuthStore.getState().refreshSessionRole();
      const label = formatRoleName(updatedRole || payload.roleCode || payload.role, 'title');
      useUIStore.getState().showToast(`Your workspace role has been updated to ${label}.`, 'info', 4500);
      window.dispatchEvent(new CustomEvent('pms-role-updated', { detail: { ...payload, roleCode: updatedRole || payload.roleCode } }));
    };

    const onTeamMemberUpdated = (payload: any) => {
      window.dispatchEvent(new CustomEvent('pms-team-member-updated', { detail: payload }));
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('presence:update', onPresenceUpdate);
    socket.on('message:new', onMessageNew);
    socket.on('conversation:update', onConversationUpdate);
    socket.on('conversation:unread:update', handleUnreadUpdate);
    socket.on('activity:update', onActivityUpdate);
    socket.on('role:updated', onRoleUpdated);
    socket.on('team:member_updated', onTeamMemberUpdated);

    if (socket.connected) {
      onConnect();
    } else {
      hydrateBackendCommunicationState();
    }

    const heartbeat = setInterval(() => {
      if (socket.connected && navigator.onLine) {
        socket.emit('presence:heartbeat', {
          status: document.visibilityState === 'visible' ? 'online' : 'away',
        });
      }
    }, 15000);

    const handleVisibilityOrFocus = () => {
      if (!socket.connected) return;
      if (document.visibilityState === 'visible') {
        socket.emit('presence:state', { status: 'online' });
        if (openConvRef.current && document.hasFocus()) {
          markConversationReadRealtime(openConvRef.current);
        }
      } else {
        socket.emit('presence:state', { status: 'away' });
      }
    };

    const handleOnline = () => {
      if (!socket.connected) socket.connect();
      flushOutbox();
    };

    window.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);
    window.addEventListener('online', handleOnline);

    return () => {
      clearInterval(heartbeat);
      window.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      window.removeEventListener('online', handleOnline);
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('presence:update', onPresenceUpdate);
      socket.off('message:new', onMessageNew);
      socket.off('conversation:update', onConversationUpdate);
      socket.off('conversation:unread:update', handleUnreadUpdate);
      socket.off('activity:update', onActivityUpdate);
      socket.off('role:updated', onRoleUpdated);
      socket.off('team:member_updated', onTeamMemberUpdated);
    };
  }, [token, orgId, myIdsKey]);

  // 2. FIRESTORE PRESENCE LIFECYCLE & HEARTBEAT (backup real-time layer)
  useEffect(() => {
    if (!firebaseDb || !currentUid || !token) return;

    const userDocRef = doc(firebaseDb, 'users', currentUid);

    const markOnline = () => {
      if (!navigator.onLine) return;
      try {
        setDoc(
          userDocRef,
          {
            uid: currentUid,
            isOnline: true,
            status: 'online',
            lastSeen: serverTimestamp(),
            lastActiveAt: serverTimestamp(),
            ...(orgId ? { organizationId: orgId } : {}),
            name: user?.name || undefined,
            email: user?.email || undefined,
            role: user?.role || undefined,
            profilePhoto: user?.profilePhoto || undefined,
          },
          { merge: true }
        ).catch(() => {});
      } catch {}
    };

    const markOffline = () => {
      try {
        setDoc(
          userDocRef,
          {
            isOnline: false,
            status: 'offline',
            lastSeen: serverTimestamp(),
          },
          { merge: true }
        ).catch(() => {});
      } catch {}
    };

    markOnline();

    const heartbeatInterval = setInterval(() => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        markOnline();
      }
    }, 25000);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        markOnline();
      } else {
        markOffline();
      }
    };

    const handleOnline = () => markOnline();
    const handleOffline = () => markOffline();
    const handleBeforeUnload = () => markOffline();
    const handlePageHide = () => markOffline();

    window.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      clearInterval(heartbeatInterval);
      window.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('pagehide', handlePageHide);
      markOffline();
    };
  }, [currentUid, orgId, token, user?.name, user?.email, user?.role, user?.profilePhoto]);

  // 3. FIRESTORE REAL-TIME DELIVERY ACKNOWLEDGMENT (✓ -> ✓✓) WITH STRICT AUTH & TAB VISIBILITY CHECK
  useEffect(() => {
    if (!firebaseDb || !fbAuthUid || !orgId || !token) {
      if (deliveryUnsubRef.current) {
        deliveryUnsubRef.current();
        deliveryUnsubRef.current = null;
      }
      return;
    }

    try {
      const qIncoming = query(
        collection(firebaseDb, 'messages'),
        where('organizationId', '==', orgId),
        where('receiverId', '==', fbAuthUid),
        where('status', '==', 'sent')
      );

      const unsubscribe = onSnapshot(
        qIncoming,
        (snapshot) => {
          if (snapshot.empty) return;
          let shouldPlayChime = false;

          snapshot.docs.forEach((docSnap) => {
            const data = docSnap.data();
            const senderId = String(data.senderId || '');
            if (myIds.includes(senderId)) return;

            const convId = data.conversationId;
            // STRICT: Never mark read if browser tab is hidden or unfocused!
            const isCurrentlyViewingConv = Boolean(
              currentOpenConversationId &&
                currentOpenConversationId === convId &&
                isAppTabActive()
            );

            if (isCurrentlyViewingConv) {
              updateDoc(doc(firebaseDb, 'messages', docSnap.id), {
                status: 'read',
                isRead: true,
                readAt: serverTimestamp(),
                readBy: arrayUnion(String(currentUid)),
              }).catch(() => {});

              if (convId) {
                const clearPayload: Record<string, any> = {
                  lastMessageIsRead: true,
                  lastMessageStatus: 'read',
                };
                myIds.forEach((id) => {
                  clearPayload[`unreadCounts.${id}`] = 0;
                  clearPayload[`unreadCounts.${id.replace(/\./g, '_')}`] = 0;
                });
                updateDoc(doc(firebaseDb, 'conversations', convId), clearPayload).catch(() => {});
              }
            } else {
              const muted = convId ? useCommunicationStore.getState().mutedConversations.has(convId) : false;
              if (!muted) shouldPlayChime = true;
              updateDoc(doc(firebaseDb, 'messages', docSnap.id), {
                status: 'delivered',
                deliveredAt: serverTimestamp(),
                deliveredTo: arrayUnion(String(currentUid)),
              }).catch(() => {});

              if (convId) {
                updateDoc(doc(firebaseDb, 'conversations', convId), {
                  lastMessageStatus: 'delivered',
                }).catch(() => {});
              }
            }
          });

          if (shouldPlayChime) {
            playIncomingChatChime();
          }
        },
        (err) => {
          console.warn('Delivery acknowledgment subscription notice:', err.message);
        }
      );

      deliveryUnsubRef.current = unsubscribe;
    } catch (err) {
      console.warn('Could not establish delivery acknowledgment listener:', err);
    }

    return () => {
      if (deliveryUnsubRef.current) {
        deliveryUnsubRef.current();
        deliveryUnsubRef.current = null;
      }
    };
  }, [currentUid, myIdsKey, token, currentOpenConversationId]);

  // 4. FIRESTORE REAL-TIME UNREAD COUNTER BACKUP (STRICTLY AUTH & ORG SCOPED)
  useEffect(() => {
    if (!firebaseDb || !fbAuthUid || !orgId || !token) return;

    try {
      const qConversations = query(
        collection(firebaseDb, 'conversations'),
        where('organizationId', '==', orgId),
        where('participants', 'array-contains', fbAuthUid)
      );

      const unsubscribe = onSnapshot(
        qConversations,
        (snapshot) => {
          const distinctUnreads: Record<string, number> = {};

          snapshot.docs.forEach((docSnap) => {
            const data = docSnap.data();
            let unreadForMe = 0;

            for (const id of myIds) {
              const safeId = id.replace(/\./g, '_');
              if (data.unreadCounts && typeof data.unreadCounts === 'object') {
                if (typeof data.unreadCounts[id] === 'number') {
                  unreadForMe = Math.max(unreadForMe, data.unreadCounts[id]);
                }
                if (typeof data.unreadCounts[safeId] === 'number') {
                  unreadForMe = Math.max(unreadForMe, data.unreadCounts[safeId]);
                }
              }
              const flatKey = `unreadCounts.${id}`;
              if (typeof data[flatKey] === 'number') {
                unreadForMe = Math.max(unreadForMe, data[flatKey]);
              }
              const safeFlatKey = `unreadCounts.${safeId}`;
              if (typeof data[safeFlatKey] === 'number') {
                unreadForMe = Math.max(unreadForMe, data[safeFlatKey]);
              }
            }

            const lastSender = String(data.lastSenderId || '');
            const isMe = myIds.includes(lastSender);
            if (!isMe && data.lastMessageIsRead === false && unreadForMe === 0) {
              unreadForMe = 1;
            }

            if (openConvRef.current && openConvRef.current === docSnap.id && isAppTabActive()) {
              unreadForMe = 0;
            }

            distinctUnreads[docSnap.id] = unreadForMe;
          });

          // Never overwrite revision-tracked authoritative SQLite unread counts with stale Firestore snapshots
          const currentRevs = useCommunicationStore.getState().unreadRevisions;
          const unversioned = Object.fromEntries(
            Object.entries(distinctUnreads).filter(([cid]) => currentRevs[cid] === undefined)
          );
          if (Object.keys(unversioned).length > 0) {
            useCommunicationStore.getState().updateUnreadCounts(unversioned);
          }
        },
        (err) => {
          console.warn('Global unread count listener notice:', err);
        }
      );

      return () => unsubscribe();
    } catch {}
  }, [currentUid, fbAuthUid, myIdsKey, orgId, token]);

  return <>{children}</>;
};

export default GlobalCommunicationSyncProvider;
