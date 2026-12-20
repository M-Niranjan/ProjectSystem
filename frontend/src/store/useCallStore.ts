import { create } from 'zustand';
import {
  webrtcService,
  CallSessionData,
  ConferenceParticipantProfile,
  ConferenceRoomData,
} from '../services/webrtc';
import { useAuthStore } from './useAuthStore';
import { firebaseDb } from '../services/firebase';
import {
  collection,
  query,
  where,
  onSnapshot,
  Unsubscribe,
  doc,
  updateDoc,
  serverTimestamp,
} from 'firebase/firestore';
import {
  startRingtone,
  stopRingtone,
  playConnectedTone,
  playCallEndTone,
} from '../utils/ringtone';
import { useUIStore } from './useUIStore';

export interface ConferenceParticipantState {
  uid: string;
  name: string;
  avatar?: string;
  role?: string;
  state: 'invited' | 'connected' | 'declined';
}

export interface ActiveCall {
  callId: string;
  roomId?: string;
  isConference?: boolean;
  title?: string;
  role: 'caller' | 'callee';
  callerId: string;
  callerName: string;
  callerAvatar?: string;
  receiverId: string;
  receiverName: string;
  receiverAvatar?: string;
  invitedUids?: string[];
  activeUids?: string[];
  participants?: Record<string, ConferenceParticipantState>;
  callType: 'video' | 'audio';
  status: 'ringing' | 'connecting' | 'connected' | 'ended' | 'rejected';
  duration: number;
  errorMessage?: string;
}

export interface IncomingCall {
  callId: string;
  roomId?: string;
  isConference?: boolean;
  title?: string;
  callerId: string;
  callerName: string;
  callerAvatar?: string;
  receiverId: string;
  participantCount?: number;
  participantNames?: string[];
  callType: 'video' | 'audio';
  organizationId?: string;
  createdAt?: any;
}

interface CallStoreState {
  activeCall: ActiveCall | null;
  incomingCall: IncomingCall | null;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  remoteStreams: Record<string, MediaStream>;
  isMuted: boolean;
  isVideoOff: boolean;
  callTimerInterval: number | null;
  listenerUnsubs: Unsubscribe[];

  // Actions
  setupIncomingCallListener: (currentUserId: string, alternateId?: string) => () => void;
  initiateCall: (params: {
    receiverId: string;
    receiverName: string;
    receiverAvatar?: string;
    callType?: 'video' | 'audio';
  }) => Promise<void>;
  initiateConferenceCall: (params: {
    participants: ConferenceParticipantProfile[];
    callType?: 'video' | 'audio';
    title?: string;
  }) => Promise<void>;
  inviteToActiveCall: (newParticipants: ConferenceParticipantProfile[]) => Promise<void>;
  acceptCall: () => Promise<void>;
  rejectCall: () => Promise<void>;
  endCall: () => Promise<void>;
  toggleMute: () => void;
  toggleVideo: () => void;
  dismissError: () => void;
}

export const useCallStore = create<CallStoreState>((set, get) => {
  // Wire webrtcService callbacks to store
  webrtcService.setCallbacks({
    onRemoteStream: (stream) => {
      console.log('WebRTC Store received remote stream with tracks:', stream.getTracks().length);
      set({ remoteStream: stream });
    },
    onConnectionStateChange: (state) => {
      console.log('WebRTC Store peer connection state update:', state);
      if (state === 'connected') {
        stopRingtone();
        playConnectedTone();

        const currentActive = get().activeCall;
        if (currentActive && currentActive.status !== 'connected') {
          // Start actual duration timer
          if (get().callTimerInterval) {
            clearInterval(get().callTimerInterval!);
          }
          const timer = window.setInterval(() => {
            set((prev) => {
              if (prev.activeCall && prev.activeCall.status === 'connected') {
                return {
                  activeCall: {
                    ...prev.activeCall,
                    duration: prev.activeCall.duration + 1,
                  },
                };
              }
              return prev;
            });
          }, 1000);

          set({
            callTimerInterval: timer,
            activeCall: {
              ...currentActive,
              status: 'connected',
            },
          });
        }
      } else if (state === 'disconnected' || state === 'failed') {
        const currentActive = get().activeCall;
        if (currentActive && currentActive.status === 'connected') {
          useUIStore.getState().showToast('Call connection lost', 'warning');
        }
      } else if (state === 'closed') {
        get().endCall();
      }
    },
    onCallStatusChange: (status) => {
      const currentActive = get().activeCall;
      if (!currentActive) return;

      if (status === 'rejected') {
        stopRingtone();
        playCallEndTone();
        useUIStore.getState().showToast('Call declined', 'info');
        if (get().callTimerInterval) clearInterval(get().callTimerInterval!);
        set({
          activeCall: { ...currentActive, status: 'rejected' },
          callTimerInterval: null,
          localStream: null,
          remoteStream: null,
          remoteStreams: {},
        });
        setTimeout(() => {
          set({ activeCall: null });
        }, 1500);
      } else if (status === 'ended') {
        stopRingtone();
        playCallEndTone();
        if (get().callTimerInterval) clearInterval(get().callTimerInterval!);
        set({
          activeCall: { ...currentActive, status: 'ended' },
          callTimerInterval: null,
          localStream: null,
          remoteStream: null,
          remoteStreams: {},
        });
        setTimeout(() => {
          set({ activeCall: null });
        }, 1200);
      } else if (status === 'connecting' && currentActive.status !== 'connected') {
        set({ activeCall: { ...currentActive, status: 'connecting' } });
      }
    },
    onConferenceRemoteStream: (uid, stream) => {
      set((prev) => ({
        remoteStreams: {
          ...prev.remoteStreams,
          [uid]: stream,
        },
      }));
    },
    onConferenceUpdate: (room: ConferenceRoomData, streamsMap: Map<string, MediaStream>) => {
      const currentActive = get().activeCall;
      if (!currentActive || !currentActive.isConference || currentActive.roomId !== room.roomId) {
        return;
      }

      const activeSet = new Set((room.activeUids || []).map(String));
      const declinedSet = new Set((room.declinedUids || []).map(String));
      const participants: Record<string, ConferenceParticipantState> = {};

      (room.invitedUids || []).map(String).forEach((uid) => {
        const prof = room.participantProfiles?.[uid];
        participants[uid] = {
          uid,
          name: prof?.name || 'Teammate',
          avatar: prof?.avatar,
          role: prof?.role,
          state: activeSet.has(uid)
            ? 'connected'
            : declinedSet.has(uid)
              ? 'declined'
              : 'invited',
        };
      });

      const nextRemoteStreams: Record<string, MediaStream> = {};
      streamsMap.forEach((stream, uid) => {
        if (activeSet.has(uid)) {
          nextRemoteStreams[uid] = stream;
        }
      });

      const hasRemoteJoined = activeSet.size >= 2;
      let nextStatus = currentActive.status;
      if (hasRemoteJoined && currentActive.status !== 'connected') {
        stopRingtone();
        playConnectedTone();
        nextStatus = 'connected';
        if (get().callTimerInterval) {
          clearInterval(get().callTimerInterval!);
        }
        const timer = window.setInterval(() => {
          set((prev) => {
            if (prev.activeCall && prev.activeCall.status === 'connected') {
              return {
                activeCall: {
                  ...prev.activeCall,
                  duration: prev.activeCall.duration + 1,
                },
              };
            }
            return prev;
          });
        }, 1000);
        set({ callTimerInterval: timer });
      }

      set({
        remoteStreams: nextRemoteStreams,
        activeCall: {
          ...currentActive,
          title: room.title || currentActive.title,
          invitedUids: (room.invitedUids || []).map(String),
          activeUids: (room.activeUids || []).map(String),
          participants,
          status: nextStatus,
        },
      });
    },
    onConferenceEnded: () => {
      const currentActive = get().activeCall;
      if (!currentActive || !currentActive.isConference) return;
      stopRingtone();
      playCallEndTone();
      if (get().callTimerInterval) clearInterval(get().callTimerInterval!);
      set({
        activeCall: { ...currentActive, status: 'ended' },
        callTimerInterval: null,
        localStream: null,
        remoteStream: null,
        remoteStreams: {},
      });
      setTimeout(() => {
        set({ activeCall: null });
      }, 1200);
    },
    onError: (errorMsg) => {
      useUIStore.getState().showToast(errorMsg, 'error');
      const currentActive = get().activeCall;
      if (currentActive) {
        set({
          activeCall: {
            ...currentActive,
            errorMessage: errorMsg,
          },
        });
      }
    },
  });

  return {
    activeCall: null,
    incomingCall: null,
    localStream: null,
    remoteStream: null,
    remoteStreams: {},
    isMuted: false,
    isVideoOff: false,
    callTimerInterval: null,
    listenerUnsubs: [],

    setupIncomingCallListener: (currentUserId: string, alternateId?: string) => {
      if (!firebaseDb || !currentUserId) return () => {};

      // Clean up previous listeners
      get().listenerUnsubs.forEach((u) => u());
      set({ listenerUnsubs: [] });

      let latestDirectIncoming: IncomingCall | null = null;
      let latestConfIncoming: IncomingCall | null = null;
      let upgradingCallId: string | null = null;

      const syncIncomingState = () => {
        const currentActive = get().activeCall;
        const prevIncoming = get().incomingCall;
        const nextIncoming = latestDirectIncoming || latestConfIncoming;

        if (nextIncoming) {
          if (!currentActive) {
            set({ incomingCall: nextIncoming });
            startRingtone();
          }
        } else if (prevIncoming) {
          stopRingtone();
          set({ incomingCall: null });
        }
      };

      const handleCallSnapshot = (snapshot: any) => {
        let foundIncoming: IncomingCall | null = null;

        const currentOrgId =
          useAuthStore.getState().activeOrganizationId ||
          useAuthStore.getState().activeOrganization?.organizationId;
        const nowMs = Date.now();
        snapshot.forEach((docSnap: any) => {
          const data = docSnap.data() as CallSessionData;
          if (!data || data.status !== 'ringing' || data.callerId === currentUserId) return;
          if (currentOrgId && data.organizationId && data.organizationId !== currentOrgId) return;
          const createdMs = data.createdAt?.toMillis
            ? data.createdAt.toMillis()
            : data.createdAt?.seconds
              ? data.createdAt.seconds * 1000
              : 0;
          if (createdMs > 0 && nowMs - createdMs > 120000) return;

          foundIncoming = {
            callId: docSnap.id,
            callerId: data.callerId,
            callerName: data.callerName || 'Colleague',
            callerAvatar: data.callerAvatar,
            receiverId: data.receiverId,
            callType: data.callType || 'video',
            organizationId: data.organizationId,
            createdAt: data.createdAt,
          };
        });

        latestDirectIncoming = foundIncoming;
        syncIncomingState();
      };

      const handleConferenceSnapshot = (snapshot: any) => {
        let foundConf: IncomingCall | null = null;
        const currentOrgId =
          useAuthStore.getState().activeOrganizationId ||
          useAuthStore.getState().activeOrganization?.organizationId;
        const nowMs = Date.now();
        const currentActive = get().activeCall;

        snapshot.forEach((docSnap: any) => {
          const data = docSnap.data() as ConferenceRoomData;
          if (!data || data.status !== 'active') return;
          if (currentOrgId && data.organizationId && data.organizationId !== currentOrgId) return;

          const activeSet = new Set((data.activeUids || []).map(String));
          const declinedSet = new Set((data.declinedUids || []).map(String));
          if (activeSet.has(currentUserId) || declinedSet.has(currentUserId)) return;

          const createdMs = data.createdAt?.toMillis
            ? data.createdAt.toMillis()
            : data.createdAt?.seconds
              ? data.createdAt.seconds * 1000
              : 0;
          if (createdMs > 0 && nowMs - createdMs > 7200000) return;

          // Seamless auto-bridge if the caller of our active 1-on-1 call just upgraded it to a conference
          if (
            currentActive &&
            !currentActive.isConference &&
            data.upgradedFromCallId &&
            data.upgradedFromCallId === currentActive.callId &&
            data.hostId !== currentUserId &&
            upgradingCallId !== docSnap.id
          ) {
            upgradingCallId = docSnap.id;
            const authUser = useAuthStore.getState().user;
            const myProfile: ConferenceParticipantProfile = {
              uid: currentUserId,
              name: authUser?.name || 'You',
              avatar: authUser?.profilePhoto || '',
            };
            const participantsMap: Record<string, ConferenceParticipantState> = {};
            (data.invitedUids || []).map(String).forEach((uid) => {
              const p = data.participantProfiles?.[uid];
              participantsMap[uid] = {
                uid,
                name: p?.name || 'Teammate',
                avatar: p?.avatar,
                role: p?.role,
                state: activeSet.has(uid) ? 'connected' : 'invited',
              };
            });

            set({
              activeCall: {
                ...currentActive,
                isConference: true,
                roomId: docSnap.id,
                title: data.title || 'Conference Call',
                invitedUids: (data.invitedUids || []).map(String),
                activeUids: (data.activeUids || []).map(String),
                participants: participantsMap,
                status: 'connecting',
              },
            });
            webrtcService.joinConferenceRoom(docSnap.id, myProfile, true).catch((err) => {
              console.warn('Auto-upgrade conference join warning:', err);
            });
            return;
          }

          if (data.hostId === currentUserId) return;

          const names = (data.invitedUids || [])
            .map(String)
            .filter((id) => id !== currentUserId)
            .map((id) => data.participantProfiles?.[id]?.name || 'Teammate');

          foundConf = {
            callId: docSnap.id,
            roomId: docSnap.id,
            isConference: true,
            title: data.title || 'Conference Call',
            callerId: data.hostId,
            callerName: data.hostName || 'Teammate',
            callerAvatar: data.hostAvatar,
            receiverId: currentUserId,
            participantCount: (data.invitedUids || []).length,
            participantNames: names,
            callType: data.callType || 'video',
            organizationId: data.organizationId,
            createdAt: data.createdAt,
          };
        });

        latestConfIncoming = foundConf;
        syncIncomingState();
      };

      const idsToListen = [currentUserId];
      if (alternateId && alternateId !== currentUserId) {
        idsToListen.push(alternateId);
      }

      const unsubs: Unsubscribe[] = [];

      idsToListen.forEach((targetId) => {
        try {
          const q = query(
            collection(firebaseDb, 'calls'),
            where('receiverId', '==', targetId),
            where('status', '==', 'ringing')
          );
          const unsub = onSnapshot(q, handleCallSnapshot, (err) => {
            console.warn('Incoming call listener warning:', err);
          });
          unsubs.push(unsub);
        } catch (err) {
          console.warn('Could not setup incoming call query for ID', targetId, err);
        }

        try {
          const confQ = query(
            collection(firebaseDb, 'conferenceCalls'),
            where('invitedUids', 'array-contains', targetId)
          );
          const confUnsub = onSnapshot(confQ, handleConferenceSnapshot, (err) => {
            console.warn('Incoming conference listener warning:', err);
          });
          unsubs.push(confUnsub);
        } catch (err) {
          console.warn('Could not setup conference listener for ID', targetId, err);
        }
      });

      set({ listenerUnsubs: unsubs });

      return () => {
        unsubs.forEach((u) => u());
        set({ listenerUnsubs: [] });
      };
    },

    initiateCall: async ({ receiverId, receiverName, receiverAvatar, callType = 'video' }) => {
      const authUser = useAuthStore.getState().user;
      if (!authUser) {
        useUIStore.getState().showToast('Please sign in to make a call', 'warning');
        return;
      }

      const callerId = String((authUser as any).firebaseUid || authUser.uid || authUser.id);
      const callerName = authUser.name || 'You';
      const callerAvatar = authUser.profilePhoto || '';
      const orgId =
        useAuthStore.getState().activeOrganizationId ||
        useAuthStore.getState().activeOrganization?.organizationId ||
        authUser.organizationId ||
        '';

      // Reset mute/video off flags
      set({
        isMuted: false,
        isVideoOff: false,
        activeCall: {
          callId: '',
          role: 'caller',
          callerId,
          callerName,
          callerAvatar,
          receiverId,
          receiverName,
          receiverAvatar,
          callType,
          status: 'ringing',
          duration: 0,
        },
      });

      // Play soft ringtone chime for caller while waiting for recipient
      startRingtone();

      try {
        const callId = await webrtcService.startCall({
          callerId,
          callerName,
          callerAvatar,
          receiverId,
          receiverName,
          receiverAvatar,
          callType,
          organizationId: orgId,
        });

        const localStream = webrtcService.getLocalStream();
        set((prev) => ({
          localStream,
          activeCall: prev.activeCall ? { ...prev.activeCall, callId } : null,
        }));
      } catch (err: any) {
        stopRingtone();
        console.error('Failed to initiate call:', err);
        useUIStore.getState().showToast(err.message || 'Call failed to start', 'error');
        set({ activeCall: null, localStream: null, remoteStream: null });
      }
    },

    initiateConferenceCall: async ({ participants, callType = 'video', title }) => {
      const authUser = useAuthStore.getState().user;
      if (!authUser) {
        useUIStore.getState().showToast('Please sign in to start a conference call', 'warning');
        return;
      }

      const hostId = String((authUser as any).firebaseUid || authUser.uid || authUser.id);
      const hostName = authUser.name || 'You';
      const hostAvatar = authUser.profilePhoto || '';
      const orgId =
        useAuthStore.getState().activeOrganizationId ||
        useAuthStore.getState().activeOrganization?.organizationId ||
        authUser.organizationId ||
        '';

      const dedupedInvitees = participants
        .filter((p) => p.uid && p.uid !== hostId)
        .slice(0, 7);

      if (dedupedInvitees.length === 0) {
        useUIStore.getState().showToast('Select at least 1 participant to start a call', 'warning');
        return;
      }

      // If only 1 other participant and caller requested a standard call without custom conference title,
      // still allow conference room so additional users can be added cleanly or use conference mesh directly.
      const roomId = `conf_${hostId.slice(0, 8)}_${Date.now()}`;
      const participantsMap: Record<string, ConferenceParticipantState> = {
        [hostId]: {
          uid: hostId,
          name: hostName,
          avatar: hostAvatar,
          state: 'connected',
        },
      };
      dedupedInvitees.forEach((p) => {
        participantsMap[p.uid] = {
          uid: p.uid,
          name: p.name,
          avatar: p.avatar,
          role: p.role,
          state: 'invited',
        };
      });

      const invitedUids = [hostId, ...dedupedInvitees.map((p) => p.uid)];
      const displayTitle =
        title ||
        (dedupedInvitees.length === 1
          ? dedupedInvitees[0].name
          : `${dedupedInvitees[0].name} + ${dedupedInvitees.length - 1} other${dedupedInvitees.length > 2 ? 's' : ''}`);

      set({
        isMuted: false,
        isVideoOff: false,
        remoteStream: null,
        remoteStreams: {},
        activeCall: {
          callId: roomId,
          roomId,
          isConference: true,
          title: displayTitle,
          role: 'caller',
          callerId: hostId,
          callerName: hostName,
          callerAvatar: hostAvatar,
          receiverId: dedupedInvitees[0].uid,
          receiverName: displayTitle,
          receiverAvatar: dedupedInvitees[0].avatar,
          invitedUids,
          activeUids: [hostId],
          participants: participantsMap,
          callType,
          status: 'ringing',
          duration: 0,
        },
      });

      startRingtone();

      try {
        const localStream = await webrtcService.startConferenceRoom({
          roomId,
          hostId,
          hostName,
          hostAvatar,
          organizationId: orgId,
          invitedParticipants: dedupedInvitees,
          callType,
          title: displayTitle,
        });

        set({ localStream });
      } catch (err: any) {
        stopRingtone();
        console.error('Failed to start conference call:', err);
        useUIStore.getState().showToast(err.message || 'Conference call failed to start', 'error');
        set({ activeCall: null, localStream: null, remoteStream: null, remoteStreams: {} });
      }
    },

    inviteToActiveCall: async (newParticipants) => {
      const currentActive = get().activeCall;
      const authUser = useAuthStore.getState().user;
      if (!currentActive || !authUser) return;

      const myUid = String((authUser as any).firebaseUid || authUser.uid || authUser.id);
      const myName = authUser.name || 'You';
      const myAvatar = authUser.profilePhoto || '';
      const orgId =
        useAuthStore.getState().activeOrganizationId ||
        useAuthStore.getState().activeOrganization?.organizationId ||
        authUser.organizationId ||
        '';

      const validNew = newParticipants.filter((p) => p.uid && p.uid !== myUid);
      if (validNew.length === 0) return;

      try {
        if (currentActive.isConference && currentActive.roomId) {
          await webrtcService.inviteToConferenceRoom(currentActive.roomId, validNew);
          useUIStore.getState().showToast(
            `Invited ${validNew.map((p) => p.name).join(', ')} to call`,
            'success'
          );
          return;
        }

        // Upgrade active 1-on-1 call into a multi-party conference room while reusing local stream
        const oldCallId = currentActive.callId;
        const otherPeerUid =
          currentActive.callerId === myUid ? currentActive.receiverId : currentActive.callerId;
        const otherPeerName =
          currentActive.callerId === myUid ? currentActive.receiverName : currentActive.callerName;
        const otherPeerAvatar =
          currentActive.callerId === myUid ? currentActive.receiverAvatar : currentActive.callerAvatar;

        const allInvitees: ConferenceParticipantProfile[] = [
          { uid: otherPeerUid, name: otherPeerName, avatar: otherPeerAvatar },
          ...validNew,
        ];

        const roomId = `conf_${myUid.slice(0, 8)}_${Date.now()}`;
        const participantsMap: Record<string, ConferenceParticipantState> = {
          [myUid]: { uid: myUid, name: myName, avatar: myAvatar, state: 'connected' },
          [otherPeerUid]: { uid: otherPeerUid, name: otherPeerName, avatar: otherPeerAvatar, state: 'invited' },
        };
        validNew.forEach((p) => {
          participantsMap[p.uid] = {
            uid: p.uid,
            name: p.name,
            avatar: p.avatar,
            role: p.role,
            state: 'invited',
          };
        });

        set({
          activeCall: {
            ...currentActive,
            callId: roomId,
            roomId,
            isConference: true,
            title: `Conference (${allInvitees.length + 1})`,
            invitedUids: [myUid, ...allInvitees.map((p) => p.uid)],
            activeUids: [myUid],
            participants: participantsMap,
            receiverName: `Conference (${allInvitees.length + 1})`,
          },
          remoteStream: null,
          remoteStreams: {},
        });

        const localStream = await webrtcService.startConferenceRoom({
          roomId,
          hostId: myUid,
          hostName: myName,
          hostAvatar: myAvatar,
          organizationId: orgId,
          invitedParticipants: allInvitees,
          callType: currentActive.callType,
          title: `Conference (${allInvitees.length + 1})`,
          reuseLocalStream: true,
          upgradedFromCallId: oldCallId,
        });
        set({ localStream });

        // Quietly mark legacy 1-on-1 call document ended after a brief handoff window so peer auto-joins seamlessly
        if (oldCallId && firebaseDb) {
          const dbRef = firebaseDb;
          setTimeout(() => {
            updateDoc(doc(dbRef, 'calls', oldCallId), {
              status: 'ended',
              endedAt: serverTimestamp(),
            }).catch(() => {});
          }, 1500);
        }

        useUIStore.getState().showToast(
          `Invited ${validNew.map((p) => p.name).join(', ')} to conference`,
          'success'
        );
      } catch (err: any) {
        console.error('Failed to invite participants to active call:', err);
        useUIStore.getState().showToast(err.message || 'Could not add participant to call', 'error');
      }
    },

    acceptCall: async () => {
      stopRingtone();
      const incoming = get().incomingCall;
      if (!incoming) return;

      const authUser = useAuthStore.getState().user;
      const myUid = String((authUser as any)?.firebaseUid || authUser?.uid || authUser?.id || incoming.receiverId);
      const receiverName = authUser?.name || 'You';
      const receiverAvatar = authUser?.profilePhoto || '';

      if (incoming.isConference && incoming.roomId) {
        set({
          incomingCall: null,
          isMuted: false,
          isVideoOff: false,
          remoteStream: null,
          remoteStreams: {},
          activeCall: {
            callId: incoming.roomId,
            roomId: incoming.roomId,
            isConference: true,
            title: incoming.title || 'Conference Call',
            role: 'callee',
            callerId: incoming.callerId,
            callerName: incoming.callerName,
            callerAvatar: incoming.callerAvatar,
            receiverId: myUid,
            receiverName: incoming.title || 'Conference Call',
            receiverAvatar: incoming.callerAvatar,
            callType: incoming.callType,
            status: 'connecting',
            duration: 0,
          },
        });

        try {
          const { localStream } = await webrtcService.joinConferenceRoom(incoming.roomId, {
            uid: myUid,
            name: receiverName,
            avatar: receiverAvatar,
          });
          set({ localStream });
        } catch (err: any) {
          console.error('Failed to join conference call:', err);
          useUIStore.getState().showToast(err.message || 'Failed to join conference call', 'error');
          webrtcService.teardownCall(true);
          set({ activeCall: null, localStream: null, remoteStream: null, remoteStreams: {} });
        }
        return;
      }

      set({
        incomingCall: null,
        isMuted: false,
        isVideoOff: false,
        activeCall: {
          callId: incoming.callId,
          role: 'callee',
          callerId: incoming.callerId,
          callerName: incoming.callerName,
          callerAvatar: incoming.callerAvatar,
          receiverId: incoming.receiverId,
          receiverName,
          receiverAvatar,
          callType: incoming.callType,
          status: 'connecting',
          duration: 0,
        },
      });

      try {
        await webrtcService.answerCall(incoming.callId, incoming.callType);
        const localStream = webrtcService.getLocalStream();
        set({ localStream });
      } catch (err: any) {
        console.error('Failed to answer call:', err);
        useUIStore.getState().showToast(err.message || 'Failed to connect to call', 'error');
        webrtcService.teardownCall(true);
        set({ activeCall: null, localStream: null, remoteStream: null });
      }
    },

    rejectCall: async () => {
      stopRingtone();
      playCallEndTone();
      const incoming = get().incomingCall;
      const authUser = useAuthStore.getState().user;
      const myUid = String((authUser as any)?.firebaseUid || authUser?.uid || authUser?.id || incoming?.receiverId || '');
      if (incoming) {
        if (incoming.isConference && incoming.roomId) {
          await webrtcService.declineConferenceRoom(incoming.roomId, myUid);
        } else {
          await webrtcService.rejectCall(incoming.callId);
        }
      }
      set({ incomingCall: null });
    },

    endCall: async () => {
      stopRingtone();
      playCallEndTone();

      if (get().callTimerInterval) {
        clearInterval(get().callTimerInterval!);
      }

      const currentActive = get().activeCall;
      if (currentActive?.isConference) {
        await webrtcService.leaveConferenceRoom();
      } else {
        await webrtcService.endCall();
      }

      set({
        activeCall: null,
        incomingCall: null,
        localStream: null,
        remoteStream: null,
        remoteStreams: {},
        callTimerInterval: null,
        isMuted: false,
        isVideoOff: false,
      });
    },

    toggleMute: () => {
      const nextMuted = !get().isMuted;
      webrtcService.toggleMute(nextMuted);
      set({ isMuted: nextMuted });
      useUIStore.getState().showToast(nextMuted ? 'Microphone muted' : 'Microphone unmuted', 'info');
    },

    toggleVideo: () => {
      const nextVideoOff = !get().isVideoOff;
      webrtcService.toggleVideo(nextVideoOff);
      set({ isVideoOff: nextVideoOff });
      useUIStore.getState().showToast(nextVideoOff ? 'Camera turned off' : 'Camera turned on', 'info');
    },

    dismissError: () => {
      const active = get().activeCall;
      if (active) {
        set({ activeCall: { ...active, errorMessage: undefined } });
      }
    },
  };
});
