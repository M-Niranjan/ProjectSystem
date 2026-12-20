/**
 * Genuine WebRTC Live Video & Audio Engine
 * Real-time peer-to-peer streaming with Google public STUN servers and Cloud Firestore signaling.
 */

import { firebaseDb } from './firebase';
import {
  collection,
  doc,
  setDoc,
  getDoc,
  updateDoc,
  onSnapshot,
  addDoc,
  query,
  where,
  arrayUnion,
  serverTimestamp,
  Unsubscribe,
} from 'firebase/firestore';

export interface ConferenceParticipantProfile {
  uid: string;
  name: string;
  avatar?: string;
  role?: string;
}

export interface ConferenceRoomData {
  roomId: string;
  organizationId: string;
  hostId: string;
  hostName: string;
  hostAvatar?: string;
  title?: string;
  callType: 'video' | 'audio';
  status: 'active' | 'ended';
  invitedUids: string[];
  activeUids: string[];
  declinedUids?: string[];
  participantProfiles?: Record<string, ConferenceParticipantProfile>;
  upgradedFromCallId?: string;
  createdAt?: any;
  updatedAt?: any;
  endedAt?: any;
}

export interface CallSessionData {
  callId: string;
  callerId: string;
  callerName: string;
  callerAvatar?: string;
  receiverId: string;
  receiverName?: string;
  receiverAvatar?: string;
  participants?: string[];
  callType: 'video' | 'audio';
  status: 'ringing' | 'connecting' | 'active' | 'rejected' | 'ended';
  offer?: { type: string; sdp: string };
  answer?: { type: string; sdp: string };
  organizationId?: string;
  createdAt?: any;
  endedAt?: any;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
  iceCandidatePoolSize: 10,
};

export class WebRTCService {
  private peerConnection: RTCPeerConnection | null = null;
  private localStream: MediaStream | null = null;
  private remoteStream: MediaStream | null = null;
  private callDocUnsub: Unsubscribe | null = null;
  private candidateUnsub: Unsubscribe | null = null;
  private currentCallId: string | null = null;
  private isCaller: boolean = false;
  private candidateQueue: RTCIceCandidateInit[] = [];

  // Conference P2P Mesh State
  private currentRoomId: string | null = null;
  private localMeshUid: string | null = null;
  private meshPeers: Map<string, RTCPeerConnection> = new Map();
  private meshStreams: Map<string, MediaStream> = new Map();
  private meshCandidateQueues: Map<string, RTCIceCandidateInit[]> = new Map();
  private meshProcessedSignals: Set<string> = new Set();
  private meshNegotiatedOfferPeers: Set<string> = new Set();
  private meshRoomUnsub: Unsubscribe | null = null;
  private meshSignalsUnsub: Unsubscribe | null = null;

  // Callbacks to notify store
  private onRemoteStreamCallback: ((stream: MediaStream) => void) | null = null;
  private onConnectionStateChangeCallback: ((state: RTCPeerConnectionState) => void) | null = null;
  private onCallStatusChangeCallback: ((status: CallSessionData['status']) => void) | null = null;
  private onErrorCallback: ((error: string) => void) | null = null;
  private onConferenceUpdateCallback: ((room: ConferenceRoomData, streams: Map<string, MediaStream>) => void) | null = null;
  private onConferenceRemoteStreamCallback: ((uid: string, stream: MediaStream) => void) | null = null;
  private onConferenceEndedCallback: (() => void) | null = null;

  public setCallbacks(callbacks: {
    onRemoteStream?: (stream: MediaStream) => void;
    onConnectionStateChange?: (state: RTCPeerConnectionState) => void;
    onCallStatusChange?: (status: CallSessionData['status']) => void;
    onError?: (error: string) => void;
    onConferenceUpdate?: (room: ConferenceRoomData, streams: Map<string, MediaStream>) => void;
    onConferenceRemoteStream?: (uid: string, stream: MediaStream) => void;
    onConferenceEnded?: () => void;
  }) {
    if (callbacks.onRemoteStream) this.onRemoteStreamCallback = callbacks.onRemoteStream;
    if (callbacks.onConnectionStateChange) this.onConnectionStateChangeCallback = callbacks.onConnectionStateChange;
    if (callbacks.onCallStatusChange) this.onCallStatusChangeCallback = callbacks.onCallStatusChange;
    if (callbacks.onError) this.onErrorCallback = callbacks.onError;
    if (callbacks.onConferenceUpdate) this.onConferenceUpdateCallback = callbacks.onConferenceUpdate;
    if (callbacks.onConferenceRemoteStream) this.onConferenceRemoteStreamCallback = callbacks.onConferenceRemoteStream;
    if (callbacks.onConferenceEnded) this.onConferenceEndedCallback = callbacks.onConferenceEnded;
  }

  /**
   * Acquire local webcam and microphone hardware
   */
  public async getLocalMedia(callType: 'video' | 'audio'): Promise<MediaStream> {
    try {
      const constraints: MediaStreamConstraints = {
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video:
          callType === 'video'
            ? {
                width: { ideal: 1280, min: 640 },
                height: { ideal: 720, min: 480 },
                facingMode: 'user',
              }
            : false,
      };

      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      this.localStream = stream;
      return stream;
    } catch (err: any) {
      console.error('Error getting local media:', err);
      let errorMsg = 'Failed to access camera/microphone.';
      if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
        errorMsg = 'Camera and microphone permissions were denied. Please allow camera/microphone access in your browser settings.';
      } else if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
        errorMsg = 'No camera or microphone device found on your device.';
      } else if (err.name === 'NotReadableError' || err.name === 'TrackStartError') {
        errorMsg = 'Camera or microphone is already in use by another application.';
      } else if (err.name === 'OverconstrainedError') {
        // Fallback to simpler constraints
        try {
          const fallbackStream = await navigator.mediaDevices.getUserMedia({
            audio: true,
            video: callType === 'video',
          });
          this.localStream = fallbackStream;
          return fallbackStream;
        } catch (fallbackErr: any) {
          errorMsg = 'Media constraints failed: ' + (fallbackErr.message || fallbackErr.name);
        }
      }
      if (this.onErrorCallback) this.onErrorCallback(errorMsg);
      throw new Error(errorMsg);
    }
  }

  /**
   * Initialize standard RTCPeerConnection and attach tracks
   */
  private createPeerConnection(): RTCPeerConnection {
    if (this.peerConnection) {
      this.peerConnection.close();
      this.peerConnection = null;
    }

    const pc = new RTCPeerConnection(RTC_CONFIG);
    this.peerConnection = pc;
    this.remoteStream = new MediaStream();

    // Attach local media tracks
    if (this.localStream) {
      this.localStream.getTracks().forEach((track) => {
        pc.addTrack(track, this.localStream!);
      });
    }

    // Handle remote tracks
    pc.ontrack = (event) => {
      console.log('WebRTC ontrack received:', event.track.kind);
      if (event.streams && event.streams[0]) {
        this.remoteStream = event.streams[0];
      } else {
        // Fallback: add track to remote stream if stream object not present
        if (!this.remoteStream) this.remoteStream = new MediaStream();
        this.remoteStream.addTrack(event.track);
      }
      if (this.onRemoteStreamCallback && this.remoteStream) {
        this.onRemoteStreamCallback(this.remoteStream);
      }
    };

    // Connection state changes
    pc.onconnectionstatechange = () => {
      console.log('WebRTC peer connection state:', pc.connectionState);
      if (this.onConnectionStateChangeCallback) {
        this.onConnectionStateChangeCallback(pc.connectionState);
      }
      if (pc.connectionState === 'connected') {
        if (this.onCallStatusChangeCallback) {
          this.onCallStatusChangeCallback('active');
        }
      } else if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        // Connection lost
        if (pc.connectionState === 'failed') {
          console.warn('WebRTC connection failed');
        }
      }
    };

    pc.oniceconnectionstatechange = () => {
      console.log('WebRTC ICE connection state:', pc.iceConnectionState);
      if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
        if (this.onCallStatusChangeCallback) {
          this.onCallStatusChangeCallback('active');
        }
      }
    };

    return pc;
  }

  /**
   * Flush queued ICE candidates after remote description is set
   */
  private async flushCandidateQueue() {
    if (!this.peerConnection || !this.peerConnection.remoteDescription) return;
    while (this.candidateQueue.length > 0) {
      const candidateInit = this.candidateQueue.shift();
      if (candidateInit) {
        try {
          await this.peerConnection.addIceCandidate(new RTCIceCandidate(candidateInit));
        } catch (e) {
          console.warn('Error adding queued ICE candidate:', e);
        }
      }
    }
  }

  /**
   * Caller: Create Call, Generate Offer, and Listen for Answer + Callee ICE Candidates
   */
  public async startCall(params: {
    callerId: string;
    callerName: string;
    callerAvatar?: string;
    receiverId: string;
    receiverName?: string;
    receiverAvatar?: string;
    callType: 'video' | 'audio';
    organizationId?: string;
  }): Promise<string> {
    this.isCaller = true;
    this.candidateQueue = [];

    if (!firebaseDb) {
      throw new Error('Call signaling service is not configured.');
    }

    // 1. Acquire media
    await this.getLocalMedia(params.callType);

    // 2. Setup RTCPeerConnection
    const pc = this.createPeerConnection();

    // 3. Prepare Firestore Call Document
    const callDocRef = doc(collection(firebaseDb, 'calls'));
    const callId = callDocRef.id;
    this.currentCallId = callId;

    const callerCandidatesCollection = collection(firebaseDb, 'calls', callId, 'callerCandidates');
    const calleeCandidatesCollection = collection(firebaseDb, 'calls', callId, 'calleeCandidates');

    // 4. Send ICE Candidates to Firestore
    pc.onicecandidate = (event) => {
      if (event.candidate) {
        addDoc(callerCandidatesCollection, event.candidate.toJSON()).catch((err) =>
          console.warn('Error saving caller ICE candidate:', err)
        );
      }
    };

    // 5. Create Offer
    const offerDescription = await pc.createOffer({
      offerToReceiveAudio: true,
      offerToReceiveVideo: params.callType === 'video',
    });
    await pc.setLocalDescription(offerDescription);

    const callData: CallSessionData = {
      callId,
      callerId: params.callerId,
      callerName: params.callerName,
      callerAvatar: params.callerAvatar || '',
      receiverId: params.receiverId,
      receiverName: params.receiverName || '',
      receiverAvatar: params.receiverAvatar || '',
      participants: [params.callerId, params.receiverId],
      callType: params.callType,
      status: 'ringing',
      offer: {
        type: offerDescription.type,
        sdp: offerDescription.sdp || '',
      },
      organizationId: params.organizationId || '',
      createdAt: serverTimestamp(),
    };

    await setDoc(callDocRef, callData);

    // 6. Listen for Remote Answer and Status Changes
    this.callDocUnsub = onSnapshot(callDocRef, async (snapshot) => {
      const data = snapshot.data() as CallSessionData | undefined;
      if (!data) return;

      if (data.status && this.onCallStatusChangeCallback) {
        this.onCallStatusChangeCallback(data.status);
      }

      // Check for answer
      if (data.answer && pc && !pc.currentRemoteDescription) {
        try {
          const answerDesc = new RTCSessionDescription(data.answer as RTCSessionDescriptionInit);
          await pc.setRemoteDescription(answerDesc);
          await this.flushCandidateQueue();
        } catch (err) {
          console.error('Error setting remote description on caller:', err);
        }
      }

      // Terminate if callee rejected or call ended
      if (data.status === 'rejected' || data.status === 'ended') {
        this.teardownCall(false);
      }
    });

    // 7. Listen for Callee ICE Candidates
    this.candidateUnsub = onSnapshot(calleeCandidatesCollection, (snapshot) => {
      snapshot.docChanges().forEach(async (change) => {
        if (change.type === 'added') {
          const candidateData = change.doc.data();
          if (pc.remoteDescription && pc.remoteDescription.type) {
            try {
              await pc.addIceCandidate(new RTCIceCandidate(candidateData));
            } catch (e) {
              console.warn('Error adding callee ICE candidate:', e);
            }
          } else {
            this.candidateQueue.push(candidateData as RTCIceCandidateInit);
          }
        }
      });
    });

    return callId;
  }

  /**
   * Callee: Accept Call, Set Remote Description (Offer), Generate Answer, and Exchange Candidates
   */
  public async answerCall(callId: string, callType: 'video' | 'audio'): Promise<void> {
    this.isCaller = false;
    this.currentCallId = callId;
    this.candidateQueue = [];

    if (!firebaseDb) {
      throw new Error('Call signaling service is not configured.');
    }

    // 1. Acquire media
    await this.getLocalMedia(callType);

    // 2. Setup RTCPeerConnection
    const pc = this.createPeerConnection();

    const callDocRef = doc(firebaseDb, 'calls', callId);
    const callerCandidatesCollection = collection(firebaseDb, 'calls', callId, 'callerCandidates');
    const calleeCandidatesCollection = collection(firebaseDb, 'calls', callId, 'calleeCandidates');

    // 3. Send Callee ICE Candidates
    pc.onicecandidate = (event) => {
      if (event.candidate) {
        addDoc(calleeCandidatesCollection, event.candidate.toJSON()).catch((err) =>
          console.warn('Error saving callee ICE candidate:', err)
        );
      }
    };

    // 4. Fetch Call Offer
    const callSnap = await getDoc(callDocRef);
    if (!callSnap.exists()) {
      throw new Error('Call session not found or already ended.');
    }
    const callData = callSnap.data() as CallSessionData;

    if (!callData.offer) {
      throw new Error('Offer not present in call session.');
    }

    // 5. Set Remote Description (Offer)
    const offerDesc = new RTCSessionDescription(callData.offer as RTCSessionDescriptionInit);
    await pc.setRemoteDescription(offerDesc);

    // 6. Create Answer
    const answerDesc = await pc.createAnswer();
    await pc.setLocalDescription(answerDesc);

    // 7. Update Call Document with Answer and 'connecting' status
    await updateDoc(callDocRef, {
      answer: {
        type: answerDesc.type,
        sdp: answerDesc.sdp || '',
      },
      status: 'connecting',
    });

    // 8. Listen for Caller ICE Candidates
    this.candidateUnsub = onSnapshot(callerCandidatesCollection, (snapshot) => {
      snapshot.docChanges().forEach(async (change) => {
        if (change.type === 'added') {
          const candidateData = change.doc.data();
          if (pc.remoteDescription && pc.remoteDescription.type) {
            try {
              await pc.addIceCandidate(new RTCIceCandidate(candidateData));
            } catch (e) {
              console.warn('Error adding caller ICE candidate:', e);
            }
          } else {
            this.candidateQueue.push(candidateData as RTCIceCandidateInit);
          }
        }
      });
    });

    // Flush any early candidates
    await this.flushCandidateQueue();

    // 9. Listen for status changes (e.g. caller ends call)
    this.callDocUnsub = onSnapshot(callDocRef, (snapshot) => {
      const data = snapshot.data() as CallSessionData | undefined;
      if (!data) return;

      if (data.status && this.onCallStatusChangeCallback) {
        this.onCallStatusChangeCallback(data.status);
      }

      if (data.status === 'ended' || data.status === 'rejected') {
        this.teardownCall(false);
      }
    });
  }

  /**
   * Reject incoming call
   */
  public async rejectCall(callId: string): Promise<void> {
    if (firebaseDb) {
      try {
        const callDocRef = doc(firebaseDb, 'calls', callId);
        await updateDoc(callDocRef, {
          status: 'rejected',
          endedAt: serverTimestamp(),
        });
      } catch (e) {
        console.warn('Error marking call as rejected:', e);
      }
    }
    this.teardownCall(false);
  }

  /**
   * End call gracefully
   */
  public async endCall(): Promise<void> {
    if (this.currentCallId && firebaseDb) {
      try {
        const callDocRef = doc(firebaseDb, 'calls', this.currentCallId);
        await updateDoc(callDocRef, {
          status: 'ended',
          endedAt: serverTimestamp(),
        });
      } catch (e) {
        console.warn('Error marking call as ended:', e);
      }
    }
    this.teardownCall(true);
  }

  /**
   * Release hardware, stop tracks, close RTCPeerConnection, unsubscribe Firestore
   */
  public teardownCall(notify: boolean = true) {
    // 1. Stop all local tracks to release hardware locks
    if (this.localStream) {
      this.localStream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {}
      });
      this.localStream = null;
    }

    // 2. Stop remote tracks
    if (this.remoteStream) {
      this.remoteStream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {}
      });
      this.remoteStream = null;
    }

    // 3. Close Peer Connection
    if (this.peerConnection) {
      try {
        this.peerConnection.close();
      } catch {}
      this.peerConnection = null;
    }

    // 4. Unsubscribe listeners
    if (this.callDocUnsub) {
      this.callDocUnsub();
      this.callDocUnsub = null;
    }
    if (this.candidateUnsub) {
      this.candidateUnsub();
      this.candidateUnsub = null;
    }

    // 5. Teardown conference mesh peers & listeners
    this.teardownMeshState();

    this.candidateQueue = [];
    this.currentCallId = null;

    if (notify && this.onCallStatusChangeCallback) {
      this.onCallStatusChangeCallback('ended');
    }
  }

  /**
   * Release only RTCPeerConnections and listeners without dropping local hardware stream.
   * Used when upgrading an active 1-on-1 call to a multi-party conference room.
   */
  public teardownCallConnectionsOnly() {
    if (this.remoteStream) {
      this.remoteStream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {}
      });
      this.remoteStream = null;
    }
    if (this.peerConnection) {
      try {
        this.peerConnection.close();
      } catch {}
      this.peerConnection = null;
    }
    if (this.callDocUnsub) {
      this.callDocUnsub();
      this.callDocUnsub = null;
    }
    if (this.candidateUnsub) {
      this.candidateUnsub();
      this.candidateUnsub = null;
    }
    this.candidateQueue = [];
    this.currentCallId = null;
    this.teardownMeshState();
  }

  private teardownMeshState() {
    if (this.meshRoomUnsub) {
      this.meshRoomUnsub();
      this.meshRoomUnsub = null;
    }
    if (this.meshSignalsUnsub) {
      this.meshSignalsUnsub();
      this.meshSignalsUnsub = null;
    }
    this.meshPeers.forEach((pc) => {
      try {
        pc.close();
      } catch {}
    });
    this.meshStreams.forEach((stream) => {
      stream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {}
      });
    });
    this.meshPeers.clear();
    this.meshStreams.clear();
    this.meshCandidateQueues.clear();
    this.meshProcessedSignals.clear();
    this.meshNegotiatedOfferPeers.clear();
    this.currentRoomId = null;
    this.localMeshUid = null;
  }

  private cleanupSingleMeshPeer(remoteUid: string) {
    const pc = this.meshPeers.get(remoteUid);
    if (pc) {
      try {
        pc.close();
      } catch {}
      this.meshPeers.delete(remoteUid);
    }
    const stream = this.meshStreams.get(remoteUid);
    if (stream) {
      stream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {}
      });
      this.meshStreams.delete(remoteUid);
    }
    this.meshCandidateQueues.delete(remoteUid);
    this.meshNegotiatedOfferPeers.delete(remoteUid);
  }

  private ensureMeshPeerConnection(roomId: string, myUid: string, remoteUid: string): RTCPeerConnection {
    const existing = this.meshPeers.get(remoteUid);
    if (existing) return existing;

    const pc = new RTCPeerConnection(RTC_CONFIG);
    const remoteStream = new MediaStream();
    this.meshPeers.set(remoteUid, pc);
    this.meshStreams.set(remoteUid, remoteStream);

    if (this.localStream) {
      this.localStream.getTracks().forEach((track) => {
        pc.addTrack(track, this.localStream!);
      });
    }

    pc.ontrack = (event) => {
      const targetStream = this.meshStreams.get(remoteUid) || remoteStream;
      event.streams[0]?.getTracks().forEach((track) => {
        if (!targetStream.getTracks().some((t) => t.id === track.id)) {
          targetStream.addTrack(track);
        }
      });
      this.meshStreams.set(remoteUid, targetStream);
      this.onConferenceRemoteStreamCallback?.(remoteUid, targetStream);
    };

    pc.onicecandidate = (event) => {
      if (event.candidate && firebaseDb) {
        const signalsCol = collection(firebaseDb, 'conferenceCalls', roomId, 'signals');
        addDoc(signalsCol, {
          fromUid: myUid,
          toUid: remoteUid,
          type: 'candidate',
          candidate: event.candidate.candidate,
          sdpMid: event.candidate.sdpMid ?? null,
          sdpMLineIndex: event.candidate.sdpMLineIndex ?? null,
          usernameFragment: event.candidate.usernameFragment ?? null,
          createdAt: serverTimestamp(),
        }).catch((err) => {
          console.warn('[WebRTC Mesh] Failed to send ICE candidate:', err);
        });
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        this.onConnectionStateChangeCallback?.('connected');
      } else if (pc.connectionState === 'failed') {
        this.onErrorCallback?.(`Connection unstable with a participant`);
      }
    };

    return pc;
  }

  private async flushMeshCandidateQueue(remoteUid: string, pc: RTCPeerConnection) {
    const queued = this.meshCandidateQueues.get(remoteUid) || [];
    if (queued.length === 0) return;
    for (const c of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(c));
      } catch (err) {
        console.warn('[WebRTC Mesh] Error adding queued ICE candidate:', err);
      }
    }
    this.meshCandidateQueues.set(remoteUid, []);
  }

  private attachConferenceListeners(roomId: string, myUid: string) {
    if (!firebaseDb) return;
    const roomDocRef = doc(firebaseDb, 'conferenceCalls', roomId);
    const signalsCol = collection(firebaseDb, 'conferenceCalls', roomId, 'signals');

    this.meshRoomUnsub = onSnapshot(roomDocRef, async (snapshot) => {
      if (!snapshot.exists()) {
        this.teardownCall(false);
        this.onConferenceEndedCallback?.();
        return;
      }
      const data = snapshot.data() as ConferenceRoomData;
      const room: ConferenceRoomData = { ...data, roomId };

      if (data.status === 'ended') {
        this.teardownCall(false);
        this.onConferenceEndedCallback?.();
        return;
      }

      const activeSet = new Set((data.activeUids || []).map(String));

      // Connect to all active peers other than self; deterministic lexicographical UID breaks offer glare
      for (const remoteUid of activeSet) {
        if (remoteUid === myUid) continue;
        const pc = this.ensureMeshPeerConnection(roomId, myUid, remoteUid);

        if (myUid < remoteUid && !this.meshNegotiatedOfferPeers.has(remoteUid)) {
          this.meshNegotiatedOfferPeers.add(remoteUid);
          try {
            const offer = await pc.createOffer({
              offerToReceiveAudio: true,
              offerToReceiveVideo: data.callType === 'video',
            });
            await pc.setLocalDescription(offer);
            await addDoc(signalsCol, {
              fromUid: myUid,
              toUid: remoteUid,
              type: 'offer',
              sdp: offer.sdp || '',
              createdAt: serverTimestamp(),
            });
          } catch (err) {
            console.error('[WebRTC Mesh] Offer creation failed:', err);
            this.meshNegotiatedOfferPeers.delete(remoteUid);
          }
        }
      }

      // Prune peers who left the conference room
      for (const existingUid of Array.from(this.meshPeers.keys())) {
        if (!activeSet.has(existingUid)) {
          this.cleanupSingleMeshPeer(existingUid);
        }
      }

      this.onConferenceUpdateCallback?.(room, this.meshStreams);
    });

    const incomingSignalsQuery = query(signalsCol, where('toUid', '==', myUid));
    this.meshSignalsUnsub = onSnapshot(incomingSignalsQuery, (snapshot) => {
      snapshot.docChanges().forEach(async (change) => {
        if (change.type !== 'added') return;
        const sigId = change.doc.id;
        if (this.meshProcessedSignals.has(sigId)) return;
        this.meshProcessedSignals.add(sigId);

        const sig = change.doc.data() as any;
        const fromUid = String(sig.fromUid || '');
        if (!fromUid || fromUid === myUid) return;

        try {
          if (sig.type === 'offer' && sig.sdp) {
            const pc = this.ensureMeshPeerConnection(roomId, myUid, fromUid);
            if (!pc.currentRemoteDescription) {
              await pc.setRemoteDescription(new RTCSessionDescription({ type: 'offer', sdp: sig.sdp }));
              await this.flushMeshCandidateQueue(fromUid, pc);
              const answer = await pc.createAnswer();
              await pc.setLocalDescription(answer);
              await addDoc(signalsCol, {
                fromUid: myUid,
                toUid: fromUid,
                type: 'answer',
                sdp: answer.sdp || '',
                createdAt: serverTimestamp(),
              });
            }
          } else if (sig.type === 'answer' && sig.sdp) {
            const pc = this.meshPeers.get(fromUid);
            if (pc && !pc.currentRemoteDescription) {
              await pc.setRemoteDescription(new RTCSessionDescription({ type: 'answer', sdp: sig.sdp }));
              await this.flushMeshCandidateQueue(fromUid, pc);
            }
          } else if (sig.type === 'candidate' && sig.candidate) {
            const candInit: RTCIceCandidateInit = {
              candidate: sig.candidate,
              sdpMid: sig.sdpMid ?? null,
              sdpMLineIndex: sig.sdpMLineIndex ?? null,
            };
            const pc = this.meshPeers.get(fromUid);
            if (pc && pc.remoteDescription) {
              await pc.addIceCandidate(new RTCIceCandidate(candInit));
            } else {
              const queue = this.meshCandidateQueues.get(fromUid) || [];
              queue.push(candInit);
              this.meshCandidateQueues.set(fromUid, queue);
            }
          }
        } catch (err) {
          console.warn('[WebRTC Mesh] Signal handling warning:', err);
        }
      });
    });
  }

  /**
   * Start a new multi-party WebRTC conference room
   */
  public async startConferenceRoom(params: {
    roomId: string;
    hostId: string;
    hostName: string;
    hostAvatar?: string;
    organizationId: string;
    invitedParticipants: ConferenceParticipantProfile[];
    callType: 'video' | 'audio';
    title?: string;
    reuseLocalStream?: boolean;
    upgradedFromCallId?: string;
  }): Promise<MediaStream> {
    if (!firebaseDb) {
      throw new Error('Firebase Firestore is not configured for live calling');
    }

    const existingStream = params.reuseLocalStream ? this.localStream : null;
    if (params.reuseLocalStream) {
      this.teardownCallConnectionsOnly();
    } else {
      this.teardownCall(false);
    }

    this.localStream = existingStream || (await this.getLocalMedia(params.callType));
    this.currentRoomId = params.roomId;
    this.localMeshUid = params.hostId;

    const invitedMap = new Map<string, ConferenceParticipantProfile>();
    invitedMap.set(params.hostId, {
      uid: params.hostId,
      name: params.hostName,
      avatar: params.hostAvatar,
    });
    for (const p of params.invitedParticipants) {
      if (p.uid && !invitedMap.has(p.uid) && invitedMap.size < 8) {
        invitedMap.set(p.uid, {
          uid: p.uid,
          name: p.name,
          avatar: p.avatar,
          role: p.role,
        });
      }
    }

    const invitedUids = Array.from(invitedMap.keys());
    const participantProfiles: Record<string, ConferenceParticipantProfile> = {};
    invitedMap.forEach((profile, uid) => {
      participantProfiles[uid] = profile;
    });

    const roomDocRef = doc(firebaseDb, 'conferenceCalls', params.roomId);
    await setDoc(roomDocRef, {
      roomId: params.roomId,
      organizationId: params.organizationId,
      hostId: params.hostId,
      hostName: params.hostName,
      hostAvatar: params.hostAvatar || null,
      title: params.title || null,
      callType: params.callType,
      status: 'active',
      invitedUids,
      activeUids: [params.hostId],
      declinedUids: [],
      participantProfiles,
      ...(params.upgradedFromCallId ? { upgradedFromCallId: params.upgradedFromCallId } : {}),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    this.attachConferenceListeners(params.roomId, params.hostId);
    return this.localStream;
  }

  /**
   * Join an existing multi-party conference room
   */
  public async joinConferenceRoom(
    roomId: string,
    myProfile: ConferenceParticipantProfile,
    reuseLocalStream: boolean = false
  ): Promise<{ localStream: MediaStream; room: ConferenceRoomData }> {
    if (!firebaseDb) {
      throw new Error('Firebase Firestore is not configured for live calling');
    }

    const roomDocRef = doc(firebaseDb, 'conferenceCalls', roomId);
    const snap = await getDoc(roomDocRef);
    if (!snap.exists()) {
      throw new Error('Conference call no longer exists');
    }
    const roomData = snap.data() as ConferenceRoomData;
    if (roomData.status === 'ended') {
      throw new Error('Conference call has already ended');
    }

    const existingStream = reuseLocalStream ? this.localStream : null;
    if (reuseLocalStream) {
      this.teardownCallConnectionsOnly();
    } else {
      this.teardownCall(false);
    }

    this.localStream = existingStream || (await this.getLocalMedia(roomData.callType || 'video'));
    this.currentRoomId = roomId;
    this.localMeshUid = myProfile.uid;

    const updatedProfiles = {
      ...(roomData.participantProfiles || {}),
      [myProfile.uid]: myProfile,
    };

    await updateDoc(roomDocRef, {
      activeUids: arrayUnion(myProfile.uid),
      participantProfiles: updatedProfiles,
      updatedAt: serverTimestamp(),
    });

    this.attachConferenceListeners(roomId, myProfile.uid);
    return {
      localStream: this.localStream,
      room: {
        ...roomData,
        roomId,
        activeUids: Array.from(new Set([...(roomData.activeUids || []), myProfile.uid])),
        participantProfiles: updatedProfiles,
      },
    };
  }

  /**
   * Invite additional organization members to an active conference room (max 8 total)
   */
  public async inviteToConferenceRoom(roomId: string, newParticipants: ConferenceParticipantProfile[]): Promise<void> {
    if (!firebaseDb) return;
    const roomDocRef = doc(firebaseDb, 'conferenceCalls', roomId);
    const snap = await getDoc(roomDocRef);
    if (!snap.exists()) return;

    const data = snap.data() as ConferenceRoomData;
    if (data.status === 'ended') return;

    const currentInvited = new Set((data.invitedUids || []).map(String));
    const mergedProfiles: Record<string, ConferenceParticipantProfile> = {
      ...(data.participantProfiles || {}),
    };

    for (const p of newParticipants) {
      if (currentInvited.size >= 8) break;
      if (p.uid && !currentInvited.has(p.uid)) {
        currentInvited.add(p.uid);
      }
      if (p.uid) {
        mergedProfiles[p.uid] = {
          uid: p.uid,
          name: p.name,
          avatar: p.avatar,
          role: p.role,
        };
      }
    }

    await updateDoc(roomDocRef, {
      invitedUids: Array.from(currentInvited),
      participantProfiles: mergedProfiles,
      updatedAt: serverTimestamp(),
    });
  }

  /**
   * Decline a conference room invitation
   */
  public async declineConferenceRoom(roomId: string, myUid: string): Promise<void> {
    if (!firebaseDb) return;
    try {
      const roomDocRef = doc(firebaseDb, 'conferenceCalls', roomId);
      await updateDoc(roomDocRef, {
        declinedUids: arrayUnion(myUid),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      console.warn('Error declining conference invite:', err);
    }
  }

  /**
   * Leave an active conference room (ends the room if no active participants remain)
   */
  public async leaveConferenceRoom(): Promise<void> {
    const roomId = this.currentRoomId;
    const myUid = this.localMeshUid;
    if (roomId && myUid && firebaseDb) {
      try {
        const roomDocRef = doc(firebaseDb, 'conferenceCalls', roomId);
        const snap = await getDoc(roomDocRef);
        if (snap.exists()) {
          const data = snap.data() as ConferenceRoomData;
          const remaining = (data.activeUids || []).map(String).filter((id) => id !== myUid);
          if (remaining.length === 0) {
            await updateDoc(roomDocRef, {
              activeUids: [],
              status: 'ended',
              endedAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          } else {
            await updateDoc(roomDocRef, {
              activeUids: remaining,
              updatedAt: serverTimestamp(),
            });
          }
        }
      } catch (err) {
        console.warn('Error leaving conference room:', err);
      }
    }
    this.teardownCall(true);
  }

  /**
   * Toggle Audio Mute
   */
  public toggleMute(muted: boolean): boolean {
    if (!this.localStream) return false;
    const audioTracks = this.localStream.getAudioTracks();
    audioTracks.forEach((t) => {
      t.enabled = !muted;
    });
    return muted;
  }

  /**
   * Toggle Video On / Off
   */
  public toggleVideo(videoOff: boolean): boolean {
    if (!this.localStream) return false;
    const videoTracks = this.localStream.getVideoTracks();
    videoTracks.forEach((t) => {
      t.enabled = !videoOff;
    });
    return videoOff;
  }

  public getLocalStream(): MediaStream | null {
    return this.localStream;
  }

  public getRemoteStream(): MediaStream | null {
    return this.remoteStream;
  }
}

// Global Singleton Instance
export const webrtcService = new WebRTCService();
