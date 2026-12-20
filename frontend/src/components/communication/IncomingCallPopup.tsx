import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Phone, PhoneOff, Video, Users } from 'lucide-react';
import { useCallStore } from '../../store/useCallStore';

export const IncomingCallPopup: React.FC = () => {
  const incomingCall = useCallStore((s) => s.incomingCall);
  const acceptCall = useCallStore((s) => s.acceptCall);
  const rejectCall = useCallStore((s) => s.rejectCall);

  if (!incomingCall) return null;

  const isVideo = incomingCall.callType === 'video';
  const isConference = Boolean(incomingCall.isConference);
  const participantSummary =
    incomingCall.participantNames && incomingCall.participantNames.length > 0
      ? `With ${incomingCall.participantNames.slice(0, 3).join(', ')}${incomingCall.participantNames.length > 3 ? ` +${incomingCall.participantNames.length - 3}` : ''}`
      : 'Ringing...';

  return (
    <AnimatePresence>
      <div className="fixed top-6 right-4 sm:right-6 z-[99999] pointer-events-auto max-w-[92vw] w-96">
        <motion.div
          initial={{ opacity: 0, y: -30, scale: 0.95 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -20, scale: 0.9 }}
          transition={{ type: 'spring', damping: 22, stiffness: 300 }}
          className="relative overflow-hidden rounded-2xl glass-modal p-4 text-[var(--text-primary)]"
        >
          <div className="flex items-center gap-3.5">
            {/* Caller Avatar with Ringing Pulse */}
            <div className="relative shrink-0">
              <div className="w-14 h-14 rounded-full overflow-hidden ring-2 ring-[var(--accent-primary)] shadow-md bg-[var(--bg-secondary)] flex items-center justify-center">
                {incomingCall.callerAvatar ? (
                  <img
                    src={incomingCall.callerAvatar}
                    alt={incomingCall.callerName}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span className="text-lg font-bold text-[var(--accent-primary)]">
                    {incomingCall.callerName?.charAt(0)?.toUpperCase() || 'U'}
                  </span>
                )}
              </div>
              <div className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-[var(--status-success)] border-2 border-[var(--bg-card)] flex items-center justify-center text-white text-[10px]">
                {isVideo ? <Video className="w-2.5 h-2.5" /> : <Phone className="w-2.5 h-2.5" />}
              </div>
            </div>

            {/* Caller Info & Badges */}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[11px] font-bold tracking-wider uppercase px-2 py-0.5 rounded-full bg-[var(--accent-light)] text-[var(--accent-primary)] border border-[var(--border-glass-highlight)] inline-flex items-center gap-1">
                  {isConference && <Users className="w-3 h-3" />}
                  {isConference ? 'Conference' : 'Incoming'} {isVideo ? 'Video' : 'Audio'} Call
                </span>
                {isConference && incomingCall.participantCount && (
                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-blue-500/15 text-blue-400">
                    {incomingCall.participantCount} people
                  </span>
                )}
              </div>
              <h4 className="text-base font-bold text-[var(--text-primary)] truncate mt-1">
                {isConference && incomingCall.title ? incomingCall.title : incomingCall.callerName}
              </h4>
              <p className="text-xs text-[var(--text-secondary)] flex items-center gap-1.5 mt-0.5 truncate">
                <span className="w-2 h-2 rounded-full bg-[var(--status-success)] animate-pulse shrink-0" />
                <span className="truncate">
                  {isConference ? `${incomingCall.callerName} invited • ${participantSummary}` : 'Ringing...'}
                </span>
              </p>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex items-center gap-3 mt-4 pt-3 border-t border-[var(--border-color)]">
            <button
              type="button"
              onClick={rejectCall}
              className="flex-1 min-h-[44px] py-2.5 px-3 rounded-xl bg-[var(--status-error-bg)] hover:bg-[var(--status-error)] border border-[var(--status-error)]/30 text-[var(--status-error)] hover:text-white text-xs font-bold flex items-center justify-center gap-2 transition-all duration-150 cursor-pointer active:scale-95"
              title="Decline Call"
            >
              <PhoneOff className="w-4 h-4" />
              <span>Decline</span>
            </button>

            <button
              type="button"
              onClick={acceptCall}
              className="flex-1 min-h-[44px] py-2.5 px-3 rounded-xl bg-[var(--status-success)] hover:opacity-90 text-white text-xs font-bold flex items-center justify-center gap-2 transition-all duration-150 cursor-pointer shadow-sm active:scale-95"
              title="Accept Call"
            >
              <Phone className="w-4 h-4 fill-current" />
              <span>{isConference ? 'Join Call' : 'Accept'}</span>
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};

export default IncomingCallPopup;
