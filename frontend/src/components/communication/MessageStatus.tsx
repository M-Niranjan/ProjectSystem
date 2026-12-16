import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { AlertCircle, Clock, RotateCcw } from 'lucide-react';

export type MessageDeliveryStatus =
  | 'sending'
  | 'pending'
  | 'sent'
  | 'delivered'
  | 'read'
  | 'failed';

interface MessageStatusProps {
  status?: MessageDeliveryStatus | string;
  isRead?: boolean;
  isMe?: boolean;
  className?: string;
  onRetry?: () => void;
  showFailedAction?: boolean;
}

/**
 * WhatsApp-style message delivery & read receipt indicator:
 *  - Pending / Waiting for network: Clock icon
 *  - Sent to server: Single grey tick (✓)
 *  - Delivered to recipient device: Double grey ticks (✓✓)
 *  - Read by recipient: Double blue ticks (✓✓ #53bdeb)
 *  - Failed: Red warning icon with retry action
 */
export const MessageStatus: React.FC<MessageStatusProps> = ({
  status,
  isRead = false,
  isMe = true,
  className = '',
  onRetry,
  showFailedAction = true,
}) => {
  if (!isMe) return null;

  let effectiveStatus: MessageDeliveryStatus = 'sent';
  if (status === 'failed') {
    effectiveStatus = 'failed';
  } else if (status === 'sending' || status === 'pending') {
    effectiveStatus = 'pending';
  } else if (isRead || status === 'read') {
    effectiveStatus = 'read';
  } else if (status === 'delivered') {
    effectiveStatus = 'delivered';
  } else {
    effectiveStatus = 'sent';
  }

  return (
    <div
      className={`inline-flex items-center gap-1 select-none ${className}`}
      role="status"
      aria-label={`Message status: ${effectiveStatus}`}
    >
      <AnimatePresence mode="wait" initial={false}>
        {effectiveStatus === 'pending' && (
          <motion.span
            key="pending"
            initial={{ opacity: 0, scale: 0.75 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.75 }}
            transition={{ duration: 0.14 }}
            className="flex items-center justify-center shrink-0 text-[var(--text-muted)]"
            title="Pending (waiting for connection)"
          >
            <Clock className="w-3 h-3" />
          </motion.span>
        )}

        {effectiveStatus === 'sent' && (
          <motion.span
            key="sent"
            initial={{ opacity: 0, scale: 0.75 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.75 }}
            transition={{ duration: 0.14 }}
            className="inline-flex items-center shrink-0 text-[#9CA3AF]"
            title="Sent"
          >
            <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none">
              <path
                d="M3.5 8.5L6.5 11.5L12.5 4.5"
                stroke="currentColor"
                strokeWidth="1.65"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </motion.span>
        )}

        {effectiveStatus === 'delivered' && (
          <motion.span
            key="delivered"
            initial={{ opacity: 0, scale: 0.75 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.75 }}
            transition={{ duration: 0.14 }}
            className="inline-flex items-center shrink-0 text-[#9CA3AF]"
            title="Delivered"
          >
            <svg className="w-4 h-4" viewBox="0 0 20 16" fill="none">
              <path
                d="M2.5 8.5L5.5 11.5L11.5 4.5"
                stroke="currentColor"
                strokeWidth="1.65"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M7.5 8.5L10.5 11.5L16.5 4.5"
                stroke="currentColor"
                strokeWidth="1.65"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </motion.span>
        )}

        {effectiveStatus === 'read' && (
          <motion.span
            key="read"
            initial={{ opacity: 0, scale: 0.75 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.75 }}
            transition={{ duration: 0.14 }}
            className="inline-flex items-center shrink-0 text-[#34B7F1]"
            title="Read"
          >
            <svg className="w-4 h-4" viewBox="0 0 20 16" fill="none">
              <path
                d="M2.5 8.5L5.5 11.5L11.5 4.5"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M7.5 8.5L10.5 11.5L16.5 4.5"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </motion.span>
        )}

        {effectiveStatus === 'failed' && (
          <motion.span
            key="failed"
            initial={{ opacity: 0, scale: 0.75 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.75 }}
            transition={{ duration: 0.14 }}
            className="inline-flex items-center gap-1 shrink-0 text-rose-500"
            title="Failed to send"
          >
            <AlertCircle className="w-3.5 h-3.5" />
            {showFailedAction && onRetry && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onRetry();
                }}
                className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-500/15 hover:bg-rose-500/25 text-rose-500 flex items-center gap-0.5 transition-colors cursor-pointer"
                title="Retry sending message"
              >
                <RotateCcw className="w-2.5 h-2.5" />
                <span>Retry</span>
              </button>
            )}
          </motion.span>
        )}
      </AnimatePresence>
    </div>
  );
};

export default MessageStatus;
