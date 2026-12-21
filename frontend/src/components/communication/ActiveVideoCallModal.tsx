import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Mic,
  MicOff,
  Video,
  VideoOff,
  PhoneOff,
  Maximize2,
  Minimize2,
  AlertCircle,
  Volume2,
  Volume1,
  VolumeX,
  UserPlus,
  Users,
} from 'lucide-react';
import { useCallStore, ConferenceParticipantState } from '../../store/useCallStore';
import { useUIStore } from '../../store/useUIStore';
import { useAuthStore } from '../../store/useAuthStore';
import { ConferenceCallPickerModal } from './ConferenceCallPickerModal';

interface RemotePeerTileProps {
  participant: ConferenceParticipantState;
  stream?: MediaStream;
  isVideoCall: boolean;
  isSpeakerMuted: boolean;
  volume: number;
}

const RemotePeerTile: React.FC<RemotePeerTileProps> = ({
  participant,
  stream,
  isVideoCall,
  isSpeakerMuted,
  volume,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (videoRef.current && stream) {
      videoRef.current.srcObject = stream;
      videoRef.current.muted = isSpeakerMuted;
      videoRef.current.volume = isSpeakerMuted ? 0 : volume;
      videoRef.current.play().catch((err) => {
        console.warn('Conference peer media playback warning:', err);
      });
    }
  }, [stream, isSpeakerMuted, volume]);

  const hasVideo =
    isVideoCall &&
    Boolean(
      stream &&
        stream.getVideoTracks().length > 0 &&
        stream.getVideoTracks().some((t) => t.enabled && t.readyState === 'live')
    );

  return (
    <div className="relative rounded-2xl overflow-hidden bg-[#141418] border border-[#29292D] flex items-center justify-center min-h-[160px] sm:min-h-[200px] h-full w-full shadow-lg">
      <video
        ref={videoRef}
        autoPlay
        playsInline
        className={`w-full h-full object-cover transition-opacity duration-300 ${
          hasVideo && participant.state === 'connected'
            ? 'opacity-100'
            : 'opacity-0 absolute pointer-events-none'
        }`}
      />

      {(!hasVideo || participant.state !== 'connected') && (
        <div className="flex flex-col items-center justify-center p-4 text-center select-none">
          <div className="relative mb-3">
            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-full overflow-hidden ring-2 ring-blue-500/40 bg-slate-800 flex items-center justify-center">
              {participant.avatar ? (
                <img
                  src={participant.avatar}
                  alt={participant.name}
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="text-xl sm:text-2xl font-bold text-blue-400">
                  {participant.name?.charAt(0)?.toUpperCase() || 'U'}
                </span>
              )}
            </div>
            {participant.state === 'invited' && (
              <span className="absolute -inset-1.5 rounded-full ring-2 ring-amber-400/50 animate-ping opacity-50" />
            )}
          </div>
          <p className="text-sm font-bold text-white truncate max-w-[180px]">
            {participant.name}
          </p>
          <span
            className={`mt-1 text-[11px] font-semibold px-2 py-0.5 rounded-full ${
              participant.state === 'connected'
                ? 'bg-emerald-500/15 text-emerald-400'
                : participant.state === 'declined'
                  ? 'bg-rose-500/15 text-rose-400'
                  : 'bg-amber-500/15 text-amber-400'
            }`}
          >
            {participant.state === 'connected'
              ? isVideoCall
                ? 'Camera off'
                : 'Audio connected'
              : participant.state === 'declined'
                ? 'Declined'
                : 'Ringing...'}
          </span>
        </div>
      )}

      {/* Participant Name Tag Overlay */}
      <div className="absolute bottom-2.5 left-2.5 px-2.5 py-1 rounded-lg bg-black/65 backdrop-blur-md border border-white/10 flex items-center gap-1.5 text-[11px] font-semibold text-white">
        <span
          className={`w-1.5 h-1.5 rounded-full ${
            participant.state === 'connected'
              ? 'bg-emerald-400'
              : participant.state === 'declined'
                ? 'bg-rose-400'
                : 'bg-amber-400 animate-pulse'
          }`}
        />
        <span className="truncate max-w-[140px]">{participant.name}</span>
      </div>
    </div>
  );
};

export const ActiveVideoCallModal: React.FC = () => {
  const activeCall = useCallStore((s) => s.activeCall);
  const localStream = useCallStore((s) => s.localStream);
  const remoteStream = useCallStore((s) => s.remoteStream);
  const remoteStreams = useCallStore((s) => s.remoteStreams);
  const isMuted = useCallStore((s) => s.isMuted);
  const isVideoOff = useCallStore((s) => s.isVideoOff);
  const toggleMute = useCallStore((s) => s.toggleMute);
  const toggleVideo = useCallStore((s) => s.toggleVideo);
  const inviteToActiveCall = useCallStore((s) => s.inviteToActiveCall);
  const endCall = useCallStore((s) => s.endCall);
  const dismissError = useCallStore((s) => s.dismissError);
  const authUser = useAuthStore((s) => s.user);

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [pipPosition, setPipPosition] = useState<'bottom-right' | 'bottom-left' | 'top-right' | 'top-left'>('bottom-right');
  const [isSpeakerMuted, setIsSpeakerMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [showVolumeSlider, setShowVolumeSlider] = useState(false);
  const [isAddParticipantOpen, setIsAddParticipantOpen] = useState(false);

  // Attach local media stream to local video element
  useEffect(() => {
    if (localVideoRef.current && localStream) {
      localVideoRef.current.srcObject = localStream;
      localVideoRef.current.play().catch((err) => {
        console.warn('Local video playback auto-play error:', err);
      });
    }
  }, [localStream, isVideoOff]);

  // Attach remote media stream to remote video element and bind volume / mute
  useEffect(() => {
    if (remoteVideoRef.current && remoteStream) {
      remoteVideoRef.current.srcObject = remoteStream;
      remoteVideoRef.current.muted = isSpeakerMuted;
      remoteVideoRef.current.volume = isSpeakerMuted ? 0 : volume;
      remoteVideoRef.current.play().catch((err) => {
        console.warn('Remote video playback auto-play error:', err);
      });
    }
  }, [remoteStream, isSpeakerMuted, volume]);

  const toggleSpeaker = () => {
    const nextMuted = !isSpeakerMuted;
    setIsSpeakerMuted(nextMuted);
    if (remoteVideoRef.current) {
      remoteVideoRef.current.muted = nextMuted;
      if (!nextMuted && volume === 0) {
        setVolume(1);
        remoteVideoRef.current.volume = 1;
      }
    }
    useUIStore.getState().showToast(nextMuted ? 'Speaker muted' : 'Speaker unmuted', 'info');
  };

  const handleVolumeChange = (newVol: number) => {
    setVolume(newVol);
    if (remoteVideoRef.current) {
      remoteVideoRef.current.volume = newVol;
      remoteVideoRef.current.muted = newVol === 0;
    }
    if (newVol > 0 && isSpeakerMuted) {
      setIsSpeakerMuted(false);
    } else if (newVol === 0) {
      setIsSpeakerMuted(true);
    }
  };

  if (!activeCall) return null;

  const isVideoCall = activeCall.callType === 'video';
  const isConference = Boolean(activeCall.isConference);
  const myUid = String((authUser as any)?.firebaseUid || authUser?.uid || authUser?.id || '');
  const otherPersonName = isConference
    ? activeCall.title || 'Conference Call'
    : activeCall.role === 'caller'
      ? activeCall.receiverName
      : activeCall.callerName;
  const otherPersonAvatar =
    activeCall.role === 'caller' ? activeCall.receiverAvatar : activeCall.callerAvatar;

  const remoteParticipants: ConferenceParticipantState[] = isConference
    ? Object.values(activeCall.participants || {}).filter((p) => p.uid !== myUid)
    : [];
  const connectedCount = isConference
    ? (activeCall.activeUids?.length || 1)
    : activeCall.status === 'connected'
      ? 2
      : 1;
  const existingInvitedUids = isConference
    ? activeCall.invitedUids || [myUid]
    : [activeCall.callerId, activeCall.receiverId].filter(Boolean);
  const canInviteToCall = !isConference || activeCall.callerId === myUid;
  const remainingConferenceSlots = canInviteToCall ? Math.max(0, 8 - existingInvitedUids.length) : 0;

  // Real connection status
  const isRinging = activeCall.status === 'ringing';
  const isConnecting = activeCall.status === 'connecting';
  const isConnected = activeCall.status === 'connected';

  // Format call duration strictly from activeCall.duration (which only increments when connected)
  const formatDuration = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const hasRemoteVideo =
    isVideoCall &&
    Boolean(
      remoteStream &&
      remoteStream.getVideoTracks().length > 0 &&
      remoteStream.getVideoTracks().some((t) => t.enabled && t.readyState === 'live')
    );

  const hasLocalVideo =
    isVideoCall &&
    !isVideoOff &&
    Boolean(
      localStream &&
      localStream.getVideoTracks().length > 0 &&
      localStream.getVideoTracks().some((t) => t.enabled)
    );

  const toggleFullscreen = () => {
    setIsFullscreen(!isFullscreen);
  };

  const pipPosClasses = {
    'bottom-right': 'bottom-20 right-4 sm:bottom-24 sm:right-6',
    'bottom-left': 'bottom-20 left-4 sm:bottom-24 sm:left-6',
    'top-right': 'top-20 right-4 sm:top-24 sm:right-6',
    'top-left': 'top-20 left-4 sm:top-24 sm:left-6',
  }[pipPosition];

  const cyclePipPosition = () => {
    const positions: Array<'bottom-right' | 'bottom-left' | 'top-right' | 'top-left'> = [
      'bottom-right',
      'bottom-left',
      'top-left',
      'top-right',
    ];
    const currentIndex = positions.indexOf(pipPosition);
    setPipPosition(positions[(currentIndex + 1) % positions.length]);
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[99990] flex items-center justify-center p-0 sm:p-4 md:p-6 bg-black/90 backdrop-blur-xl select-none">
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.95 }}
          transition={{ duration: 0.2 }}
          className={`relative flex flex-col bg-[#111113] overflow-hidden shadow-2xl border border-[#29292D] ${
            isFullscreen
              ? 'w-full h-full rounded-none'
              : 'w-full max-w-5xl h-[100dvh] sm:h-[88vh] max-h-[850px] sm:rounded-3xl'
          }`}
        >
          {/* Top Bar Header */}
          <div className="absolute top-0 left-0 right-0 z-30 p-4 sm:p-5 flex items-center justify-between bg-gradient-to-b from-black/80 via-black/40 to-transparent">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-full bg-slate-800 border border-slate-700 overflow-hidden flex items-center justify-center shrink-0">
                {isConference ? (
                  <Users className="w-5 h-5 text-blue-400" />
                ) : otherPersonAvatar ? (
                  <img
                    src={otherPersonAvatar}
                    alt={otherPersonName}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span className="font-bold text-blue-400">
                    {otherPersonName?.charAt(0)?.toUpperCase() || 'U'}
                  </span>
                )}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm sm:text-base font-bold text-white leading-tight truncate">
                    {otherPersonName}
                  </h3>
                  {isConference && (
                    <span className="px-2 py-0.5 rounded-full bg-blue-500/20 border border-blue-500/30 text-[10px] font-bold text-blue-300 shrink-0">
                      {connectedCount}/{existingInvitedUids.length} in call
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 mt-0.5">
                  {isRinging && (
                    <span className="text-xs text-amber-400 font-medium flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-amber-400 animate-ping" />
                      {isConference ? 'Calling participants...' : 'Ringing...'}
                    </span>
                  )}
                  {isConnecting && (
                    <span className="text-xs text-blue-400 font-medium flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-blue-400 animate-pulse" />
                      {isConference ? 'Joining conference...' : 'Connecting WebRTC stream...'}
                    </span>
                  )}
                  {isConnected && (
                    <span className="text-xs text-emerald-400 font-medium flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                      Connected • {formatDuration(activeCall.duration)}
                    </span>
                  )}
                  {activeCall.status === 'ended' && (
                    <span className="text-xs text-slate-400">Call Ended</span>
                  )}
                  {activeCall.status === 'rejected' && (
                    <span className="text-xs text-rose-400">Call Declined</span>
                  )}
                </div>
              </div>
            </div>

            {/* Top Right Controls */}
            <div className="flex items-center gap-2 shrink-0">
              {remainingConferenceSlots > 0 && activeCall.status !== 'ended' && activeCall.status !== 'rejected' && (
                <button
                  type="button"
                  onClick={() => setIsAddParticipantOpen(true)}
                  aria-label="Add Person to Conference"
                  className="min-h-[44px] sm:min-h-9 px-3 py-2 rounded-xl bg-blue-600/90 hover:bg-blue-500 text-white transition-colors cursor-pointer border border-blue-400/40 backdrop-blur-md flex items-center gap-1.5 text-xs font-bold shadow-md"
                  title="Add teammate to conference call"
                >
                  <UserPlus className="w-4 h-4" />
                  <span className="hidden sm:inline">Add Person</span>
                </button>
              )}
              <button
                type="button"
                onClick={toggleSpeaker}
                aria-label={isSpeakerMuted ? 'Unmute Speaker' : 'Mute Speaker'}
                className="min-w-[44px] min-h-[44px] sm:min-w-9 sm:min-h-9 p-2 rounded-xl bg-[#202024]/90 hover:bg-[#252529] text-[#A1A1AA] hover:text-[#F5F5F5] transition-colors cursor-pointer border border-[#29292D] backdrop-blur-md flex items-center justify-center"
                title={isSpeakerMuted ? 'Unmute Speaker (Sound Off)' : 'Mute Speaker (Sound On)'}
              >
                {isSpeakerMuted || volume === 0 ? (
                  <VolumeX className="w-4 h-4 text-[#F87171]" />
                ) : (
                  <Volume2 className="w-4 h-4 text-[#34D399]" />
                )}
              </button>
              <button
                type="button"
                onClick={toggleFullscreen}
                aria-label={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
                className="min-w-[44px] min-h-[44px] sm:min-w-9 sm:min-h-9 p-2 rounded-xl bg-[#202024]/90 hover:bg-[#252529] text-[#A1A1AA] hover:text-[#F5F5F5] transition-colors cursor-pointer border border-[#29292D] backdrop-blur-md flex items-center justify-center"
                title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
              >
                {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* MAIN VIEWPORT: CONFERENCE GRID OR 1-ON-1 PARTICIPANT */}
          {isConference ? (
            <div className="relative flex-1 w-full h-full bg-[#0A0A0B] pt-20 pb-24 px-3 sm:px-5 overflow-y-auto flex items-center justify-center">
              <div
                className={`w-full h-full max-h-full grid gap-3 ${
                  remoteParticipants.length + 1 <= 2
                    ? 'grid-cols-1 sm:grid-cols-2'
                    : remoteParticipants.length + 1 <= 4
                      ? 'grid-cols-2'
                      : 'grid-cols-2 lg:grid-cols-3'
                }`}
              >
                {/* Local User Tile */}
                <div className="relative rounded-2xl overflow-hidden bg-[#141418] border-2 border-blue-500/40 flex items-center justify-center min-h-[160px] sm:min-h-[200px] h-full w-full shadow-lg">
                  <video
                    ref={localVideoRef}
                    autoPlay
                    playsInline
                    muted
                    className={`w-full h-full object-cover -scale-x-100 transition-opacity duration-300 ${
                      hasLocalVideo ? 'opacity-100' : 'opacity-0 absolute pointer-events-none'
                    }`}
                  />
                  {!hasLocalVideo && (
                    <div className="flex flex-col items-center justify-center p-4 text-center">
                      <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-full overflow-hidden ring-2 ring-blue-500/40 bg-slate-800 flex items-center justify-center mb-3">
                        {authUser?.profilePhoto ? (
                          <img
                            src={authUser.profilePhoto}
                            alt={authUser.name || 'You'}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <span className="text-xl sm:text-2xl font-bold text-blue-400">
                            {(authUser?.name || 'Y').charAt(0).toUpperCase()}
                          </span>
                        )}
                      </div>
                      <p className="text-sm font-bold text-white">You</p>
                      <span className="mt-1 text-[11px] font-semibold text-slate-400">
                        {isVideoCall ? 'Camera Off' : 'Microphone Active'}
                      </span>
                    </div>
                  )}
                  <div className="absolute bottom-2.5 left-2.5 px-2.5 py-1 rounded-lg bg-black/65 backdrop-blur-md border border-white/10 text-[11px] font-semibold text-white">
                    You {isMuted && '• Muted'}
                  </div>
                </div>

                {/* Remote Participant Tiles */}
                {remoteParticipants.map((participant) => (
                  <RemotePeerTile
                    key={participant.uid}
                    participant={participant}
                    stream={remoteStreams[participant.uid]}
                    isVideoCall={isVideoCall}
                    isSpeakerMuted={isSpeakerMuted}
                    volume={volume}
                  />
                ))}
              </div>
            </div>
          ) : (
            <div className="relative flex-1 w-full h-full bg-[#0A0A0B] flex items-center justify-center overflow-hidden">
              {/* Live Remote Video Feed */}
              <video
                ref={remoteVideoRef}
                autoPlay
                playsInline
                className={`w-full h-full object-cover transition-opacity duration-300 ${
                  hasRemoteVideo && isConnected ? 'opacity-100' : 'opacity-0 absolute pointer-events-none'
                }`}
              />

              {/* Remote Avatar Fallback (Shown when camera is off, call is audio-only, or stream is connecting) */}
              {(!hasRemoteVideo || !isConnected) && (
                <div className="flex flex-col items-center justify-center p-6 text-center select-none">
                  <div className="relative mb-6">
                    <div className="w-28 h-28 sm:w-36 sm:h-36 rounded-full overflow-hidden ring-4 ring-blue-500/30 shadow-[0_0_60px_rgba(59,130,246,0.35)] bg-slate-800 flex items-center justify-center">
                      {otherPersonAvatar ? (
                        <img
                          src={otherPersonAvatar}
                          alt={otherPersonName}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <span className="text-4xl font-bold text-blue-400">
                          {otherPersonName?.charAt(0)?.toUpperCase() || 'U'}
                        </span>
                      )}
                    </div>

                    {/* Pulsing rings when ringing or connecting */}
                    {(isRinging || isConnecting) && (
                      <>
                        <span className="absolute -inset-3 rounded-full ring-2 ring-blue-400/50 animate-ping opacity-50" />
                        <span className="absolute -inset-6 rounded-full ring-2 ring-indigo-400/30 animate-pulse" />
                      </>
                    )}
                  </div>

                  <h2 className="text-xl sm:text-2xl font-bold text-white">{otherPersonName}</h2>
                  <p className="text-sm text-slate-400 mt-1 max-w-sm">
                    {isRinging && 'Waiting for participant to answer...'}
                    {isConnecting && 'Establishing direct peer-to-peer media stream...'}
                    {isConnected && !isVideoCall && 'Audio Call in progress'}
                    {isConnected && isVideoCall && 'Participant camera is turned off'}
                  </p>
                </div>
              )}

              {/* PICTURE-IN-PICTURE (PiP): LOCAL WEBCAM FEED */}
              {isVideoCall && (
                <div
                  onClick={cyclePipPosition}
                  title="Click to reposition camera preview"
                  className={`absolute z-30 ${pipPosClasses} w-32 h-44 sm:w-44 sm:h-60 rounded-2xl overflow-hidden border-2 border-blue-500/50 shadow-[0_10px_35px_rgba(0,0,0,0.7)] bg-slate-900 cursor-pointer transition-all duration-300 hover:scale-105 group`}
                >
                  {/* Mirrored Local Video Feed */}
                  <video
                    ref={localVideoRef}
                    autoPlay
                    playsInline
                    muted
                    className={`w-full h-full object-cover -scale-x-100 transition-opacity duration-300 ${
                      hasLocalVideo ? 'opacity-100' : 'opacity-0 absolute pointer-events-none'
                    }`}
                  />

                  {/* Local Camera Off / Placeholder */}
                  {!hasLocalVideo && (
                    <div className="w-full h-full flex flex-col items-center justify-center p-3 text-center bg-slate-800 text-slate-400">
                      <VideoOff className="w-6 h-6 text-slate-500 mb-1" />
                      <span className="text-[11px] font-semibold text-slate-400">Camera Off</span>
                    </div>
                  )}

                  {/* PiP Badge */}
                  <div className="absolute top-2 left-2 px-1.5 py-0.5 rounded bg-black/60 backdrop-blur-sm text-[9px] font-semibold text-white">
                    You {isMuted && '• Muted'}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* HARDWARE PERMISSION / ERROR BANNER */}
          {activeCall.errorMessage && (
            <div className="absolute top-18 left-4 right-4 z-40 p-3 rounded-xl bg-rose-900/90 border border-rose-500/60 text-white flex items-center justify-between text-xs sm:text-sm shadow-xl backdrop-blur-md">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-5 h-5 text-rose-300 shrink-0" />
                <span>{activeCall.errorMessage}</span>
              </div>
              <button
                onClick={dismissError}
                className="px-2 py-1 rounded bg-rose-800 hover:bg-rose-700 text-white font-bold text-xs cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* BOTTOM FLOATING CONTROL DOCK */}
          <div className="absolute bottom-0 left-0 right-0 z-30 p-4 sm:p-6 bg-gradient-to-t from-black/90 via-black/50 to-transparent flex items-center justify-center">
            <div className="flex items-center gap-4 sm:gap-6 px-6 py-3 rounded-full bg-slate-900/90 border border-slate-700/60 shadow-2xl backdrop-blur-xl">
              {/* Microphone Mute Toggle */}
              <button
                onClick={toggleMute}
                className={`w-12 h-12 rounded-full flex items-center justify-center transition-all duration-200 cursor-pointer shadow-md active:scale-95 ${
                  isMuted
                    ? 'bg-rose-500 hover:bg-rose-600 text-white ring-4 ring-rose-500/30'
                    : 'bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white border border-slate-700'
                }`}
                title={isMuted ? 'Unmute Microphone' : 'Mute Microphone'}
              >
                {isMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
              </button>

              {/* Video Camera Toggle */}
              {isVideoCall && (
                <button
                  onClick={toggleVideo}
                  className={`w-12 h-12 rounded-full flex items-center justify-center transition-all duration-200 cursor-pointer shadow-md active:scale-95 ${
                    isVideoOff
                      ? 'bg-rose-500 hover:bg-rose-600 text-white ring-4 ring-rose-500/30'
                      : 'bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white border border-slate-700'
                  }`}
                  title={isVideoOff ? 'Turn Camera On' : 'Turn Camera Off'}
                >
                  {isVideoOff ? <VideoOff className="w-5 h-5" /> : <Video className="w-5 h-5" />}
                </button>
              )}

              {/* Speaker / Sound Control Toggle with Volume Slider */}
              <div className="relative group flex items-center justify-center">
                <button
                  onClick={toggleSpeaker}
                  onMouseEnter={() => setShowVolumeSlider(true)}
                  className={`w-12 h-12 rounded-full flex items-center justify-center transition-all duration-200 cursor-pointer shadow-md active:scale-95 ${
                    isSpeakerMuted || volume === 0
                      ? 'bg-rose-500 hover:bg-rose-600 text-white ring-4 ring-rose-500/30'
                      : 'bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white border border-slate-700'
                  }`}
                  title={isSpeakerMuted ? 'Unmute Speaker (Sound Off)' : 'Mute Speaker (Sound On)'}
                >
                  {isSpeakerMuted || volume === 0 ? (
                    <VolumeX className="w-5 h-5" />
                  ) : volume < 0.5 ? (
                    <Volume1 className="w-5 h-5" />
                  ) : (
                    <Volume2 className="w-5 h-5" />
                  )}
                </button>

                {/* Floating Vertical Volume Slider Popover */}
                {showVolumeSlider && (
                  <div
                    onMouseEnter={() => setShowVolumeSlider(true)}
                    onMouseLeave={() => setShowVolumeSlider(false)}
                    className="absolute bottom-16 left-1/2 -translate-x-1/2 p-3 bg-[#18181B]/95 border border-[#29292D] rounded-2xl shadow-2xl backdrop-blur-xl flex flex-col items-center gap-2 w-12 z-50"
                  >
                    <span className="text-[10px] font-bold text-slate-300">
                      {isSpeakerMuted ? '0%' : `${Math.round(volume * 100)}%`}
                    </span>
                    <input
                      type="range"
                      min="0"
                      max="1"
                      step="0.05"
                      value={isSpeakerMuted ? 0 : volume}
                      onChange={(e) => handleVolumeChange(parseFloat(e.target.value))}
                      className="w-20 -rotate-90 my-6 accent-blue-500 cursor-pointer"
                      title="Adjust Speaker Volume"
                    />
                    <button
                      onClick={toggleSpeaker}
                      className="text-[10px] text-blue-400 hover:text-blue-300 font-bold cursor-pointer"
                    >
                      {isSpeakerMuted ? 'On' : 'Mute'}
                    </button>
                  </div>
                )}
              </div>

              {/* Add Person / Invite to Conference Button */}
              {remainingConferenceSlots > 0 && activeCall.status !== 'ended' && activeCall.status !== 'rejected' && (
                <button
                  type="button"
                  onClick={() => setIsAddParticipantOpen(true)}
                  className="w-12 h-12 rounded-full flex items-center justify-center transition-all duration-200 cursor-pointer shadow-md active:scale-95 bg-blue-600/90 hover:bg-blue-500 text-white border border-blue-400/40"
                  title="Add Person to Call (Conference)"
                  aria-label="Add Person to Call"
                >
                  <UserPlus className="w-5 h-5" />
                </button>
              )}

              {/* End Call Button */}
              <button
                onClick={endCall}
                className="w-14 h-14 rounded-full bg-rose-600 hover:bg-rose-700 text-white flex items-center justify-center shadow-[0_0_25px_rgba(225,29,72,0.5)] transition-all duration-200 cursor-pointer hover:scale-110 active:scale-95"
                title="End Call"
              >
                <PhoneOff className="w-6 h-6" />
              </button>
            </div>
          </div>
        </motion.div>

        {/* Conference Invite Picker Overlay */}
        <ConferenceCallPickerModal
          isOpen={isAddParticipantOpen}
          onClose={() => setIsAddParticipantOpen(false)}
          mode="invite"
          defaultCallType={activeCall.callType}
          excludeUids={existingInvitedUids}
          maxSelectable={Math.max(1, remainingConferenceSlots)}
          onConfirm={async (picked) => {
            await inviteToActiveCall(picked);
          }}
        />
      </div>
    </AnimatePresence>
  );
};

export default ActiveVideoCallModal;
