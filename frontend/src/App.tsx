import React, { Suspense, lazy, useEffect, useRef } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { motion, MotionConfig } from 'framer-motion';
import { MOTION_DURATIONS, MOTION_EASE } from './config/motion';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { useAuthStore } from './store/useAuthStore';
import { useUIStore } from './store/useUIStore';
import { getDashboardPathForRole, normalizeRole, canCreateOrManageProjects } from './services/authRoles';
import { QuickCreateFab } from './components/common/QuickCreateFab';
import { forceUnlockAllScroll } from './hooks/useScrollLock';
import { attachGlobalInteractionFeedback } from './services/soundManager';
import { NETWORK_CONFIG_ERROR } from './config/network';
import { isNativeCapacitor } from './services/networkConfig';
import {
  recordNavigationRoute,
  resetNavigationHistory,
  runBackInterceptors,
  getPreviousInAppRoute,
  popPreviousInAppRoute,
} from './utils/navigationHistory';

// Core Layout Shell & Instant Entry
import Sidebar from './components/Sidebar';
import Navbar from './components/Navbar';
import LuxuryToast from './components/common/LuxuryToast';
import SignOutConfirmModal from './components/common/SignOutConfirmModal';
import LiveRefreshProvider from './components/LiveRefreshProvider';
import GlobalCommunicationSyncProvider from './components/communication/GlobalCommunicationSyncProvider';
import IncomingCallPopup from './components/communication/IncomingCallPopup';
import { useCallStore } from './store/useCallStore';
import MobileBottomNav from './components/MobileBottomNav';
import Login from './pages/Login';

// Retry wrapper for lazy-loaded chunks to prevent blank screens on flaky connections
function lazyWithRetry<T extends React.ComponentType<any>>(
  factory: () => Promise<{ default: T }>
): React.LazyExoticComponent<T> {
  return lazy(() =>
    factory().catch(
      () =>
        new Promise<{ default: T }>((resolve, reject) => {
          setTimeout(() => {
            factory().then(resolve).catch(reject);
          }, 400);
        })
    )
  );
}

// Lazy-loaded global overlays
const CommandPalette = lazyWithRetry(() => import('./components/CommandPalette'));
const VoiceController = lazyWithRetry(() => import('./components/VoiceController'));
const PomodoroTimer = lazyWithRetry(() => import('./components/PomodoroTimer'));
const TaskDetailModal = lazyWithRetry(() => import('./components/TaskDetailModal'));
const CreateProjectModal = lazyWithRetry(() => import('./components/CreateProjectModal'));
const CreateTaskModal = lazyWithRetry(() => import('./components/CreateTaskModal'));
const ActiveVideoCallModal = lazyWithRetry(() => import('./components/communication/ActiveVideoCallModal'));

// Route-split Pages & Modules
const RegisterOrganization = lazyWithRetry(() => import('./pages/RegisterOrganization'));
const OrgSelector = lazyWithRetry(() => import('./pages/OrgSelector'));
const ResetPassword = lazyWithRetry(() => import('./pages/ResetPassword'));
const AcceptInvitation = lazyWithRetry(() => import('./pages/AcceptInvitation'));

const AdminDashboard = lazyWithRetry(() => import('./pages/Dashboard').then((m) => ({ default: m.AdminDashboard })));
const TeamLeaderDashboard = lazyWithRetry(() => import('./pages/Dashboard').then((m) => ({ default: m.TeamLeaderDashboard })));
const EmployeeDashboard = lazyWithRetry(() => import('./pages/Dashboard').then((m) => ({ default: m.EmployeeDashboard })));

const Projects = lazyWithRetry(() => import('./pages/Projects'));
const Tasks = lazyWithRetry(() => import('./pages/Tasks'));
const Boards = lazyWithRetry(() => import('./pages/Boards'));
const Calendar = lazyWithRetry(() => import('./pages/Calendar'));
const Timeline = lazyWithRetry(() => import('./pages/Timeline'));
const Teams = lazyWithRetry(() => import('./pages/Teams'));
const Messages = lazyWithRetry(() => import('./pages/Messages'));
const Reports = lazyWithRetry(() => import('./pages/Reports'));
const Settings = lazyWithRetry(() => import('./pages/Settings'));
const Profile = lazyWithRetry(() => import('./pages/Profile'));
const Documents = lazyWithRetry(() => import('./pages/Documents'));
const TeamWorkTracking = lazyWithRetry(() => import('./pages/TeamWorkTracking'));
const StepVerificationDashboard = lazyWithRetry(() => import('./pages/StepVerificationDashboard'));
const EmployeeWorkProfilePage = lazyWithRetry(() => import('./pages/EmployeeWorkProfilePage'));
const WorkspaceActivity = lazyWithRetry(() => import('./pages/WorkspaceActivity'));
const TaskReviews = lazyWithRetry(() => import('./pages/TaskReviews'));
const MyPerformance = lazyWithRetry(() => import('./pages/MyPerformance'));

const UserManagementView = lazyWithRetry(() => import('./pages/AdminViews').then((m) => ({ default: m.UserManagementView })));
const RolesPermissionsView = lazyWithRetry(() => import('./pages/AdminViews').then((m) => ({ default: m.RolesPermissionsView })));
const OrganizationSettingsView = lazyWithRetry(() => import('./pages/AdminViews').then((m) => ({ default: m.OrganizationSettingsView })));
const AuditLogsView = lazyWithRetry(() => import('./pages/AdminViews').then((m) => ({ default: m.AuditLogsView })));

const AuthPageFallback = () => (
  <div className="min-h-screen bg-[var(--bg-main)] flex items-center justify-center p-6">
    <div className="flex flex-col items-center gap-3 text-[var(--text-secondary)]">
      <div className="w-8 h-8 rounded-full border-2 border-[var(--accent-primary)] border-t-transparent animate-spin" />
      <p className="text-xs font-semibold">Loading workspace...</p>
    </div>
  </div>
);

const PageLoadingSkeleton = () => (
  <div className="space-y-5 py-2 animate-pulse" aria-busy="true" aria-label="Loading module">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="space-y-2">
        <div className="h-7 w-48 rounded-xl bg-[var(--bg-hover)]" />
        <div className="h-3.5 w-64 rounded-lg bg-[var(--bg-hover)]" />
      </div>
      <div className="h-9 w-36 rounded-xl bg-[var(--bg-hover)]" />
    </div>
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      {[0, 1, 2, 3].map((idx) => (
        <div key={idx} className="glass-panel h-28 p-5" />
      ))}
    </div>
    <div className="glass-panel h-64 p-6" />
  </div>
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 45_000,
      gcTime: 5 * 60 * 1000,
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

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

const PATH_TO_VIEW: Record<string, string> = {
  '/dashboard': 'dashboard',
  '/admin/dashboard': 'dashboard',
  '/admin-dashboard': 'dashboard',
  '/team-lead/dashboard': 'dashboard',
  '/team-leader-dashboard': 'dashboard',
  '/employee/dashboard': 'dashboard',
  '/employee-dashboard': 'dashboard',
  '/projects': 'projects',
  '/my-projects': 'my-projects',
  '/tasks': 'tasks',
  '/my-tasks': 'my-tasks',
  '/boards': 'boards',
  '/calendar': 'calendar',
  '/timeline': 'timeline',
  '/time-tracking': 'time-tracking',
  '/teams': 'teams',
  '/admin/teams': 'teams',
  '/messages': 'messages',
  '/reports': 'reports',
  '/settings': 'settings',
  '/admin/settings': 'settings',
  '/profile': 'profile',
  '/documents': 'documents',
  '/users': 'users',
  '/admin/users': 'users',
  '/roles': 'roles',
  '/admin/roles': 'roles',
  '/organization': 'organization',
  '/admin/organization': 'organization',
  '/audit-logs': 'audit-logs',
  '/admin/audit-logs': 'audit-logs',
  '/team-tracking': 'team-tracking',
  '/admin/team-tracking': 'team-tracking',
  '/team-lead/team-tracking': 'team-tracking',
  '/step-verification': 'step-verification',
  '/admin/step-verification': 'step-verification',
  '/team-lead/step-verification': 'step-verification',
  '/reviews': 'reviews',
  '/performance': 'performance',
  '/workspace-activity': 'workspace-activity',
};

function getViewFromPath(pathname: string) {
  if (pathname.includes('/work-profile')) return 'work-profile';
  if (pathname.includes('/team-lead/dashboard')) return 'dashboard';
  if (pathname.includes('/employee/dashboard')) return 'dashboard';
  if (pathname.includes('/admin/dashboard')) return 'dashboard';
  return PATH_TO_VIEW[pathname] ?? 'dashboard';
}

function getPathFromView(view: string, role?: string | null) {
  if (view === 'dashboard') {
    return getDashboardPathForRole(role);
  }
  return VIEW_TO_PATH[view] ?? getDashboardPathForRole(role);
}

function UnverifiedRoleNotice() {
  const { logout } = useAuthStore();
  return (
    <div className="p-8 max-w-md mx-auto my-12 bg-[var(--bg-card)] border border-[var(--border-color)] rounded-2xl text-center space-y-4 shadow-[var(--shadow-card)]">
      <h2 className="text-lg font-bold text-[var(--text-primary)]">Account Role Unverified</h2>
      <p className="text-xs text-[var(--text-secondary)]">
        Your account role could not be verified for this workspace. Please sign out and sign in again, or contact your administrator.
      </p>
      <button
        type="button"
        onClick={() => logout()}
        className="px-4 py-2 bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-white font-semibold text-xs rounded-xl cursor-pointer transition-colors"
      >
        Sign Out
      </button>
    </div>
  );
}

function RoleDashboardRedirect() {
  const { user } = useAuthStore();
  if (!user) return <Navigate to="/" replace />;
  const path = getDashboardPathForRole(user.role);
  return path ? <Navigate to={path} replace /> : <UnverifiedRoleNotice />;
}

class ErrorBoundary extends React.Component<
  { children: React.ReactNode; resetKey?: string; fallback?: React.ReactNode },
  { hasError: boolean; error: Error | null }
> {
  constructor(props: { children: React.ReactNode; resetKey?: string; fallback?: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }

  componentDidUpdate(prevProps: { resetKey?: string }) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, error: null });
    }
  }

  componentDidCatch(error: Error, errorInfo: any) {
    console.error("Uncaught UI Error:", error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      if (this.props.fallback !== undefined) {
        return this.props.fallback;
      }
      return (
        <div className="p-8 max-w-xl mx-auto my-12 bg-[var(--bg-card)] border border-[var(--status-error)]/30 rounded-3xl text-center space-y-4 shadow-[var(--shadow-card)]">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-[var(--status-error-bg)] border border-[var(--status-error)]/25 text-[var(--status-error)] flex items-center justify-center font-bold text-xl">
            ⚠️
          </div>
          <h2 className="text-lg font-black text-[var(--text-primary)]">Workspace View Exception</h2>
          <p className="text-xs font-semibold text-[var(--text-secondary)]">
            {this.state.error?.message || 'An unexpected rendering error occurred.'}
          </p>
          <button
            onClick={() => {
              this.setState({ hasError: false, error: null });
              window.location.hash = '#/dashboard';
            }}
            className="px-4 py-2 bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-white font-bold text-xs rounded-xl shadow-xs cursor-pointer transition-colors"
          >
            Return to Work Tracking
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

function RoleGuard({ allowedRoles, children }: { allowedRoles: string[]; children: React.ReactElement }) {
  const { user } = useAuthStore();
  if (!user) return <Navigate to="/" replace />;

  const normalizedUserRole = normalizeRole(user.role);
  const rawUserRole = String(user.role || '').trim();

  const isAllowed = allowedRoles.some(
    (role) => role === normalizedUserRole || role === rawUserRole || normalizeRole(role) === normalizedUserRole
  );

  if (!isAllowed) {
    const path = getDashboardPathForRole(user.role);
    return path ? <Navigate to={path} replace /> : <UnverifiedRoleNotice />;
  }
  return children;
}

function AppContent() {
  const user = useAuthStore((s) => s.user);
  const token = useAuthStore((s) => s.token);
  const initAuth = useAuthStore((s) => s.initAuth);
  const activeOrganizationId = useAuthStore((s) => s.activeOrganizationId);
  const activeOrgRole = useAuthStore((s) => s.activeOrgRole);
  const orgMemberships = useAuthStore((s) => s.orgMemberships);
  const activeView = useUIStore((s) => s.activeView);
  const initTheme = useUIStore((s) => s.initTheme);
  const sidebarExpanded = useUIStore((s) => s.sidebarExpanded);
  const setView = useUIStore((s) => s.setView);
  const projectModalOpen = useUIStore((s) => s.projectModalOpen);
  const taskModalOpen = useUIStore((s) => s.taskModalOpen);
  const setProjectModalOpen = useUIStore((s) => s.setProjectModalOpen);
  const canQuickCreateProject = canCreateOrManageProjects(
    activeOrgRole || user?.role,
    activeOrganizationId || user?.organizationId,
    orgMemberships
  );
  const loginSplashActive = useUIStore((s) => s.loginSplashActive);
  const loginSplashExiting = useUIStore((s) => s.loginSplashExiting);
  const location = useLocation();
  const navigate = useNavigate();
  const syncingFromLocationRef = useRef(false);
  const locationRef = useRef(location);
  const userRoleRef = useRef(user?.role);

  useEffect(() => {
    locationRef.current = location;
  }, [location]);

  useEffect(() => {
    userRoleRef.current = user?.role;
  }, [user?.role]);

  // Initialize theme mode and validate existing session JWT token on load
  useEffect(() => {
    initTheme();
    initAuth();
  }, []);

  // Clear cached project queries & navigation stack when user logs out
  useEffect(() => {
    if (!user || !token) {
      queryClient.removeQueries({ queryKey: ['projects'] });
      resetNavigationHistory();
    }
  }, [user, token]);

  // Track clean in-app route history (excluding auth/org-selector/redirect hops)
  useEffect(() => {
    if (!token || !user || !activeOrganizationId) return;
    recordNavigationRoute(location.pathname, location.search);
  }, [location.pathname, location.search, token, user, activeOrganizationId]);

  // Android / Capacitor hardware Back button support (respects modals/sub-views before leaving module)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const capApp = (window as any)?.Capacitor?.Plugins?.App;
    if (!capApp?.addListener) return;

    let handle: { remove?: () => Promise<void> | void } | null = null;
    Promise.resolve(
      capApp.addListener('backButton', () => {
        if (runBackInterceptors()) return;
        const loc = locationRef.current;
        const currentFull = `${loc.pathname}${loc.search || ''}`;
        const prev = getPreviousInAppRoute(currentFull);
        const dashboardFallback = getDashboardPathForRole(userRoleRef.current) || '/';

        if (prev) {
          const target = popPreviousInAppRoute(currentFull, dashboardFallback);
          navigate(target);
          return;
        }

        const isAtDashboard =
          loc.pathname === dashboardFallback ||
          loc.pathname === '/' ||
          loc.pathname.endsWith('/dashboard');

        if (!isAtDashboard && dashboardFallback !== currentFull) {
          navigate(dashboardFallback);
          return;
        }

        if (typeof capApp.minimizeApp === 'function') {
          capApp.minimizeApp();
        } else if (typeof capApp.exitApp === 'function') {
          capApp.exitApp();
        }
      })
    )
      .then((listenerHandle: any) => {
        handle = listenerHandle;
      })
      .catch(() => {});

    return () => {
      if (handle?.remove) {
        Promise.resolve(handle.remove()).catch(() => {});
      }
    };
  }, [navigate]);

  // Global intentional tap sound & haptic feedback listener
  useEffect(() => {
    return attachGlobalInteractionFeedback(() => {
      const { tapSound, soundVolume, hapticFeedback } = useUIStore.getState();
      return { tapSound, soundVolume, hapticFeedback };
    });
  }, []);

  // Universal WebRTC Incoming Call Listener across all modules
  const setupIncomingCallListener = useCallStore((s) => s.setupIncomingCallListener);
  useEffect(() => {
    if (user) {
      const currentUid = String((user as any).firebaseUid || user.uid || user.id);
      const altId = String(user.id);
      const cleanup = setupIncomingCallListener(currentUid, altId);
      return () => cleanup();
    }
  }, [user, setupIncomingCallListener]);

  // 1. Sync location.pathname -> activeView and scroll to top cleanly on route change
  useEffect(() => {
    forceUnlockAllScroll();
    window.scrollTo(0, 0);
    if (!token || !user) return;
    const matchedView = getViewFromPath(location.pathname);
    if (matchedView && matchedView !== activeView) {
      syncingFromLocationRef.current = true;
      setView(matchedView);
    }
  }, [location.pathname]);

  // 2. Sync activeView -> location.pathname (when external components invoke setView directly)
  useEffect(() => {
    if (!token || !user) return;
    if (syncingFromLocationRef.current) {
      syncingFromLocationRef.current = false;
      return;
    }
    const expectedPath = getPathFromView(activeView, user.role);
    if (expectedPath && location.pathname !== expectedPath && getViewFromPath(location.pathname) !== activeView) {
      navigate(expectedPath);
    }
  }, [activeView]);

  const isSplashVisible = loginSplashActive;
  const isSplashExiting = loginSplashExiting;

  if (isSplashVisible) {
    return (
      <div className={`pms-login-splash${isSplashExiting ? ' pms-splash-exiting' : ''}`}>
        <div className="pms-splash-inner">
          {/* ── ICON: large, centered, on top ── */}
          <div className="pms-splash-icon-wrap">
            <img src="./logo.png" alt="PMS" className="pms-splash-icon" />
          </div>

          {/* ── TEXT: stacked center-aligned below icon ── */}
          <div className="pms-splash-text-block">
            <p className="pms-splash-line1">
              <span className="pms-splash-reveal pms-splash-delay-1">Project Management</span>
            </p>
            <p className="pms-splash-line2">
              <span className="pms-splash-reveal pms-splash-delay-2">System</span>
            </p>
          </div>

          {/* ── PROGRESS BAR ── */}
          <div className="pms-splash-bar-wrap">
            <div className="pms-splash-bar-track">
              <div className="pms-splash-bar-fill" />
            </div>
          </div>

          {/* ── CAPTION ── */}
          <p className="pms-splash-caption">LOADING WORKSPACE...</p>
        </div>
      </div>
    );
  }

  let mainContent: React.ReactNode = null;

  if (location.pathname === '/reset-password' || location.search.includes('oobCode')) {
    mainContent = (
      <Suspense fallback={<AuthPageFallback />}>
        <ResetPassword />
      </Suspense>
    );
  } else if (location.pathname === '/accept-invitation') {
    mainContent = (
      <Suspense fallback={<AuthPageFallback />}>
        <AcceptInvitation />
      </Suspense>
    );
  } else if (location.pathname === '/register-organization') {
    mainContent = (
      <Suspense fallback={<AuthPageFallback />}>
        <RegisterOrganization />
      </Suspense>
    );
  } else if (!token || !user) {
    mainContent = <Login />;
  } else if (!activeOrganizationId || location.pathname === '/select-organization') {
    mainContent = (
      <Suspense fallback={<AuthPageFallback />}>
        <OrgSelector />
      </Suspense>
    );
  } else {
    const isMessagesPage = location.pathname === '/messages';
    mainContent = (
      <div className={`relative ${isMessagesPage ? 'fixed inset-0 h-[100dvh] max-h-[100dvh] overflow-hidden overscroll-none' : 'min-h-screen overflow-x-hidden'}`}>
        {/* Pure Uniform Background Layer */}
        <div className="animated-bg" />

        {/* Core Shell Structure */}
        <div className="flex">
          {/* Sidebar */}
          <ErrorBoundary resetKey={location.pathname} fallback={null}>
            <Sidebar />
          </ErrorBoundary>

          {/* Content Wrapper */}
          <div 
            className={`flex-1 flex flex-col ${isMessagesPage ? 'h-[100dvh] max-h-[100dvh] overflow-hidden overscroll-none' : 'min-h-screen overflow-x-hidden'} max-w-full transition-[padding] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${sidebarExpanded ? 'lg:pl-[286px]' : 'lg:pl-[88px]'} pl-0 print:p-0 print:m-0 print:pl-0`}
          >
            {/* Header Frosted Navbar */}
            <ErrorBoundary resetKey={location.pathname} fallback={null}>
              <Navbar />
            </ErrorBoundary>

            {/* Mobile Bottom Navigation Dock */}
            <ErrorBoundary resetKey={location.pathname} fallback={null}>
              <MobileBottomNav />
            </ErrorBoundary>

            {/* Mobile Quick Create Project FAB (Admin & Team Lead across workspace pages) */}
            <QuickCreateFab
              visible={canQuickCreateProject && !isMessagesPage && !projectModalOpen && !taskModalOpen}
              onClick={() => setProjectModalOpen(true)}
              ariaLabel="Quick Create Project"
            />

            <main className={`flex-1 min-w-0 max-w-full print:p-0 print:m-0 print:pt-0 print:max-w-none ${
              isMessagesPage
                ? 'w-full max-w-none flex flex-col h-[calc(100dvh-3.5rem)] max-h-[calc(100dvh-3.5rem)] mt-14 p-0 sm:p-2 overflow-hidden overscroll-none'
                : 'main-workspace-frame overflow-x-hidden px-3 sm:px-6 md:px-8 pb-24 sm:pb-20 lg:pb-12 w-full max-w-7xl mx-auto'
            }`}>
              <ErrorBoundary resetKey={location.pathname}>
                <motion.div
                  key={location.pathname}
                  initial={{ opacity: 0, y: isMessagesPage ? 0 : 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: MOTION_DURATIONS.page, ease: MOTION_EASE }}
                  className={`w-full ${isMessagesPage ? 'h-full' : ''}`}
                >
                  <Suspense fallback={<PageLoadingSkeleton />}>
                    <Routes location={location}>
                      <Route path="/" element={<RoleDashboardRedirect />} />
                      <Route path="/dashboard" element={<RoleDashboardRedirect />} />
                      <Route path="/admin/dashboard" element={<RoleGuard allowedRoles={['ROLE_ADMIN', 'admin']}><AdminDashboard /></RoleGuard>} />
                      <Route path="/admin-dashboard" element={<RoleGuard allowedRoles={['ROLE_ADMIN', 'admin']}><Navigate to="/admin/dashboard" replace /></RoleGuard>} />
                      <Route path="/team-lead/dashboard" element={<RoleGuard allowedRoles={['ROLE_MANAGER', 'ROLE_TEAM_LEAD', 'teamLeader', 'team_leader', 'manager']}><TeamLeaderDashboard /></RoleGuard>} />
                      <Route path="/team-leader-dashboard" element={<RoleGuard allowedRoles={['ROLE_MANAGER', 'ROLE_TEAM_LEAD', 'teamLeader', 'team_leader', 'manager']}><Navigate to="/team-lead/dashboard" replace /></RoleGuard>} />
                      <Route path="/employee/dashboard" element={<RoleGuard allowedRoles={['ROLE_EMPLOYEE', 'employee']}><EmployeeDashboard /></RoleGuard>} />
                      <Route path="/employee-dashboard" element={<RoleGuard allowedRoles={['ROLE_EMPLOYEE', 'employee']}><Navigate to="/employee/dashboard" replace /></RoleGuard>} />
                      
                      {/* Common Modules */}
                      <Route path="/projects" element={<Projects />} />
                      <Route path="/my-projects" element={<Projects />} />
                      <Route path="/tasks" element={<Tasks />} />
                      <Route path="/my-tasks" element={<Tasks />} />
                      <Route path="/boards" element={<Boards />} />
                      <Route path="/calendar" element={<Calendar />} />
                      <Route path="/timeline" element={<Timeline />} />
                      <Route path="/time-tracking" element={<Timeline />} />
                      <Route path="/teams" element={<Teams />} />
                      <Route path="/messages" element={<Messages />} />
                      <Route path="/reports" element={<Reports />} />
                      <Route path="/settings" element={<Settings />} />
                      <Route path="/profile" element={<Profile />} />
                      <Route path="/documents" element={<Documents />} />
                      <Route path="/workspace-activity" element={<WorkspaceActivity />} />

                      {/* User / Employee Directory (Available to all organization members) */}
                      <Route path="/users" element={<RoleGuard allowedRoles={['ROLE_ADMIN', 'ROLE_MANAGER', 'ROLE_TEAM_LEAD', 'ROLE_EMPLOYEE', 'admin', 'teamLeader', 'employee', 'manager']}><UserManagementView /></RoleGuard>} />
                      <Route path="/admin/users" element={<RoleGuard allowedRoles={['ROLE_ADMIN', 'ROLE_MANAGER', 'ROLE_TEAM_LEAD', 'ROLE_EMPLOYEE', 'admin', 'teamLeader', 'employee', 'manager']}><UserManagementView /></RoleGuard>} />
                      <Route path="/roles" element={<RoleGuard allowedRoles={['ROLE_ADMIN']}><RolesPermissionsView /></RoleGuard>} />
                      <Route path="/admin/roles" element={<RoleGuard allowedRoles={['ROLE_ADMIN']}><RolesPermissionsView /></RoleGuard>} />
                      <Route path="/organization" element={<RoleGuard allowedRoles={['ROLE_ADMIN']}><OrganizationSettingsView /></RoleGuard>} />
                      <Route path="/admin/organization" element={<RoleGuard allowedRoles={['ROLE_ADMIN']}><OrganizationSettingsView /></RoleGuard>} />
                      <Route path="/audit-logs" element={<RoleGuard allowedRoles={['ROLE_ADMIN', 'ROLE_MANAGER']}><AuditLogsView /></RoleGuard>} />
                      <Route path="/admin/audit-logs" element={<RoleGuard allowedRoles={['ROLE_ADMIN', 'ROLE_MANAGER']}><AuditLogsView /></RoleGuard>} />

                      {/* Role Specific Modules */}
                      <Route path="/team-tracking" element={<RoleGuard allowedRoles={['ROLE_MANAGER', 'ROLE_ADMIN']}><TeamWorkTracking /></RoleGuard>} />
                      <Route path="/employee/:id/work-profile" element={<RoleGuard allowedRoles={['ROLE_MANAGER', 'ROLE_ADMIN']}><EmployeeWorkProfilePage /></RoleGuard>} />
                      <Route path="/step-verification" element={<RoleGuard allowedRoles={['ROLE_MANAGER', 'ROLE_ADMIN', 'admin', 'teamLeader', 'team_leader', 'manager', 'ROLE_TEAM_LEAD']}><StepVerificationDashboard /></RoleGuard>} />
                      <Route path="/reviews" element={<RoleGuard allowedRoles={['ROLE_MANAGER', 'ROLE_ADMIN', 'admin', 'teamLeader', 'team_leader', 'manager', 'ROLE_TEAM_LEAD']}><TaskReviews /></RoleGuard>} />
                      <Route path="/performance" element={<RoleGuard allowedRoles={['ROLE_EMPLOYEE', 'employee', 'ROLE_MANAGER', 'ROLE_ADMIN', 'admin']}><MyPerformance /></RoleGuard>} />
                      <Route path="/select-organization" element={<OrgSelector />} />

                      <Route path="*" element={<RoleDashboardRedirect />} />
                    </Routes>
                  </Suspense>
                </motion.div>
              </ErrorBoundary>
            </main>
          </div>
        </div>

        {/* Floating Utilities */}
        <Suspense fallback={null}>
          <CommandPalette />
          <VoiceController />
          <PomodoroTimer />
          <TaskDetailModal />
          <CreateProjectModal />
          <CreateTaskModal />
        </Suspense>
      </div>
    );
  }

  return (
    <>
      {mainContent}
      <IncomingCallPopup />
      <Suspense fallback={null}>
        <ActiveVideoCallModal />
      </Suspense>
      <LuxuryToast />
      <SignOutConfirmModal />
    </>
  );
}

export default function App() {
  if (NETWORK_CONFIG_ERROR && !isNativeCapacitor()) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg-primary)] text-[var(--text-primary)] p-6">
        <div className="max-w-md w-full p-6 rounded-2xl border border-rose-500/30 bg-[var(--bg-card)] shadow-[var(--shadow-card)] space-y-3 text-center">
          <h1 className="text-base font-bold text-rose-500">Secure Connection Configuration Error</h1>
          <p className="text-xs text-[var(--text-secondary)]">{NETWORK_CONFIG_ERROR}</p>
        </div>
      </div>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <ErrorBoundary>
        <QueryClientProvider client={queryClient}>
          <LiveRefreshProvider>
            <GlobalCommunicationSyncProvider>
              <AppContent />
            </GlobalCommunicationSyncProvider>
          </LiveRefreshProvider>
        </QueryClientProvider>
      </ErrorBoundary>
    </MotionConfig>
  );
}
