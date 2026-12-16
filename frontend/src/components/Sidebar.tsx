import { getAvatarByName, resolveAvatar } from '../services/avatar';
import { formatRoleName, getDashboardPathForRole, normalizeRole } from '../services/authRoles';
import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import {
  LayoutDashboard,
  FolderGit2,
  CheckSquare,
  Kanban,
  Calendar,
  Clock,
  Users,
  FileText,
  MessageSquare,
  BarChart3,
  UserCircle,
  ChevronLeft,
  ChevronRight,
  Sparkles,
  Shield,
  ShieldCheck,
  Award,
  Activity,
  KeyRound,
  Building2,
  Network,
  ScrollText,
  Settings as SettingsIcon,
  X
} from 'lucide-react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useUIStore } from '../store/useUIStore';
import { useAuthStore } from '../store/useAuthStore';
import { useCommunicationStore } from '../store/useCommunicationStore';
import { ChatNotificationBadge } from './communication/ChatNotificationBadge';
import { useScrollLock } from '../hooks/useScrollLock';
import { MOTION_SPRINGS } from '../config/motion';
import { prefetchRoute } from '../config/routePrefetch';

interface SidebarItem {
  name: string;
  view: string;
  icon: React.ComponentType<{ className?: string }>;
  section?: string;
}

const VIEW_TO_PATH: Record<string, string> = {
  dashboard: '/dashboard',
  'step-verification': '/step-verification',
  'team-tracking': '/team-tracking',
  'work-profile': '/team-tracking',
  projects: '/projects',
  'my-projects': '/my-projects',
  tasks: '/tasks',
  'my-tasks': '/my-tasks',
  boards: '/boards',
  calendar: '/calendar',
  timeline: '/timeline',
  'time-tracking': '/time-tracking',
  teams: '/teams',
  messages: '/messages',
  reports: '/reports',
  settings: '/settings',
  profile: '/profile',
  documents: '/documents',
  users: '/users',
  roles: '/roles',
  organization: '/organization',
  'audit-logs': '/audit-logs',
  reviews: '/reviews',
  performance: '/performance',
  'workspace-activity': '/workspace-activity',
};

const getDashboardPath = (role?: string | null) => {
  const normalized = normalizeRole(role);
  if (!normalized) return '/dashboard';
  return getDashboardPathForRole(normalized) || '/dashboard';
};

function Sidebar() {
  const navigate = useNavigate();
  const location = useLocation();
  const user = useAuthStore((s) => s.user);
  const sidebarExpanded = useUIStore((s) => s.sidebarExpanded);
  const toggleSidebar = useUIStore((s) => s.toggleSidebar);
  const activeView = useUIStore((s) => s.activeView);
  const setView = useUIStore((s) => s.setView);
  const unreadCounts = useCommunicationStore((s) => s.unreadCounts);
  const totalChatUnreads = React.useMemo(() => {
    return Object.values(unreadCounts || {}).reduce((sum, count) => sum + (count || 0), 0);
  }, [unreadCounts]);
  const [isMobileOrTablet, setIsMobileOrTablet] = useState(() => typeof window !== 'undefined' && window.innerWidth < 1024);

  useEffect(() => {
    const checkScreen = () => {
      const mobileOrTablet = window.innerWidth < 1024;
      setIsMobileOrTablet(mobileOrTablet);
      // Never auto-open the slide-over drawer over mobile/tablet viewports when transitioning from desktop
      if (mobileOrTablet && useUIStore.getState().sidebarExpanded) {
        useUIStore.setState({ sidebarExpanded: false });
      }
    };
    checkScreen();
    window.addEventListener('resize', checkScreen);
    return () => window.removeEventListener('resize', checkScreen);
  }, []);

  // Lock background dashboard scroll when mobile/tablet sidebar drawer is open to keep background 100% constant
  useScrollLock(isMobileOrTablet && sidebarExpanded);

  const adminMenuItems: SidebarItem[] = [
    // Dashboard section
    { name: 'Overview', view: 'dashboard', icon: LayoutDashboard, section: 'Dashboard' },
    { name: 'Analytics', view: 'reports', icon: BarChart3 },

    // Projects & Tasks section
    { name: 'Projects', view: 'projects', icon: FolderGit2, section: 'Projects & Tasks' },
    { name: 'Tasks', view: 'tasks', icon: CheckSquare },
    { name: 'Kanban Boards', view: 'boards', icon: LayoutDashboard },

    // Team section
    { name: 'Team Leaders', view: 'teams', icon: Users, section: 'Team' },
    { name: 'Employees', view: 'users', icon: Network },
    { name: 'Chat', view: 'messages', icon: MessageSquare },

    // Organization section
    { name: 'Organization', view: 'organization', icon: Building2, section: 'Organization' },
    { name: 'Documents', view: 'documents', icon: FileText },
    { name: 'Activity', view: 'workspace-activity', icon: Clock },

    // Settings section
    { name: 'Roles & Permissions', view: 'roles', icon: KeyRound, section: 'Settings' },
    { name: 'Audit Logs', view: 'audit-logs', icon: Award },
    { name: 'Security & Settings', view: 'settings', icon: Shield },
  ];

  const teamLeadMenuItems: SidebarItem[] = [
    { name: 'Dashboard', view: 'dashboard', icon: LayoutDashboard },
    { name: 'Step Verification', view: 'step-verification', icon: ShieldCheck },
    { name: 'Work Tracking', view: 'team-tracking', icon: Activity },
    { name: 'Projects', view: 'projects', icon: FolderGit2 },
    { name: 'Tasks', view: 'tasks', icon: CheckSquare },
    { name: 'Kanban Boards', view: 'boards', icon: LayoutDashboard },
    { name: 'Teams', view: 'teams', icon: Users },
    { name: 'Employees', view: 'users', icon: Network },
    { name: 'Chat', view: 'messages', icon: MessageSquare },
    { name: 'Task Reviews', view: 'reviews', icon: Award },
    { name: 'Time Tracking', view: 'time-tracking', icon: Clock },
    { name: 'Calendar', view: 'calendar', icon: Calendar },
    { name: 'Documents', view: 'documents', icon: FileText },
    { name: 'Reports', view: 'reports', icon: BarChart3 },
    { name: 'Workspace Activity', view: 'workspace-activity', icon: Clock },
    { name: 'Settings', view: 'settings', icon: SettingsIcon },
  ];

  const employeeMenuItems: SidebarItem[] = [
    { name: 'Dashboard', view: 'dashboard', icon: LayoutDashboard },
    { name: 'My Tasks', view: 'my-tasks', icon: CheckSquare },
    { name: 'My Projects', view: 'my-projects', icon: FolderGit2 },
    { name: 'Kanban Boards', view: 'boards', icon: LayoutDashboard },
    { name: 'Employees', view: 'users', icon: Network },
    { name: 'Chat', view: 'messages', icon: MessageSquare },
    { name: 'My Performance', view: 'performance', icon: BarChart3 },
    { name: 'Time Tracking', view: 'time-tracking', icon: Clock },
    { name: 'Calendar', view: 'calendar', icon: Calendar },
    { name: 'Documents', view: 'documents', icon: FileText },
    { name: 'Workspace Activity', view: 'workspace-activity', icon: Clock },
    { name: 'Settings', view: 'settings', icon: SettingsIcon },
  ];

  const allowedItems = user?.role === 'ROLE_ADMIN'
    ? adminMenuItems
    : (user?.role === 'ROLE_MANAGER' || (user?.role as string) === 'ROLE_TEAM_LEAD')
    ? teamLeadMenuItems
    : employeeMenuItems;

  const isExpandedOrDrawer = sidebarExpanded;

  return (
    <>
      {isMobileOrTablet && sidebarExpanded && (
        <div 
          onClick={toggleSidebar} 
          onTouchMove={(e) => {
            if (e.cancelable) e.preventDefault();
          }}
          className="fixed inset-0 bg-black/70 backdrop-blur-sm z-40 transition-opacity duration-200 touch-none overscroll-none select-none"
        />
      )}

      <motion.aside
        animate={
          isMobileOrTablet
            ? { x: sidebarExpanded ? 0 : -290, width: 280 }
            : { x: 0, width: sidebarExpanded ? 270 : 76 }
        }
        onWheel={(e) => e.stopPropagation()}
        onTouchMove={(e) => {
          const target = e.target as HTMLElement | null;
          if (!target?.closest('.sidebar-scrollable-nav')) {
            if (e.cancelable) e.preventDefault();
          }
        }}
        className={`fixed top-0 bottom-0 left-0 flex flex-col justify-between pt-3.5 glass-panel rounded-none border-t-0 border-l-0 border-b-0 print:hidden overscroll-contain select-none h-[100dvh] max-h-[100dvh] overflow-hidden bg-[var(--bg-sidebar)] border-r border-[var(--border-color)] shadow-[var(--shadow-elevated)] lg:shadow-none ${
          isMobileOrTablet ? 'z-50' : 'z-30'
        }`}
      >
        {/* Brand Header */}
        <div className="shrink-0 px-4 pt-1 mb-3">
          {isExpandedOrDrawer ? (
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3 overflow-hidden">
                <div className="flex-shrink-0 flex items-center justify-center w-9 h-9 rounded-xl bg-[var(--bg-active-nav)] border border-[var(--border-color)] p-1">
                  <img src="/logo.png" alt="Logo" className="w-7 h-7 object-contain hover:scale-105 transition-transform" />
                </div>
                <motion.div
                  initial={{ opacity: 0, x: -4 }}
                  animate={{ opacity: 1, x: 0 }}
                  className="flex flex-col leading-tight select-none"
                >
                  <span className="font-bold text-[15px] tracking-tight text-[var(--text-primary)]">
                    Project System
                  </span>
                  <span className="text-[10px] font-mono text-[var(--text-muted)] uppercase tracking-wider font-semibold">
                    Workspace
                  </span>
                </motion.div>
              </div>

              {isMobileOrTablet ? (
                <button
                  onClick={toggleSidebar}
                  title="Close Menu"
                  className="w-8 h-8 flex items-center justify-center rounded-xl border border-[var(--border-color)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              ) : (
                <button
                  onClick={toggleSidebar}
                  title="Collapse Sidebar"
                  className="w-7 h-7 flex items-center justify-center rounded-lg border border-[var(--border-color)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
              )}
            </div>
          ) : (
            <div className="flex justify-center px-1">
              <button
                onClick={toggleSidebar}
                title="Expand Sidebar"
                className="w-10 h-10 flex items-center justify-center rounded-xl hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
              >
                <img src="/logo.png" alt="Logo" className="w-8 h-8 object-contain hover:scale-105 transition-transform" />
              </button>
            </div>
          )}
        </div>

        {/* Menu Navigation Items - Flexibly scrollable without visible scrollbars */}
        <nav 
          tabIndex={-1}
          className="sidebar-scrollable-nav no-scrollbar hide-scrollbar flex-1 min-h-0 px-3 space-y-1 overflow-y-auto overflow-x-hidden overscroll-contain outline-none"
          style={{
            scrollbarWidth: 'none',
            msOverflowStyle: 'none',
          }}
        >
          {allowedItems.map((item) => {
            const Icon = item.icon;
            const targetPath = item.view === 'dashboard'
              ? getDashboardPath(user?.role)
              : (VIEW_TO_PATH[item.view] || getDashboardPath(user?.role));
            const isActive = item.view === 'dashboard'
              ? (location.pathname === '/admin/dashboard' || 
                 location.pathname === '/team-lead/dashboard' || 
                 location.pathname === '/employee/dashboard' || 
                 location.pathname === '/dashboard' || 
                 location.pathname === '/')
              : (location.pathname === targetPath || location.pathname.startsWith(targetPath + '/'));

            return (
              <React.Fragment key={`${item.name}-${item.view}`}>
                {isExpandedOrDrawer && item.section && (
                  <div className="pt-3 pb-1 px-3 text-[10px] font-mono uppercase tracking-wider font-bold text-[var(--text-muted)] select-none">
                    {item.section}
                  </div>
                )}
                <button
                  onMouseEnter={() => prefetchRoute(item.view)}
                  onFocus={() => prefetchRoute(item.view)}
                  onTouchStart={() => prefetchRoute(item.view)}
                  onClick={() => {
                    if (location.pathname !== targetPath) {
                      navigate(targetPath);
                    }
                    if (isMobileOrTablet) toggleSidebar();
                  }}
                  className={`press-elastic w-full flex items-center ${
                    isExpandedOrDrawer ? 'gap-3 px-3 py-2 justify-start' : 'justify-center py-2'
                  } rounded-xl text-[13.5px] font-semibold border transition-colors duration-150 cursor-pointer group relative overflow-hidden ${
                    isActive
                      ? 'bg-[var(--bg-active-nav)] text-[var(--accent-primary)] border-[var(--border-glass-highlight)]'
                      : 'border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {/* Clean elastic active left pill indicator */}
                  {isActive && (
                    <motion.span
                      layoutId="activeSidebarPill"
                      transition={MOTION_SPRINGS.elastic}
                      className="absolute left-0 top-1.5 bottom-1.5 w-1 rounded-r-full bg-[var(--accent-primary)]"
                    />
                  )}

                  <div className="relative flex-shrink-0 flex items-center justify-center transition-transform duration-150 group-hover:scale-105">
                    <Icon className={`w-4.5 h-4.5 transition-colors duration-150 ${isActive ? 'text-[var(--accent-primary)]' : 'text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]'}`} />
                    {!isExpandedOrDrawer && item.view === 'messages' && (
                      <div className="absolute -top-1.5 -right-2 pointer-events-none">
                        <ChatNotificationBadge count={totalChatUnreads} hasUnread={totalChatUnreads > 0} max={9} size="xs" />
                      </div>
                    )}
                  </div>

                  {isExpandedOrDrawer && (
                    <div className="flex-1 min-w-0 flex items-center justify-between gap-1.5 overflow-hidden">
                      <span className={`truncate tracking-tight ${isActive ? 'font-semibold' : 'font-medium'}`}>
                        {item.name}
                      </span>
                      {item.view === 'messages' && (
                        <ChatNotificationBadge count={totalChatUnreads} hasUnread={totalChatUnreads > 0} max={9} size="xs" />
                      )}
                    </div>
                  )}

                  {!isExpandedOrDrawer && !isMobileOrTablet && (
                    <div className="absolute left-16 px-3 py-1.5 bg-[var(--bg-elevated)] text-[var(--text-primary)] text-xs font-medium rounded-md shadow-[var(--shadow-elevated)] border border-[var(--border-color)] opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity duration-150 whitespace-nowrap z-50 flex items-center gap-2">
                      <span>{item.name}</span>
                      {item.view === 'messages' && totalChatUnreads > 0 && (
                        <span className="px-1.5 py-0.2 bg-[var(--accent-primary)] text-white rounded-full text-[9px] font-black">
                          {totalChatUnreads > 9 ? '9+' : totalChatUnreads}
                        </span>
                      )}
                    </div>
                  )}
                </button>
              </React.Fragment>
            );
          })}
        </nav>

        {/* Footer: User Profile - Non-clickable info badge */}
        <div className="shrink-0 px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] border-t border-[var(--border-color)] bg-[var(--bg-sidebar)]">
          {user && (
            isExpandedOrDrawer ? (
              <div
                className="w-full p-2 rounded-xl flex items-center gap-3 overflow-hidden border border-[var(--border-color)] bg-[var(--bg-secondary)] select-none cursor-default"
              >
                <img
                  src={resolveAvatar(user.profilePhoto, user.name, user.gender)}
                  alt="avatar"
                  className="w-9 h-9 rounded-lg object-cover flex-shrink-0 ring-1 ring-[var(--border-color)]"
                />
                <div className="truncate flex-1">
                  <p className="text-[13.5px] font-bold truncate text-[var(--text-primary)]">{user.name}</p>
                  <p className="text-[10.5px] uppercase tracking-wider font-mono truncate font-semibold text-[var(--text-muted)]">{formatRoleName(user.role)}</p>
                </div>
              </div>
            ) : (
              <div
                className="w-full flex justify-center group relative select-none cursor-default"
                title={`${user.name} (${formatRoleName(user.role, 'title')})`}
              >
                <img
                  src={resolveAvatar(user.profilePhoto, user.name, user.gender)}
                  alt="avatar"
                  className="w-9 h-9 rounded-lg object-cover ring-1 ring-[var(--border-color)]"
                />
                <div className="absolute left-16 px-3 py-1.5 bg-[var(--bg-elevated)] text-[var(--text-primary)] text-xs rounded-md shadow-[var(--shadow-elevated)] border border-[var(--border-color)] opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity duration-150 whitespace-nowrap z-50">
                  {user.name} ({formatRoleName(user.role, 'title')})
                </div>
              </div>
            )
          )}
        </div>
      </motion.aside>
    </>
  );
}

export default React.memo(Sidebar);

