import { getAvatarByName, resolveAvatar } from '../services/avatar';
import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckSquare,
  Plus,
  Search,
  Calendar,
  Users,
  Clock,
  Info,
  ArrowUpRight,
  Check,
  Eye,
  Pencil,
  X,
  LayoutGrid,
  List,
  UserCheck,
  UserPlus,
  ChevronDown,
  AlertCircle,
  Filter,
  Layers,
  MoreHorizontal,
  FolderGit2,
  Trash2,
  MessageSquare
} from 'lucide-react';
import api from '../services/api';
import { useUIStore } from '../store/useUIStore';
import { useAuthStore } from '../store/useAuthStore';
import { formatRoleName } from '../services/authRoles';
import { useScrollLock } from '../hooks/useScrollLock';
import { useEscapeKey } from '../hooks/useEscapeKey';
import { useLiveRefresh } from '../hooks/useLiveRefresh';

interface Task {
  id: number;
  title: string;
  description: string;
  status: string;
  priority: string;
  dueDate: string;
  estimatedTime: number;
  actualTime: number;
  dependencyId?: number;
  allocationPercent?: number;
  subtasksCount?: number;
  completedSubtasksCount?: number;
  commentsCount?: number;
  dependenciesCount?: number;
  assignee?: { id: number; name: string; profilePhoto?: string; email?: string };
  project?: { id: number; name: string; title?: string };
}

interface TeamMember {
  id: number;
  name: string;
  role: string;
  designation?: string;
  profilePhoto?: string;
}

function formatDisplayDate(dateStr?: string) {
  if (!dateStr) return '—';
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  } catch {
    return dateStr;
  }
}

export default function Tasks() {
  const { selectedProjectId, setTaskModalOpen, showToast } = useUIStore();
  const { user } = useAuthStore();
  const isTeamLeader = user?.role === 'ROLE_ADMIN' || user?.role === 'ROLE_MANAGER';

  const [tasks, setTasks] = useState<Task[]>([]);
  const [projectsList, setProjectsList] = useState<any[]>([]);
  const [teamMembers, setTeamMembers] = useState<TeamMember[]>([]);

  const [activeProjectId, setActiveProjectId] = useState<number | null>(selectedProjectId);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [assigneeFilter, setAssigneeFilter] = useState<string>('ALL'); // 'ALL' | 'UNASSIGNED' | 'userId'
  const [showMyTasksOnly, setShowMyTasksOnly] = useState(false);
  const [groupByAssignee, setGroupByAssignee] = useState(false);

  const [isProjectDropdownOpen, setIsProjectDropdownOpen] = useState(false);
  const projectDropdownRef = useRef<HTMLDivElement>(null);
  const [isGridView, setIsGridView] = useState(false);

  // Close Project dropdown on click/touch anywhere outside, Escape key, or blur
  useEscapeKey(isProjectDropdownOpen, () => setIsProjectDropdownOpen(false));
  useEffect(() => {
    if (!isProjectDropdownOpen) return;
    const handleOutsidePointer = (e: Event) => {
      const target = e.target as Node | null;
      if (projectDropdownRef.current && target && !projectDropdownRef.current.contains(target)) {
        setIsProjectDropdownOpen(false);
      }
    };
    document.addEventListener('pointerdown', handleOutsidePointer, true);
    document.addEventListener('touchstart', handleOutsidePointer, true);
    return () => {
      document.removeEventListener('pointerdown', handleOutsidePointer, true);
      document.removeEventListener('touchstart', handleOutsidePointer, true);
    };
  }, [isProjectDropdownOpen]);

  // Assignee Reassignment Popover state
  const [assigningTaskId, setAssigningTaskId] = useState<number | null>(null);

  // Lock background scroll when assigning task modal is open
  useScrollLock(assigningTaskId !== null);
  useEscapeKey(assigningTaskId !== null, () => setAssigningTaskId(null));

  // Row actions menu state
  const [activeMenuTaskId, setActiveMenuTaskId] = useState<number | null>(null);
  useEscapeKey(activeMenuTaskId !== null, () => setActiveMenuTaskId(null));

  // Close active row menu on click or touch anywhere outside
  useEffect(() => {
    if (activeMenuTaskId === null) return;
    const handleCloseMenu = (e: Event) => {
      const target = e.target as HTMLElement | null;
      if (!target || !target.closest('[data-task-menu-root]')) {
        setActiveMenuTaskId(null);
      }
    };
    document.addEventListener('pointerdown', handleCloseMenu, true);
    document.addEventListener('touchstart', handleCloseMenu, true);
    return () => {
      document.removeEventListener('pointerdown', handleCloseMenu, true);
      document.removeEventListener('touchstart', handleCloseMenu, true);
    };
  }, [activeMenuTaskId]);

  // Global shortcut to focus task search with Ctrl+K / Cmd+K
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        const target = e.target as HTMLElement | null;
        if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') && target.id !== 'tasks-search-input') {
          return;
        }
        e.preventDefault();
        const searchInput = document.getElementById('tasks-search-input');
        if (searchInput) {
          searchInput.focus();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const [actionModal, setActionModal] = useState<{
    isOpen: boolean;
    task: Task | null;
    type: 'accept' | 'decline' | null;
  }>({ isOpen: false, task: null, type: null });
  const [declineReason, setDeclineReasonText] = useState('');

  // Scroll to top on mount
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, []);

  const fetchProjects = async () => {
    try {
      const res = await api.get('/api/projects');
      setProjectsList(res.data || []);
      if (!activeProjectId && res.data && res.data.length > 0) {
        // Prefer project with id 11 or containing "Project Management" or first
        const pms = res.data.find((p: any) => p.name?.toLowerCase().includes('project management') || p.id === 11);
        if (selectedProjectId) {
          setActiveProjectId(selectedProjectId);
        } else if (pms) {
          setActiveProjectId(pms.id);
        } else if (res.data[0]?.id !== undefined) {
          setActiveProjectId(res.data[0].id);
        }
      }
    } catch (err) {
      setProjectsList([]);
    }
  };

  const fetchTeamMembers = async () => {
    try {
      const res = await api.get('/api/teams');
      // System Administrator manages the portal only - filter out ROLE_ADMIN from assignment section
      const assignableMembers = (res.data || []).filter((m: any) => m.role !== 'ROLE_ADMIN' && !m.role?.includes('ADMIN'));
      setTeamMembers(assignableMembers);
    } catch (err) {
      setTeamMembers([]);
    }
  };

  const fetchTasks = async () => {
    try {
      const res = activeProjectId 
        ? await api.get(`/api/tasks/project/${activeProjectId}`)
        : await api.get('/api/tasks');
      setTasks(res.data || []);
    } catch (err) {
      setTasks([]);
    }
  };

  useEffect(() => {
    fetchProjects();
    fetchTeamMembers();
  }, []);

  useEffect(() => {
    fetchTasks();
  }, [activeProjectId]);

  useEffect(() => {
    window.addEventListener('task-created', fetchTasks);
    window.addEventListener('task-status-updated', fetchTasks);
    return () => {
      window.removeEventListener('task-created', fetchTasks);
      window.removeEventListener('task-status-updated', fetchTasks);
    };
  }, [activeProjectId]);

  // Hook into global live auto-refresh
  useLiveRefresh(fetchTasks);

  const showToastMsg = (msg: string, type: 'success' | 'error' | 'info' = 'success') => {
    showToast(msg, type);
  };

  const handleStatusChange = async (taskId: number, newStatus: string) => {
    if (newStatus === 'COMPLETED' && user?.role === 'ROLE_EMPLOYEE') {
      showToastMsg('Access Denied: Employees cannot mark tasks as COMPLETED. Submit your task for REVIEW for Team Leader approval.', 'error');
      return;
    }

    const task = tasks.find(t => t.id === taskId);
    if (!task) return;

    setTasks(tasks.map(t => t.id === taskId ? { ...t, status: newStatus } : t));

    try {
      await api.put(`/api/tasks/${taskId}`, {
        ...task,
        status: newStatus
      });
      showToastMsg(`Task "${task.title}" status set to ${newStatus.replace('_', ' ')}`);
    } catch (err) {
      console.error('Failed to update status', err);
    }
  };

  const handlePriorityChange = async (taskId: number, newPriority: string) => {
    const task = tasks.find(t => t.id === taskId);
    if (!task) return;

    setTasks(tasks.map(t => t.id === taskId ? { ...t, priority: newPriority } : t));

    try {
      await api.put(`/api/tasks/${taskId}`, {
        ...task,
        priority: newPriority
      });
      showToastMsg(`Priority for "${task.title}" updated to ${newPriority}`);
    } catch (err) {
      console.error('Failed to update priority', err);
    }
  };

  const handleReassignTask = async (taskId: number, newAssigneeId: number | null) => {
    const task = tasks.find(t => t?.id === taskId);
    if (!task) return;

    const selectedMember = teamMembers.find(m => m?.id === newAssigneeId);
    const updatedAssignee = newAssigneeId && selectedMember?.id ? {
      id: selectedMember.id,
      name: selectedMember.name,
      profilePhoto: selectedMember.profilePhoto
    } : undefined;

    setTasks(prev => prev.map(t => t.id === taskId ? { ...t, assignee: updatedAssignee } : t));
    setAssigningTaskId(null);

    try {
      const taskRes = await api.get(`/api/tasks/${taskId}`);
      const taskData = taskRes.data;
      taskData.assignee = updatedAssignee ? { id: updatedAssignee.id } : null;
      await api.put(`/api/tasks/${taskId}`, taskData);
      showToastMsg(
        updatedAssignee
          ? `Task "${task.title}" assigned to ${updatedAssignee.name}!`
          : `Task "${task.title}" marked as unassigned.`,
        'success'
      );
    } catch (err) {
      console.error('Failed to reassign task', err);
      showToastMsg('Failed to reassign task.', 'error');
    }
  };

  const confirmAccept = async () => {
    if (!actionModal.task) return;
    const task = actionModal.task;
    try {
      const taskRes = await api.get(`/api/tasks/${task.id}`);
      const taskData = taskRes.data;
      taskData.status = 'TO_DO';
      await api.put(`/api/tasks/${task.id}`, taskData);
      showToastMsg(`Task "${task.title}" accepted successfully!`, 'success');
      setActionModal({ isOpen: false, task: null, type: null });
      fetchTasks();
    } catch (err) {
      showToastMsg('Failed to accept task assignment.', 'error');
    }
  };

  const confirmDecline = async () => {
    if (!actionModal.task || !declineReason.trim()) return;
    const task = actionModal.task;
    const reason = declineReason.trim();
    try {
      const commentPayload = {
        content: `🚨 [System Log] Task Declined. Reason: ${reason}`
      };
      await api.post(`/api/tasks/${task.id}/comments`, commentPayload);

      const taskRes = await api.get(`/api/tasks/${task.id}`);
      const taskData = taskRes.data;
      taskData.status = 'BACKLOG';
      taskData.assignee = null;
      taskData.declineReason = reason;
      await api.put(`/api/tasks/${task.id}`, taskData);
      
      showToastMsg(`Declined assignment for "${task.title}". Reason logged.`, 'info');
      setActionModal({ isOpen: false, task: null, type: null });
      setDeclineReasonText('');
      fetchTasks();
    } catch (err) {
      showToastMsg('Failed to submit decline response.', 'error');
    }
  };

  const openTaskEdit = (task: Task, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setActiveMenuTaskId(null);
    setTaskModalOpen(true, task.status, true, task);
  };

  const openTaskDoubt = (task: Task, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setActiveMenuTaskId(null);
    window.dispatchEvent(new CustomEvent('open-task-detail', { detail: { ...task, focusComments: true } }));
  };

  const openTaskDetail = (task: Task, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setActiveMenuTaskId(null);
    window.dispatchEvent(new CustomEvent('open-task-detail', { detail: task }));
  };

  const handleDeleteTask = async (taskId: number, taskTitle: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setActiveMenuTaskId(null);
    if (!window.confirm(`Are you sure you want to permanently delete task "${taskTitle}"?`)) return;
    try {
      await api.delete(`/api/tasks/${taskId}`);
      showToastMsg(`Task "${taskTitle}" deleted successfully.`, 'success');
      fetchTasks();
    } catch (err) {
      showToastMsg('Failed to delete task.', 'error');
    }
  };

  // Filter tasks based on Search Query, Status, Assignee, and Role permissions
  const filteredTasks = tasks.filter(t => {
    const titleVal = t.title || '';
    const matchesSearch = titleVal.toLowerCase().includes(searchQuery.toLowerCase());
    
    const matchesStatus = statusFilter === 'ALL'
      || t.status === statusFilter
      || (statusFilter === 'TO_DO' && (t.status === 'TO_DO' || t.status === 'ACCEPTED'));
    
    // Assignee filter logic
    let matchesAssigneeFilter = true;
    if (assigneeFilter === 'UNASSIGNED') {
      matchesAssigneeFilter = !t.assignee;
    } else if (assigneeFilter !== 'ALL') {
      const selectedMember = teamMembers.find(m => String(m.id) === assigneeFilter);
      matchesAssigneeFilter = Boolean(
        t.assignee?.id === parseInt(assigneeFilter) ||
        String(t.assignee?.id) === assigneeFilter ||
        (selectedMember && t.assignee?.name?.toLowerCase() === selectedMember.name?.toLowerCase())
      );
    }

    const userCleanName = user?.name?.trim().toLowerCase();
    const userCleanEmail = user?.email?.trim().toLowerCase();
    const isAssignedToUser = Boolean(
      t.assignee &&
        (t.assignee.id === user?.id ||
          (userCleanEmail && t.assignee.email && t.assignee.email.trim().toLowerCase() === userCleanEmail) ||
          (userCleanName && t.assignee.name && t.assignee.name.trim().toLowerCase() === userCleanName))
    );

    const matchesRoleAssignee = user?.role === 'ROLE_EMPLOYEE'
      ? isAssignedToUser
      : Boolean(!showMyTasksOnly || isAssignedToUser);

    return Boolean(matchesSearch && matchesStatus && matchesAssigneeFilter && matchesRoleAssignee);
  });

  const renderStatusBadge = (status: string) => {
    const norm = status.toUpperCase().replace(/\s+/g, '_');
    if (norm === 'IN_PROGRESS') {
      return (
        <span className="inline-flex items-center px-3 py-1 rounded-full text-[10px] font-extrabold tracking-wider uppercase bg-amber-500/15 text-amber-300 border border-amber-500/30">
          IN PROGRESS
        </span>
      );
    }
    if (norm === 'COMPLETED') {
      return (
        <span className="inline-flex items-center px-3 py-1 rounded-full text-[10px] font-extrabold tracking-wider uppercase bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
          COMPLETED
        </span>
      );
    }
    if (norm === 'TO_DO' || norm === 'ACCEPTED') {
      return (
        <span className="inline-flex items-center px-3 py-1 rounded-full text-[10px] font-extrabold tracking-wider uppercase bg-blue-500/15 text-blue-400 border border-blue-500/30">
          TO DO
        </span>
      );
    }
    if (norm === 'TESTING') {
      return (
        <span className="inline-flex items-center px-3 py-1 rounded-full text-[10px] font-extrabold tracking-wider uppercase bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
          TESTING
        </span>
      );
    }
    if (norm === 'REVIEW') {
      return (
        <span className="inline-flex items-center px-3 py-1 rounded-full text-[10px] font-extrabold tracking-wider uppercase bg-purple-500/15 text-purple-300 border border-purple-500/30">
          REVIEW
        </span>
      );
    }
    return (
      <span className="inline-flex items-center px-3 py-1 rounded-full text-[10px] font-extrabold tracking-wider uppercase bg-slate-500/15 text-slate-400 border border-slate-500/20">
        {status.replace(/_/g, ' ')}
      </span>
    );
  };

  const toDoCount = tasks.filter(t => t.status === 'TO_DO' || t.status === 'ACCEPTED' || t.status === 'TODO').length;
  const inProgressCount = tasks.filter(t => t.status === 'IN_PROGRESS').length;
  const reviewCount = tasks.filter(t => t.status === 'REVIEW').length;
  const completedCount = tasks.filter(t => t.status === 'COMPLETED').length;
  const backlogCount = tasks.filter(t => t.status === 'BACKLOG').length;

  return (
    <div className="space-y-4 sm:space-y-5 pb-20 lg:pb-12 w-full min-w-0">
      {/* Workspace Tasks Header & Command Hub (z-30 ensures dropdowns always paint above sibling glass cards) */}
      <div className="relative z-30 glass-panel p-4 sm:p-5 space-y-4">
        
        {/* Tier 1: Title & Actions Hero Row */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-xl sm:text-2xl font-semibold text-[var(--text-primary)] tracking-tight">
                Workspace Tasks
              </h1>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-semibold bg-[var(--nav-active-bg)] text-[var(--accent-primary)] border border-[var(--accent-primary)]/25">
                <span className="inline-flex rounded-full h-1.5 w-1.5 bg-[var(--accent-primary)]" />
                {inProgressCount} In Progress
              </span>
            </div>
            <p className="text-xs text-[var(--text-secondary)] mt-1">
              Manage, prioritize, and track deliverables across active workspace sprints
            </p>
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3 flex-wrap self-start sm:self-auto">
            {/* Group Assignee Button for Team Leads */}
            {isTeamLeader && (
              <button
                onClick={() => setGroupByAssignee(!groupByAssignee)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all border ${
                  groupByAssignee
                    ? 'bg-blue-600 text-white border-blue-500 shadow-md shadow-blue-500/20 font-bold'
                    : 'bg-slate-100 dark:bg-[#18181B] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-[#29292D] hover:border-slate-300 dark:hover:border-[#3A3A40]'
                }`}
                title="Group Tasks by Assignee"
              >
                <Users className="w-3.5 h-3.5" />
                <span>Group Assignee</span>
              </button>
            )}

            {/* My Tasks Only Toggle */}
            {user?.role !== 'ROLE_EMPLOYEE' && (
              <div
                onClick={() => setShowMyTasksOnly(!showMyTasksOnly)}
                className="flex items-center gap-2.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-[#18181B] border border-slate-200 dark:border-[#29292D] text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer select-none hover:border-blue-500/30 transition-all"
              >
                <span>My Tasks Only</span>
                <div
                  className={`w-9 h-5 rounded-full transition-colors duration-200 relative p-0.5 inline-flex items-center ${
                    showMyTasksOnly ? 'bg-blue-600' : 'bg-slate-300 dark:bg-[#252529]'
                  }`}
                >
                  <span
                    className={`w-4 h-4 rounded-full bg-white shadow-md transform transition-transform duration-200 ease-in-out ${
                      showMyTasksOnly ? 'translate-x-4' : 'translate-x-0'
                    }`}
                  />
                </div>
              </div>
            )}

            {/* Add Task Button for Team Leads / Admins */}
            {isTeamLeader && (
              <button
                onClick={() => setTaskModalOpen(true)}
                className="px-4 py-2 rounded-lg text-white text-xs sm:text-sm font-semibold flex items-center gap-2 cursor-pointer bg-[var(--accent-solid)] hover:bg-[var(--accent-solid-hover)] shadow-xs transition-colors"
              >
                <Plus className="w-4 h-4 stroke-[2.5]" />
                <span>Add Task</span>
              </button>
            )}
          </div>
        </div>

        {/* Tier 2: Unified Command Bar & Floating Filter Dock (strictly 2 compact lines on mobile) */}
        <div className="glass-panel p-2 sm:p-2.5 flex flex-col xl:flex-row items-stretch xl:items-center justify-between gap-2 xl:gap-3">

          {/* Line 1 (Mobile): Search + View Switcher | On xl+, unwrapped via xl:contents for 1-row desktop order */}
          <div className="flex items-center gap-2 w-full xl:contents min-w-0">
            {/* Left: Search Input with ⌘K / Ctrl+K badge */}
            <div className="relative flex-1 min-w-0 xl:w-72 xl:flex-none xl:order-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-muted)] pointer-events-none" />
              <input
                id="tasks-search-input"
                type="text"
                placeholder="Search tasks by title, tag, or assignee..."
                aria-label="Search tasks by title, tag, or assignee"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full h-9 pl-9 pr-3 sm:pr-11 bg-[var(--bg-input)] border border-[var(--border-color)] rounded-lg text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--border-focus)] transition-colors font-medium"
              />
              <span className="absolute right-2.5 top-1/2 -translate-y-1/2 px-1.5 py-0.5 rounded bg-[var(--bg-secondary)] border border-[var(--border-color)] text-[10px] font-mono text-[var(--text-secondary)] pointer-events-none hidden sm:inline-block">
                ⌘K
              </span>
            </div>

            {/* Right: Compact Segmented View Switcher (sits beside Search on mobile Line 1; end of bar on desktop) */}
            <div className="flex items-center gap-0.5 bg-[var(--bg-secondary)] p-0.5 rounded-lg border border-[var(--border-color)] shrink-0 xl:order-3">
              <button
                type="button"
                onClick={() => { setIsGridView(false); setGroupByAssignee(false); }}
                aria-label="List View"
                className={`px-2.5 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1 cursor-pointer transition-colors ${
                  !isGridView && !groupByAssignee
                    ? 'bg-[var(--accent-solid)] text-white shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
                title="List View"
              >
                <List className="w-3.5 h-3.5" />
                <span className="hidden min-[360px]:inline">List</span>
              </button>
              <button
                type="button"
                onClick={() => { setIsGridView(true); setGroupByAssignee(false); }}
                aria-label="Grid View"
                className={`px-2.5 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1 cursor-pointer transition-colors ${
                  isGridView && !groupByAssignee
                    ? 'bg-[var(--accent-solid)] text-white shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
                title="Grid View"
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span className="hidden min-[360px]:inline">Grid</span>
              </button>
            </div>
          </div>

          {/* Line 2 (Mobile): Project Dropdown + Horizontally Scrollable Status Chips (no wrapping onto Line 3) */}
          <div className="flex items-center gap-2 w-full xl:flex-1 min-w-0 xl:order-2">

            {/* Project Selector Pill Dropdown (outside overflow-x-auto so menu never clips) */}
            <div ref={projectDropdownRef} className="relative shrink-0">
              <button
                type="button"
                onClick={() => setIsProjectDropdownOpen(!isProjectDropdownOpen)}
                aria-label="Filter by project"
                aria-expanded={isProjectDropdownOpen}
                className="h-9 px-2.5 sm:px-3 rounded-lg bg-[var(--bg-glass-elevated)] border border-[var(--border-glass)] hover:border-[var(--border-glass-highlight)] text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5 whitespace-nowrap shadow-xs transition-colors cursor-pointer"
              >
                <span className="w-4 h-4 rounded bg-[var(--accent-light)] border border-[var(--accent-primary)]/30 flex items-center justify-center text-[10px] text-[var(--accent-primary)] shrink-0">
                  <FolderGit2 className="w-2.5 h-2.5" />
                </span>
                <span className="truncate max-w-[92px] sm:max-w-[140px]">
                  {projectsList.find(p => p.id === activeProjectId)?.name || 'All Projects'}
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
              </button>

              {isProjectDropdownOpen && (
                <div className="absolute left-0 mt-1.5 w-60 glass-dropdown rounded-xl z-50 py-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveProjectId(null);
                      setIsProjectDropdownOpen(false);
                    }}
                    className={`w-full text-left px-3.5 py-2 text-xs font-semibold flex items-center gap-2 cursor-pointer ${
                      activeProjectId === null
                        ? 'bg-[var(--bg-active-nav)] text-[var(--accent-primary)] border-l-2 border-[var(--accent-primary)]'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <FolderGit2 className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />
                    <span>All Projects ({projectsList.length})</span>
                  </button>
                  {projectsList.map(p => (
                    <button
                      type="button"
                      key={p.id}
                      onClick={() => {
                        setActiveProjectId(p.id);
                        setIsProjectDropdownOpen(false);
                      }}
                      className={`w-full text-left px-3.5 py-2 text-xs font-semibold flex items-center gap-2 cursor-pointer ${
                        activeProjectId === p.id
                          ? 'bg-[var(--bg-active-nav)] text-[var(--accent-primary)] border-l-2 border-[var(--accent-primary)]'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <FolderGit2 className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />
                      <span className="truncate">{p.name}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Live Status Chips (scroll cleanly inline beside Project Dropdown) */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar flex-1 min-w-0 py-0.5">
              {[
                { id: 'ALL', label: `All (${tasks.length})` },
                ...(backlogCount > 0 ? [{ id: 'BACKLOG', label: `Backlog (${backlogCount})` }] : []),
                { id: 'TO_DO', label: `To Do (${toDoCount})` },
                { id: 'IN_PROGRESS', label: `In Progress (${inProgressCount})` },
                { id: 'REVIEW', label: `Review (${reviewCount})` },
                { id: 'COMPLETED', label: `Completed (${completedCount})` }
              ].map(tab => {
                const isActive = statusFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setStatusFilter(tab.id)}
                    className={`h-8 px-2.5 sm:px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap border shrink-0 ${
                      isActive
                        ? 'bg-[var(--nav-active-bg)] text-[var(--accent-primary)] border-[var(--accent-primary)]/40'
                        : 'bg-[var(--bg-card)] text-[var(--text-secondary)] border-[var(--border-color)] hover:text-[var(--text-primary)] hover:border-[var(--border-glass-highlight)]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

        </div>

      </div>

      {/* TEAM LEADER ASSIGNEE TRACKER */}
      {isTeamLeader && (
        <div className="relative z-10 glass-panel p-4 px-5 space-y-3">
          <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 tracking-wider uppercase">
            TEAM LEAD ASSIGNEE TRACKER
          </div>

          {/* Team Member Filter Chips */}
          <div className="flex items-center gap-3 flex-wrap">
            <button
              onClick={() => setAssigneeFilter('ALL')}
              className={`px-5 py-2 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                assigneeFilter === 'ALL'
                  ? 'bg-white dark:bg-[#252A38] text-slate-900 dark:text-white border border-slate-300 dark:border-[#29292D] shadow-xs'
                  : 'bg-slate-50 dark:bg-[#202024] text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-[#29292D] hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              All Members
            </button>

            <button
              onClick={() => setAssigneeFilter(assigneeFilter === 'UNASSIGNED' ? 'ALL' : 'UNASSIGNED')}
              className={`px-5 py-2 rounded-full text-xs font-medium transition-all cursor-pointer ${
                assigneeFilter === 'UNASSIGNED'
                  ? 'bg-amber-50 dark:bg-[#252A38] text-amber-800 dark:text-white border border-amber-300 dark:border-amber-500/50 shadow-xs'
                  : 'bg-slate-50 dark:bg-[#202024] text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-[#29292D] hover:border-slate-300 dark:hover:border-[#3A3A40]'
              }`}
            >
              Unassigned
            </button>

            {teamMembers.map((member) => {
              const memberTaskCount = tasks.filter(t => 
                t.assignee?.id === member.id || 
                String(t.assignee?.id) === String(member.id) ||
                (t.assignee?.name && member.name && t.assignee.name.toLowerCase() === member.name.toLowerCase())
              ).length;
              const isSelected = assigneeFilter === String(member.id);
              return (
                <button
                  key={member.id}
                  onClick={() => setAssigneeFilter(isSelected ? 'ALL' : String(member.id))}
                  className={`flex items-center gap-3 px-3.5 py-1.5 rounded-full border transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-blue-50 dark:bg-[#252A38] border-blue-400 dark:border-blue-500/60 shadow-xs'
                      : 'bg-slate-50 dark:bg-[#202024] border-slate-200 dark:border-[#29292D] hover:border-slate-300 dark:hover:border-[#3A3A40] hover:bg-slate-100 dark:hover:bg-[#252529]'
                  }`}
                >
                  <img
                    src={resolveAvatar(member.profilePhoto, member.name, (member as any).gender)}
                    alt={member.name}
                    className="w-8 h-8 rounded-full object-cover border border-slate-200 dark:border-[#29292D] shrink-0"
                  />
                  <div className="text-left">
                    <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5 leading-tight">
                      <span>{member.name}</span>
                      <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block" />
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 font-medium leading-tight mt-0.5">
                      {memberTaskCount} tasks
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Main Task Listing (Grouped by Assignee OR Grid OR Option 2 Table) */}
      {groupByAssignee ? (
        /* ================= GROUP BY ASSIGNEE WORKLOAD VIEW ================= */
        <div className="space-y-6">
          {/* Unassigned Workload Group */}
          <div className="glass-panel p-5 border border-[var(--status-warning)]/30 rounded-xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[var(--status-warning)]/20">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[var(--status-warning-bg)] text-[var(--status-warning)] flex items-center justify-center font-semibold">
                  <AlertCircle className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-[var(--status-warning)]">
                    Unassigned Tasks ({tasks.filter(t => !t.assignee).length})
                  </h3>
                  <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    Tasks pending Team Leader assignment to a specific team member.
                  </p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {tasks.filter(t => !t.assignee).map(task => (
                <div
                  key={task.id}
                  className="p-4 bg-white/70 dark:bg-[#18181B] border border-amber-500/20 rounded-2xl space-y-3 shadow-xs hover:border-amber-500/40 transition-all"
                >
                  <div className="flex justify-between items-start">
                    <span className="text-[9px] font-black px-2 py-0.5 rounded uppercase bg-amber-500/10 text-amber-500 border border-amber-500/20">
                      {task.priority} Priority
                    </span>
                    <span className="text-[9px] font-bold text-slate-400">Due: {formatDisplayDate(task.dueDate)}</span>
                  </div>

                  <div>
                    <h4 className="text-xs font-black text-slate-900 dark:text-white line-clamp-1">{task.title}</h4>
                    <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 line-clamp-2 mt-0.5">{task.description}</p>
                  </div>

                  {/* Reassign Button */}
                  <div className="pt-2 border-t border-[var(--border-color)] flex items-center justify-between">
                    <span className="text-[10px] font-semibold text-[var(--accent-primary)] truncate max-w-[120px] flex items-center gap-1">
                      <FolderGit2 className="w-3 h-3 shrink-0" />
                      <span className="truncate">{task.project?.name || 'General'}</span>
                    </span>
                    <button
                      onClick={() => setAssigningTaskId(task.id)}
                      className="px-2.5 py-1 bg-blue-600 hover:bg-blue-500 text-white rounded-xl font-bold text-[10px] flex items-center gap-1 shadow-xs cursor-pointer"
                    >
                      <UserPlus className="w-3 h-3" /> Assign Teammate
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Grouped by Team Member */}
          {teamMembers.map(member => {
            const memberTasks = filteredTasks.filter(t => 
              t.assignee?.id === member.id || 
              String(t.assignee?.id) === String(member.id) ||
              (t.assignee?.name && member.name && t.assignee.name.toLowerCase() === member.name.toLowerCase())
            );
            if (memberTasks.length === 0 && assigneeFilter !== 'ALL') return null;

            return (
              <div key={member.id} className="glass-panel p-5 border border-slate-200/50 dark:border-white/5 rounded-2xl space-y-4">
                <div className="flex items-center justify-between pb-3 border-b border-slate-200/50 dark:border-white/5">
                  <div className="flex items-center gap-3">
                    <img
                      src={resolveAvatar(member.profilePhoto, member.name, (member as any).gender)}
                      alt="avatar"
                      className="w-9 h-9 rounded-xl object-cover ring-2 ring-blue-500/30"
                    />
                    <div>
                      <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
                        {member.name}
                        <span className="text-[10px] font-extrabold px-2 py-0.5 bg-blue-500/10 text-blue-500 rounded-md uppercase">
                          {member.designation || formatRoleName(member.role, 'title')}
                        </span>
                      </h3>
                      <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        {memberTasks.length} Active Task{memberTasks.length !== 1 ? 's' : ''} Assigned
                      </p>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {memberTasks.map(task => (
                    <div
                      key={task.id}
                      onClick={() => openTaskDetail(task)}
                      className="p-4 bg-white/60 dark:bg-[#18181B] border border-slate-200/60 dark:border-white/5 rounded-2xl space-y-3 shadow-xs hover:border-blue-500/30 cursor-pointer transition-all"
                    >
                      <div className="flex justify-between items-start">
                        <span className={`text-[9px] font-black px-2 py-0.5 rounded uppercase ${
                          task.status === 'COMPLETED' ? 'bg-green-500/10 text-green-500' :
                          task.status === 'IN_PROGRESS' ? 'bg-blue-500/10 text-blue-500' :
                          'bg-slate-500/10 text-slate-400'
                        }`}>
                          {task.status.replace('_', ' ')}
                        </span>
                        <span className="text-[9px] font-bold text-slate-400">Due: {formatDisplayDate(task.dueDate)}</span>
                      </div>

                      <div>
                        <h4 className="text-xs font-black text-slate-900 dark:text-white line-clamp-1">{task.title}</h4>
                        <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 line-clamp-2 mt-0.5">{task.description}</p>
                      </div>

                      <div className="pt-2 border-t border-[var(--border-color)] flex items-center justify-between">
                        <span className="text-[10px] font-semibold text-[var(--accent-primary)] truncate max-w-[120px] flex items-center gap-1">
                          <FolderGit2 className="w-3 h-3 shrink-0" />
                          <span className="truncate">{task.project?.name || 'General'}</span>
                        </span>
                        {isTeamLeader && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setAssigningTaskId(task.id);
                            }}
                            className="px-2 py-1 bg-slate-200/60 dark:bg-white/10 hover:bg-blue-500/20 text-slate-700 dark:text-slate-300 hover:text-blue-500 rounded-lg text-[10px] font-bold transition-colors cursor-pointer"
                          >
                            Re-assign
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      ) : isGridView ? (
        /* ================= GRID VIEW ================= */
        filteredTasks.length === 0 ? (
          <div className="glass-panel p-16 text-center text-slate-400 text-xs font-bold flex flex-col items-center justify-center gap-3">
            <CheckSquare className="w-12 h-12 text-slate-300 dark:text-slate-700 animate-pulse" />
            No tasks found matching current filters.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredTasks.map(task => (
              <div
                key={task.id}
                onClick={() => openTaskDetail(task)}
                className="glass-panel glass-panel-hover p-5 flex flex-col justify-between min-h-[220px] cursor-pointer relative"
              >
                <div className="space-y-3.5">
                  <div className="flex justify-between items-start gap-2">
                    <span className={`text-[8px] font-black px-2 py-0.5 rounded uppercase ${
                      task.status === 'COMPLETED' ? 'bg-green-500/10 text-green-500' :
                      task.status === 'IN_PROGRESS' ? 'bg-blue-500/10 text-blue-500' :
                      'bg-slate-500/10 text-slate-400'
                    }`}>
                      {task.status.replace('_', ' ')}
                    </span>

                    <span className={`text-[8px] font-black px-2 py-0.5 rounded uppercase ${
                      task.priority === 'CRITICAL' ? 'bg-red-500/10 text-red-500' :
                      task.priority === 'HIGH' ? 'bg-amber-500/10 text-amber-500' :
                      'bg-blue-500/10 text-blue-500'
                    }`}>
                      {task.priority} Priority
                    </span>
                  </div>

                  <div>
                    <h3 className="text-sm font-black text-slate-800 dark:text-white line-clamp-1">{task.title}</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 line-clamp-2">{task.description}</p>
                  </div>
                </div>

                <div className="mt-4 pt-3.5 border-t border-[var(--border-color)] space-y-3">
                  <div className="flex items-center justify-between text-[10px] font-semibold text-[var(--text-muted)]">
                    <span className="text-[var(--accent-primary)] flex items-center gap-1 font-semibold truncate max-w-[150px]">
                      <FolderGit2 className="w-3 h-3 shrink-0" />
                      <span className="truncate">{task.project ? (task.project.name || task.project.title || 'General') : 'General'}</span>
                    </span>
                    <span className="flex items-center gap-1 flex-shrink-0">
                      <Calendar className="w-3 h-3" /> {formatDisplayDate(task.dueDate)}
                    </span>
                  </div>

                  <div className="flex justify-between items-center">
                    {task.assignee ? (
                      <div className="flex items-center gap-1.5">
                        <img
                          src={resolveAvatar(task.assignee.profilePhoto, task.assignee.name, (task.assignee as any).gender)}
                          alt="avatar"
                          className="w-5 h-5 rounded-full object-cover ring-1 ring-blue-500/10"
                        />
                        <span className="text-[10px] font-bold text-slate-300">{task.assignee.name}</span>
                      </div>
                    ) : (
                      <span className="text-[10px] text-slate-400 italic">Unassigned</span>
                    )}

                    <div className="flex items-center gap-2">
                      <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-slate-500/10 text-slate-500 border border-slate-500/10">
                        ⏱️ {task.actualTime || 0}h/{task.estimatedTime || 0}h
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )
      ) : (
        /* ================= OPTION 2 TABLE LIST VIEW ================= */
        <div className="bg-white dark:bg-[#18181B] backdrop-blur-xl border border-slate-200/90 dark:border-[#29292D] rounded-2xl shadow-xs dark:shadow-xl w-full">
          <div className="overflow-x-auto w-full custom-scrollbar min-h-[340px] pb-16">
            <table className="w-full text-left text-xs border-collapse min-w-[850px]">
              <thead>
                <tr className="border-b border-slate-200/90 dark:border-[#29292D] bg-slate-50/90 dark:bg-[#18181B] text-[11px] font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider">
                  <th className="py-3.5 px-4 w-24">ID</th>
                  <th className="py-3.5 px-4">Task Name</th>
                  <th className="py-3.5 px-4 w-44">Assignee</th>
                  <th className="py-3.5 px-4 w-28">Priority</th>
                  <th className="py-3.5 px-4 w-36">Status</th>
                  <th className="py-3.5 px-4 w-28">Due Date</th>
                  <th className="py-3.5 px-4 w-24 text-right pr-6">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#29292D] font-medium text-slate-700 dark:text-slate-300">
                {filteredTasks.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-14 text-center text-slate-400 font-medium">
                      No tasks found matching current filters.
                    </td>
                  </tr>
                ) : (
                  filteredTasks.map((task, taskIdx) => {
                    const initial = task.assignee ? task.assignee.name.charAt(0).toUpperCase() : '?';
                    const openUpwards = taskIdx >= Math.max(0, filteredTasks.length - 2);
                    return (
                      <tr
                        key={task.id}
                        className="hover:bg-slate-50/80 dark:hover:bg-[#252529] transition-colors group cursor-pointer"
                        onClick={() => openTaskDetail(task)}
                      >
                        <td className="py-3.5 px-4 text-slate-500 dark:text-slate-400 font-mono text-xs">
                          PM-{task.id}
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="flex flex-col gap-0.5">
                            <span className="text-slate-900 dark:text-white font-bold text-xs sm:text-sm group-hover:text-blue-500 transition-colors">
                              {task.title}
                            </span>
                            {task.project?.name && (
                              <span className="text-[10px] font-semibold text-blue-600 dark:text-blue-400 truncate max-w-[220px]">
                                {task.project.name}
                              </span>
                            )}
                          </div>
                        </td>
                        <td
                          className="py-3.5 px-4"
                          onClick={(e) => {
                            if (isTeamLeader) {
                              e.stopPropagation();
                              setAssigningTaskId(task.id);
                            }
                          }}
                        >
                          {task.assignee ? (
                            <div className="flex items-center -space-x-1.5" title={task.assignee.name}>
                              <div className="w-6 h-6 rounded-full bg-purple-600 text-white font-bold text-[10px] flex items-center justify-center ring-2 ring-white dark:ring-[#18181B] shadow-xs shrink-0">
                                {initial}
                              </div>
                              <img
                                src={resolveAvatar(task.assignee.profilePhoto, task.assignee.name, (task.assignee as any).gender)}
                                alt={task.assignee.name}
                                className="w-6 h-6 rounded-full object-cover ring-2 ring-white dark:ring-[#18181B] shadow-xs shrink-0"
                              />
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400 italic">Unassigned</span>
                          )}
                        </td>
                        <td className="py-3.5 px-4">
                          {task.priority === 'HIGH' || task.priority === 'CRITICAL' ? (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/30">
                              <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse" /> High
                            </span>
                          ) : task.priority === 'LOW' ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-slate-500/15 text-slate-600 dark:text-slate-400 border border-slate-500/30">
                              Low
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30">
                              Medium
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-4">
                          {renderStatusBadge(task.status)}
                        </td>
                        <td className="py-3.5 px-4 text-slate-500 dark:text-slate-400 font-medium text-xs whitespace-nowrap">
                          {formatDisplayDate(task.dueDate)}
                        </td>
                        <td className="py-3.5 px-4 text-right pr-6" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-end gap-1.5 text-slate-400 relative">
                            {/* 1. Direct Edit Button */}
                            <button
                              onClick={(e) => openTaskEdit(task, e)}
                              className="p-1.5 hover:text-blue-500 dark:hover:text-blue-400 hover:bg-blue-500/10 rounded-lg transition-all cursor-pointer"
                              title="Edit Task Details"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>

                            {/* 2. Options / Doubt Dropdown Button */}
                            <div data-task-menu-root className="relative">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setActiveMenuTaskId(activeMenuTaskId === task.id ? null : task.id);
                                }}
                                aria-label="Task actions"
                                className={`p-1.5 rounded-lg transition-all cursor-pointer ${
                                  activeMenuTaskId === task.id
                                    ? 'text-blue-500 bg-blue-500/15'
                                    : 'hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10'
                                }`}
                                title="More options & Doubt"
                              >
                                <MoreHorizontal className="w-4 h-4" />
                              </button>

                              {/* Interactive Luxury Dropdown Menu */}
                              {activeMenuTaskId === task.id && (
                                <div
                                  className={`absolute right-0 ${openUpwards ? 'bottom-full mb-1.5' : 'top-full mt-1.5'} w-52 bg-white dark:bg-[#18181B] backdrop-blur-2xl border border-slate-200 dark:border-blue-500/30 rounded-xl shadow-2xl z-[100] py-1.5 text-left divide-y divide-slate-100 dark:divide-[#29292D] animate-in fade-in zoom-in-95 duration-100`}
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <div className="py-1">
                                    <button
                                      onClick={(e) => openTaskEdit(task, e)}
                                      className="w-full px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-blue-600/15 hover:text-blue-600 dark:hover:text-blue-400 flex items-center gap-2.5 transition-colors cursor-pointer"
                                    >
                                      <Pencil className="w-3.5 h-3.5 text-blue-500" />
                                      <span>Edit Task Details</span>
                                    </button>
                                    <button
                                      onClick={(e) => openTaskDoubt(task, e)}
                                      className="w-full px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-amber-50 dark:hover:bg-amber-600/15 hover:text-amber-600 dark:hover:text-amber-400 flex items-center gap-2.5 transition-colors cursor-pointer"
                                    >
                                      <MessageSquare className="w-3.5 h-3.5 text-amber-500" />
                                      <span>Ask Doubt / Discuss</span>
                                    </button>
                                    <button
                                      onClick={(e) => openTaskDetail(task, e)}
                                      className="w-full px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-purple-50 dark:hover:bg-purple-600/15 hover:text-purple-600 dark:hover:text-purple-400 flex items-center gap-2.5 transition-colors cursor-pointer"
                                    >
                                      <Eye className="w-3.5 h-3.5 text-purple-500" />
                                      <span>View Steps & Evidence</span>
                                    </button>
                                  </div>

                                  {(isTeamLeader || user?.role === 'ROLE_ADMIN') && (
                                    <div className="py-1">
                                      <button
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setActiveMenuTaskId(null);
                                          setAssigningTaskId(task.id);
                                        }}
                                        className="w-full px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/5 flex items-center gap-2.5 transition-colors cursor-pointer"
                                      >
                                        <UserCheck className="w-3.5 h-3.5 text-emerald-500" />
                                        <span>Reassign Teammate</span>
                                      </button>
                                      <button
                                        onClick={(e) => handleDeleteTask(task.id, task.title, e)}
                                        className="w-full px-3.5 py-2 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/15 flex items-center gap-2.5 transition-colors cursor-pointer"
                                      >
                                        <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                                        <span>Delete Task</span>
                                      </button>
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Quick Team Member Re-assignment Modal Popover */}
      {assigningTaskId !== null && createPortal(
        <div className="fixed inset-0 z-[99999] flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4 touch-none overscroll-contain select-none">
          <div className="w-full max-w-sm max-h-[88vh] overflow-y-auto p-5 rounded-3xl glass-modal text-[var(--text-primary)] space-y-4 modal-dialog-contain overscroll-contain">
            <div className="flex items-center justify-between border-b border-[var(--border-color)] pb-3">
              <div className="flex items-center gap-2">
                <UserPlus className="w-5 h-5 text-[var(--accent-primary)]" />
                <h3 className="text-sm font-black tracking-tight">Assign Task to Teammate</h3>
              </div>
              <button
                type="button"
                onClick={() => setAssigningTaskId(null)}
                aria-label="Close modal"
                className="min-w-[44px] min-h-[44px] sm:min-w-8 sm:min-h-8 flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] rounded-lg cursor-pointer transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Select a team member to assign responsibility for this task.
            </p>

            <div className="max-h-60 overflow-y-auto space-y-1.5 pr-1">
              <button
                type="button"
                onClick={() => handleReassignTask(assigningTaskId, null)}
                className="w-full flex items-center justify-between p-2.5 rounded-lg border border-dashed border-[var(--status-warning)]/40 text-[var(--status-warning)] hover:bg-[var(--status-warning-bg)] text-xs font-semibold transition-colors cursor-pointer"
              >
                <span>Mark as Unassigned</span>
              </button>

              {teamMembers.map((member) => (
                <button
                  key={member.id}
                  onClick={() => handleReassignTask(assigningTaskId, member.id)}
                  className="w-full flex items-center justify-between p-2.5 rounded-2xl border border-slate-200/60 dark:border-white/10 hover:bg-blue-500/10 text-xs font-bold transition-all cursor-pointer group"
                >
                  <div className="flex items-center gap-2.5">
                    <img
                      src={resolveAvatar(member.profilePhoto, member.name, (member as any).gender)}
                      alt={member.name}
                      className="w-7 h-7 rounded-xl object-cover ring-1 ring-blue-500/20"
                    />
                    <div className="text-left">
                      <p className="font-black group-hover:text-blue-500 transition-colors">{member.name}</p>
                      <p className="text-[9.5px] text-slate-400 font-semibold">{member.designation || formatRoleName(member.role, 'title')}</p>
                    </div>
                  </div>
                  <span className="text-[10px] font-black px-2 py-0.5 bg-blue-500/10 text-blue-500 rounded-lg">
                    Assign →
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
