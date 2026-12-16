import React, { useState, useRef, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutGrid,
  List,
  ClipboardCheck,
  Settings as SettingsIcon,
  X,
  CheckSquare,
  FolderGit2,
  Clock
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useUIStore } from '../store/useUIStore';
import { useAuthStore } from '../store/useAuthStore';
import { useCommunicationStore } from '../store/useCommunicationStore';
import { ChatNotificationBadge } from './communication/ChatNotificationBadge';
import { getDashboardPathForRole } from '../services/authRoles';

function MobileBottomNav() {
  const location = useLocation();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const setProjectModalOpen = useUIStore((s) => s.setProjectModalOpen);
  const setTaskModalOpen = useUIStore((s) => s.setTaskModalOpen);
  const setPomodoroTimer = useUIStore((s) => s.setPomodoroTimer);
  const unreadCounts = useCommunicationStore((s) => s.unreadCounts);
  const [showCreateSheet, setShowCreateSheet] = useState(false);
  const sheetRef = useRef<HTMLDivElement>(null);

  // Close quick action sheet when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (sheetRef.current && !sheetRef.current.contains(e.target as Node)) {
        setShowCreateSheet(false);
      }
    };
    if (showCreateSheet) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showCreateSheet]);

  const totalUnreadMessages = Object.values(unreadCounts || {}).reduce((sum, count) => sum + count, 0);

  // Active tab detection
  const isDashboardActive = location.pathname === '/' || location.pathname.includes('/dashboard');
  const isTasksActive =
    location.pathname.startsWith('/tasks') ||
    location.pathname.startsWith('/my-tasks');
  const isChatActive = location.pathname === '/messages';
  const isSettingsActive =
    location.pathname.startsWith('/settings') ||
    location.pathname.startsWith('/organization');

  const activeTabIndex = isDashboardActive
    ? 0
    : isTasksActive
    ? 1
    : isChatActive
    ? 2
    : isSettingsActive
    ? 3
    : -1;

  const [isInMobileChat, setIsInMobileChat] = useState(() =>
    typeof document !== 'undefined' && document.body.classList.contains('mobile-chat-open')
  );

  useEffect(() => {
    const handleChatState = () => {
      setIsInMobileChat(document.body.classList.contains('mobile-chat-open'));
    };
    window.addEventListener('mobile-chat-state-changed', handleChatState);
    return () => window.removeEventListener('mobile-chat-state-changed', handleChatState);
  }, []);

  // When active chat conversation is open on mobile, hide the bottom pill dock so it doesn't block the message composer
  if (isChatActive && isInMobileChat) {
    return null;
  }

  const handleDashboardClick = () => {
    setShowCreateSheet(false);
    const target = getDashboardPathForRole(user?.role) || '/dashboard';
    if (location.pathname !== target && !location.pathname.endsWith('/dashboard')) {
      navigate(target);
    }
  };

  const handleTasksClick = () => {
    setShowCreateSheet(false);
    if (!location.pathname.startsWith('/tasks') && !location.pathname.startsWith('/my-tasks')) {
      navigate('/tasks');
    }
  };

  const handleChatClick = () => {
    setShowCreateSheet(false);
    if (location.pathname !== '/messages') {
      navigate('/messages');
    }
  };

  const handleSettingsClick = () => {
    setShowCreateSheet(false);
    if (!location.pathname.startsWith('/settings')) {
      navigate('/settings');
    }
  };

  return (
    <>
      {/* Quick Action Sheet Modal */}
      <AnimatePresence>
        {showCreateSheet && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-40 bg-black/60 backdrop-blur-xs sm:hidden"
              onClick={() => setShowCreateSheet(false)}
            />
            <motion.div
              ref={sheetRef}
              initial={{ y: 100, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 100, opacity: 0 }}
              transition={{ type: 'spring', damping: 25, stiffness: 300 }}
              className="fixed bottom-24 left-4 right-4 z-50 rounded-2xl glass-modal p-3 sm:hidden"
            >
              <div className="flex items-center justify-between px-2 pb-2 mb-1 border-b border-[var(--border-color)]">
                <span className="text-xs font-black uppercase tracking-wider text-[var(--text-muted)]">Quick Actions</span>
                <button
                  type="button"
                  onClick={() => setShowCreateSheet(false)}
                  aria-label="Close quick actions"
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 gap-1.5 pt-1">
                <button
                  onClick={() => {
                    setShowCreateSheet(false);
                    setTaskModalOpen(true);
                  }}
                  className="w-full p-2.5 rounded-xl flex items-center gap-3 hover:bg-[var(--bg-hover)] text-left transition-colors cursor-pointer group"
                >
                  <div className="w-8 h-8 rounded-lg bg-[var(--status-success-bg)] text-[var(--status-success)] flex items-center justify-center font-bold">
                    <CheckSquare className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-[var(--text-primary)]">Create New Task</p>
                    <p className="text-[10px] text-[var(--text-secondary)]">Assign milestone steps & deliverables</p>
                  </div>
                </button>

                <button
                  onClick={() => {
                    setShowCreateSheet(false);
                    setProjectModalOpen(true);
                  }}
                  className="w-full p-2.5 rounded-xl flex items-center gap-3 hover:bg-[var(--bg-hover)] text-left transition-colors cursor-pointer group"
                >
                  <div className="w-8 h-8 rounded-lg bg-[var(--accent-light)] text-[var(--accent-primary)] flex items-center justify-center font-bold">
                    <FolderGit2 className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-[var(--text-primary)]">Create New Project</p>
                    <p className="text-[10px] text-[var(--text-secondary)]">Initiate workspace projects & boards</p>
                  </div>
                </button>

                <button
                  onClick={() => {
                    setShowCreateSheet(false);
                    setPomodoroTimer(true);
                  }}
                  className="w-full p-2.5 rounded-xl flex items-center gap-3 hover:bg-[var(--bg-hover)] text-left transition-colors cursor-pointer group"
                >
                  <div className="w-8 h-8 rounded-lg bg-[var(--accent-light)] text-[var(--accent-primary)] flex items-center justify-center font-bold">
                    <Clock className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-[var(--text-primary)]">Focus Timer</p>
                    <p className="text-[10px] text-[var(--text-secondary)]">Pomodoro focus sprint timer</p>
                  </div>
                </button>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* iOS / Android Floating Pill Bottom Navigation Bar */}
      <div className="sm:hidden fixed bottom-[max(0.85rem,env(safe-area-inset-bottom,0.85rem))] left-3.5 right-3.5 z-40 max-w-sm mx-auto pointer-events-none select-none">
        <nav
          aria-label="Mobile Navigation Pill"
          className="pointer-events-auto h-[64px] p-1.5 rounded-full bg-[var(--bg-glass-elevated)] backdrop-blur-md border border-[var(--border-glass)] shadow-[var(--shadow-elevated)] flex items-center relative overflow-hidden select-none"
        >
          {/* Inner Unified 4-Tab Track */}
          <div className="relative w-full h-full flex items-center">
            {/* Sliding Active Capsule */}
            {activeTabIndex !== -1 && (
              <motion.div
                initial={false}
                animate={{
                  left: `${activeTabIndex * 25}%`,
                }}
                transition={{ type: 'spring', damping: 28, stiffness: 350 }}
                className="absolute inset-y-0 w-1/4 pointer-events-none z-0 p-[2px]"
              >
                <div className="w-full h-full rounded-[22px] bg-[var(--bg-active-nav)] border border-[var(--accent-primary)]/25" />
              </motion.div>
            )}

            {/* Tab 1: Dashboard */}
            <button
              onClick={handleDashboardClick}
              className="relative z-10 w-1/4 h-full flex flex-col items-center justify-center cursor-pointer outline-none focus:outline-none select-none active:scale-95 transition-transform"
            >
              <LayoutGrid
                className={`w-[22px] h-[22px] transition-colors ${
                  isDashboardActive
                    ? 'text-[var(--accent-primary)] stroke-[2.2]'
                    : 'text-[var(--text-secondary)] stroke-[1.8]'
                }`}
              />
              <span
                className={`text-[11px] mt-1 tracking-tight transition-colors ${
                  isDashboardActive
                    ? 'text-[var(--accent-primary)] font-semibold'
                    : 'text-[var(--text-secondary)] font-normal'
                }`}
              >
                Dashboard
              </span>
            </button>

            {/* Tab 2: Tasks */}
            <button
              onClick={handleTasksClick}
              className="relative z-10 w-1/4 h-full flex flex-col items-center justify-center cursor-pointer outline-none focus:outline-none select-none active:scale-95 transition-transform"
            >
              <List
                className={`w-[22px] h-[22px] transition-colors ${
                  isTasksActive
                    ? 'text-[var(--accent-primary)] stroke-[2.2]'
                    : 'text-[var(--text-secondary)] stroke-[1.8]'
                }`}
              />
              <span
                className={`text-[11px] mt-1 tracking-tight transition-colors ${
                  isTasksActive
                    ? 'text-[var(--accent-primary)] font-semibold'
                    : 'text-[var(--text-secondary)] font-normal'
                }`}
              >
                Tasks
              </span>
            </button>

            {/* Tab 3: Chat */}
            <button
              onClick={handleChatClick}
              className="relative z-10 w-1/4 h-full flex flex-col items-center justify-center cursor-pointer outline-none focus:outline-none select-none active:scale-95 transition-transform"
            >
              <div className="relative">
                <svg
                  className={`w-[22px] h-[22px] transition-colors ${
                    isChatActive
                      ? 'text-[var(--accent-primary)]'
                      : 'text-[var(--text-secondary)]'
                  }`}
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={isChatActive ? 2.2 : 1.8}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M3 21l1.9-5.7a8.5 8.5 0 1 1 3.8 3.8z" />
                </svg>

                <div className="absolute -top-1.5 -right-2.5 pointer-events-none">
                  <ChatNotificationBadge
                    count={totalUnreadMessages}
                    hasUnread={totalUnreadMessages > 0}
                    max={9}
                    size="xs"
                  />
                </div>
              </div>
              <span
                className={`text-[11px] mt-1 tracking-tight transition-colors ${
                  isChatActive
                    ? 'text-[var(--accent-primary)] font-semibold'
                    : 'text-[var(--text-secondary)] font-normal'
                }`}
              >
                Chat
              </span>
            </button>

            {/* Tab 4: Settings */}
            <button
              onClick={handleSettingsClick}
              className="relative z-10 w-1/4 h-full flex flex-col items-center justify-center cursor-pointer outline-none focus:outline-none select-none active:scale-95 transition-transform"
            >
              <SettingsIcon
                className={`w-[22px] h-[22px] transition-colors ${
                  isSettingsActive
                    ? 'text-[var(--accent-primary)] stroke-[2.2]'
                    : 'text-[var(--text-secondary)] stroke-[1.8]'
                }`}
              />
              <span
                className={`text-[11px] mt-1 tracking-tight transition-colors ${
                  isSettingsActive
                    ? 'text-[var(--accent-primary)] font-semibold'
                    : 'text-[var(--text-secondary)] font-normal'
                }`}
              >
                Settings
              </span>
            </button>
          </div>
        </nav>
      </div>
    </>
  );
}

export default React.memo(MobileBottomNav);
