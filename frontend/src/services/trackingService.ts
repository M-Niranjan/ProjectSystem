import api from './api';
import { WorkloadLevel, BlockerItem, ActivityEvent, EmployeeProfileData } from '../store/useTrackingStore';
import { formatRoleName } from './authRoles';

// Initial mock blockers database to persist reported blockers
let MOCK_BLOCKERS: BlockerItem[] = [];

let MOCK_ACTIVITIES: ActivityEvent[] = [];

/**
 * Calculate workload level based on active tasks and deadline pressure
 */
export function calculateWorkloadLevel(activeTasksCount: number, overdueCount: number): {
  level: WorkloadLevel;
  badgeColor: string;
  warning?: string;
} {
  if (activeTasksCount >= 4 || overdueCount >= 2) {
    return {
      level: 'OVERLOADED',
      badgeColor: 'bg-rose-500/15 text-rose-600 border-rose-500/30 dark:text-rose-400',
      warning: `⚠️ High Workload Risk: ${activeTasksCount} active tasks & ${overdueCount} overdue item(s)`,
    };
  } else if (activeTasksCount === 3 || (activeTasksCount >= 2 && overdueCount === 1)) {
    return {
      level: 'HIGH',
      badgeColor: 'bg-amber-500/15 text-amber-600 border-amber-500/30 dark:text-amber-400',
      warning: activeTasksCount >= 3 ? '⚡ At Capacity: 3 active tasks assigned' : undefined,
    };
  } else if (activeTasksCount >= 1) {
    return {
      level: 'BALANCED',
      badgeColor: 'bg-emerald-500/15 text-emerald-600 border-emerald-500/30 dark:text-emerald-400',
    };
  }
  return {
    level: 'LOW',
    badgeColor: 'bg-slate-500/15 text-slate-600 border-slate-500/30 dark:text-slate-400',
  };
}

/**
 * Fetch all work tracking data (teammates, tasks, blockers, activities)
 */
export async function getTrackingOverviewData() {
  try {
    const [teamsRes, tasksRes, projectsRes] = await Promise.all([
      api.get('/api/teams'),
      api.get('/api/tasks'),
      api.get('/api/projects'),
    ]);

    let teammates = (teamsRes.data || []).filter(
      (u: any) => u.role !== 'ROLE_ADMIN' && !u.role?.includes('ADMIN')
    );

    let tasks = tasksRes.data || [];
    let projects = projectsRes.data || [];

    // Derive real activity events from actual task timestamps
    const derivedActivities: ActivityEvent[] = tasks
      .slice()
      .sort((a: any, b: any) => {
        const ta = new Date(a.updatedAt || a.createdAt || 0).getTime();
        const tb = new Date(b.updatedAt || b.createdAt || 0).getTime();
        return tb - ta;
      })
      .slice(0, 25)
      .map((t: any) => ({
        id: Number(t.id) || Date.now(),
        type: t.status === 'COMPLETED' ? 'TASK_COMPLETED' : 'STATUS_CHANGED',
        title: t.status === 'COMPLETED' ? `Completed: ${t.title}` : `Task Updated: ${t.title}`,
        description: `Status: ${t.status || 'TO_DO'}${t.project?.name ? ` • Project: ${t.project.name}` : ''}`,
        actorId: Number(t.assignee?.id || t.creator?.id || 0),
        actorName: t.assignee?.name || t.creator?.name || 'Unassigned',
        timestamp: t.completedAt || t.updatedAt || t.createdAt || new Date().toISOString(),
        taskId: t.id,
        taskTitle: t.title,
      }));

    // Map employees to tracking metrics
    const employeeProfiles: EmployeeProfileData[] = teammates.map((emp: any) => {
      const assignedTasks = tasks.filter(
        (t: any) =>
          t.assignee &&
          (t.assignee.id == emp.id ||
            (emp.email && t.assignee.email && t.assignee.email.toLowerCase() === emp.email.toLowerCase()) ||
            t.assignee.name === emp.name)
      );
      const completedTasks = assignedTasks.filter((t: any) => t.status === 'COMPLETED');
      const inProgressTasks = assignedTasks.filter((t: any) =>
        ['TO_DO', 'IN_PROGRESS', 'TESTING', 'REVIEW', 'CODE_REVIEW', 'ACCEPTED'].includes(t.status)
      );

      // Overdue tasks calculation
      const now = new Date();
      const overdueTasks = assignedTasks.filter((t: any) => {
        if (t.status === 'COMPLETED') return false;
        if (!t.dueDate) return false;
        return new Date(t.dueDate) < now;
      });

      const total = assignedTasks.length;
      const completionRate = total > 0 ? Math.round((completedTasks.length / total) * 100) : 0;
      const workloadInfo = calculateWorkloadLevel(inProgressTasks.length, overdueTasks.length);

      const empBlockers = MOCK_BLOCKERS.filter((b) => b.reporterId == emp.id || b.reporterName === emp.name);
      const empActivities = derivedActivities.filter((a) => a.actorId == emp.id || a.actorName === emp.name);

      return {
        id: emp.id,
        name: emp.name,
        role: emp.role,
        designation: emp.designation || formatRoleName(emp.role, 'title') || 'Software Engineer',
        department: emp.department || 'Engineering',
        profilePhoto: emp.profilePhoto,
        assignedTasksCount: total,
        completedTasksCount: completedTasks.length,
        inProgressTasksCount: inProgressTasks.length,
        overdueTasksCount: overdueTasks.length,
        completionRate,
        workloadLevel: workloadInfo.level,
        currentProject: emp.currentProject || projects[0]?.name || 'Unassigned',
        currentStatus: emp.currentStatus || 'ONLINE',
        warningMessage: workloadInfo.warning,
        tasksList: assignedTasks,
        blockersList: empBlockers,
        recentActivity: empActivities,
      };
    });

    return {
      employees: employeeProfiles,
      tasks,
      projects,
      blockers: MOCK_BLOCKERS,
      activities: derivedActivities,
      error: null as string | null,
    };
  } catch (err: any) {
    console.error('Error fetching tracking overview data', err);
    return {
      employees: [],
      tasks: [],
      projects: [],
      blockers: [],
      activities: [],
      error: err?.response?.data?.message || err?.message || 'Failed to load tracking metrics from server.',
    };
  }
}

export type { EmployeeProfileData };

export async function getEmployeeProfileById(id: number | string): Promise<EmployeeProfileData | null> {
  try {
    const overview = await getTrackingOverviewData();
    const targetIdStr = String(id).trim().toLowerCase();

    let emp = (overview.employees || []).find(
      (e) => String(e.id).toLowerCase() === targetIdStr || e.name.toLowerCase() === targetIdStr
    );

    if (!emp) {
      return null;
    }

    if (emp) {
      return {
        ...emp,
        tasksList: emp.tasksList || [],
        blockersList: emp.blockersList || [],
        recentActivity: emp.recentActivity || [],
      };
    }
    return null;
  } catch (err) {
    console.error('Error fetching employee profile by id:', err);
    return null;
  }
}

/**
 * Report a new Blocker
 */
export async function reportBlocker(blockerData: {
  title: string;
  description: string;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  taskId?: number;
  reporterId: number;
  reporterName: string;
}): Promise<BlockerItem> {
  const newBlocker: BlockerItem = {
    id: Date.now(),
    title: blockerData.title,
    description: blockerData.description,
    priority: blockerData.priority,
    status: 'ACTIVE',
    taskId: blockerData.taskId,
    reporterId: blockerData.reporterId,
    reporterName: blockerData.reporterName,
    createdAt: new Date().toISOString(),
  };

  MOCK_BLOCKERS.unshift(newBlocker);

  // Add activity event
  const newActivity: ActivityEvent = {
    id: Date.now(),
    type: 'BLOCKER_REPORTED',
    title: `Blocker Reported: ${newBlocker.title}`,
    description: `${blockerData.reporterName} reported a ${blockerData.priority} priority blocker.`,
    actorId: blockerData.reporterId,
    actorName: blockerData.reporterName,
    timestamp: new Date().toISOString(),
    taskId: blockerData.taskId,
  };
  MOCK_ACTIVITIES.unshift(newActivity);

  return newBlocker;
}

/**
 * Resolve a Blocker
 */
export async function resolveBlocker(blockerId: number, notes?: string): Promise<BlockerItem | null> {
  const blocker = MOCK_BLOCKERS.find((b) => b.id === blockerId);
  if (!blocker) return null;

  blocker.status = 'RESOLVED';
  blocker.resolvedAt = new Date().toISOString();
  blocker.resolutionNotes = notes || 'Resolved by Team Leader.';

  // Add activity event
  const newActivity: ActivityEvent = {
    id: Date.now(),
    type: 'BLOCKER_RESOLVED',
    title: `Blocker Resolved: ${blocker.title}`,
    description: `Team Leader resolved blocker: "${blocker.title}"`,
    actorId: 1001,
    actorName: 'Team Leader',
    timestamp: new Date().toISOString(),
    taskId: blocker.taskId,
  };
  MOCK_ACTIVITIES.unshift(newActivity);

  return blocker;
}
