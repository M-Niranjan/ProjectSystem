const prefetched = new Set<string>();

const ROUTE_IMPORTERS: Record<string, () => Promise<unknown>> = {
  dashboard: () => import('../pages/Dashboard'),
  projects: () => import('../pages/Projects'),
  'my-projects': () => import('../pages/Projects'),
  tasks: () => import('../pages/Tasks'),
  'my-tasks': () => import('../pages/Tasks'),
  boards: () => import('../pages/Boards'),
  calendar: () => import('../pages/Calendar'),
  timeline: () => import('../pages/Timeline'),
  'time-tracking': () => import('../pages/Timeline'),
  teams: () => import('../pages/Teams'),
  messages: () => import('../pages/Messages'),
  reports: () => import('../pages/Reports'),
  settings: () => import('../pages/Settings'),
  profile: () => import('../pages/Profile'),
  documents: () => import('../pages/Documents'),
  'step-verification': () => import('../pages/StepVerificationDashboard'),
  'team-tracking': () => import('../pages/TeamWorkTracking'),
  reviews: () => import('../pages/TaskReviews'),
  performance: () => import('../pages/MyPerformance'),
  'workspace-activity': () => import('../pages/WorkspaceActivity'),
  users: () => import('../pages/AdminViews'),
  roles: () => import('../pages/AdminViews'),
  organization: () => import('../pages/AdminViews'),
  'audit-logs': () => import('../pages/AdminViews'),
};

/**
 * Idempotently prefetches a lazy route chunk on hover/focus/touch so navigation is instant.
 */
export function prefetchRoute(viewOrPath: string): void {
  const key = String(viewOrPath || '').replace(/^\//, '').toLowerCase();
  if (!key || prefetched.has(key)) return;
  const loader = ROUTE_IMPORTERS[key];
  if (!loader) return;
  prefetched.add(key);
  loader().catch(() => {
    prefetched.delete(key);
  });
}
