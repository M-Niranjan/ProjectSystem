import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { CheckSquare, X, Plus, Sparkles, User, Folder, Clock } from 'lucide-react';
import { useUIStore } from '../store/useUIStore';
import api from '../services/api';
import { dispatchNotificationAlert } from '../services/notificationService';
import { useScrollLock } from '../hooks/useScrollLock';
import { useEscapeKey } from '../hooks/useEscapeKey';
import LuxurySelect from './common/LuxurySelect';

export default function CreateTaskModal() {
  const { taskModalOpen, setTaskModalOpen, selectedProjectId, preselectedStatus, isTaskEditMode, editingTask, showToast } = useUIStore();

  // Lock background scroll when Create Task modal is open
  useScrollLock(taskModalOpen);
  useEscapeKey(taskModalOpen, () => setTaskModalOpen(false));

  const [title, setTitle] = useState('');
  const [titleError, setTitleError] = useState<string | null>(null);
  const [shakeTitle, setShakeTitle] = useState(false);
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState('TO_DO');
  const [priority, setPriority] = useState('MEDIUM');
  const [dueDate, setDueDate] = useState('2026-07-20');
  const [estimatedTime, setEstimatedTime] = useState(4.0);
  const [activeProjectId, setActiveProjectId] = useState<number | null>(null);
  const [assigneeId, setAssigneeId] = useState<number | null>(null);
  const [dependencyId, setDependencyId] = useState<number | null>(null);
  const [allocationPercent, setAllocationPercent] = useState<number>(100);

  const [projectsList, setProjectsList] = useState<any[]>([]);
  const [usersList, setUsersList] = useState<any[]>([]);
  const [existingTasks, setExistingTasks] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [aiAnalyzing, setAiAnalyzing] = useState(false);

  // Load projects, members and tasks
  const loadFormData = async () => {
    try {
      const projRes = await api.get('/api/projects');
      setProjectsList(projRes.data);
      setActiveProjectId(selectedProjectId || null);

      const userRes = await api.get('/api/teams');
      // System Administrator manages the portal only - filter out ROLE_ADMIN from task assignment dropdown
      const assignableUsers = (userRes.data || []).filter((u: any) => u.role !== 'ROLE_ADMIN' && !u.role?.includes('ADMIN'));
      setUsersList(assignableUsers);
      if (assignableUsers.length > 0 && assignableUsers[0]?.id !== undefined) {
        setAssigneeId(assignableUsers[0].id);
      }

      const tasksRes = await api.get('/api/tasks');
      setExistingTasks(tasksRes.data || []);
    } catch (err) {
      setProjectsList([]);
      setActiveProjectId(selectedProjectId || null);
      setUsersList([]);
      setAssigneeId(null);
    }
  };

  useEffect(() => {
    if (taskModalOpen) {
      loadFormData();
      if (isTaskEditMode && editingTask) {
        setTitle(editingTask.title);
        setDescription(editingTask.description);
        setStatus(editingTask.status);
        setPriority(editingTask.priority);
        setEstimatedTime(editingTask.estimatedTime);
        setDueDate(editingTask.dueDate);
        setAssigneeId(editingTask.assignee ? editingTask.assignee.id : null);
        setActiveProjectId(editingTask.project ? editingTask.project.id : null);
        setDependencyId(editingTask.dependencyId || null);
        setAllocationPercent(editingTask.allocationPercent || 100);
      } else {
        setTitle('');
        setDescription('');
        setStatus(preselectedStatus || 'TO_DO');
        setPriority('MEDIUM');
        setEstimatedTime(4.0);
        setDueDate('2026-07-20');
        setAssigneeId(null);
        setDependencyId(null);
        setAllocationPercent(100);
      }
    }
  }, [taskModalOpen, selectedProjectId, preselectedStatus, isTaskEditMode, editingTask]);

  // AI assistant prediction trigger on description shift
  const handleDescriptionBlur = async () => {
    if (!description.trim() || description.length < 10) return;
    setAiAnalyzing(true);
    try {
      const response = await api.post('/api/tasks/ai/predict-priority', { description });
      if (response.data) {
        setPriority(response.data);
      }
      
      const responseDuration = await api.post('/api/tasks/ai/estimate-duration', { description });
      if (responseDuration.data) {
        setEstimatedTime(Number(responseDuration.data));
      }
    } catch (err) {
      // Mock prediction fallback
      if (description.toLowerCase().includes('crash') || description.toLowerCase().includes('broken')) {
        setPriority('CRITICAL');
        setEstimatedTime(1.5);
      } else if (description.toLowerCase().includes('ui') || description.toLowerCase().includes('css')) {
        setPriority('LOW');
        setEstimatedTime(3.0);
      }
    } finally {
      setAiAnalyzing(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setTitleError('Task title is required');
      setShakeTitle(true);
      setTimeout(() => setShakeTitle(false), 450);
      return;
    }
    if (!activeProjectId) {
      showToast('Please select a project for this task', 'warning');
      return;
    }

    setLoading(true);
    const payload = {
      title,
      description,
      status: status,
      priority,
      dueDate,
      estimatedTime,
      actualTime: isTaskEditMode && editingTask ? editingTask.actualTime : 0.0,
      dependencyId,
      allocationPercent,
      project: { id: activeProjectId },
      assignee: assigneeId ? { id: assigneeId } : null
    };

    try {
      if (isTaskEditMode && editingTask) {
        await api.put(`/api/tasks/${editingTask.id}`, payload);
        dispatchNotificationAlert({
          title: 'Task Details Updated by Team Leader',
          message: `Team Leader updated task "${title}".`,
          type: 'TASK_UPDATED',
          recipientId: 'ALL'
        });
      } else {
        await api.post('/api/tasks', payload);
        const assignedMember = usersList.find(u => u.id === assigneeId);
        dispatchNotificationAlert({
          title: 'New Task Assigned by Team Leader',
          message: `Team Leader assigned task "${title}"${assignedMember ? ` to ${assignedMember.name}` : ''}.`,
          type: 'TASK_ASSIGNED',
          recipientId: 'ALL'
        });
      }
      window.dispatchEvent(new Event('task-created'));
      showToast(isTaskEditMode ? `Task "${title}" updated.` : `Task "${title}" created.`, 'success');
      setTaskModalOpen(false);
      resetForm();
    } catch (err: any) {
      console.error('Failed to save task:', err);
      const errMsg = err?.response?.data?.message || err?.response?.data || 'Unable to save task. Please try again.';
      showToast(typeof errMsg === 'string' ? errMsg : 'Unable to save task.', 'error');
    } finally {
      setLoading(false);
    }
  };

  const resetForm = () => {
    setTitle('');
    setDescription('');
    setPriority('MEDIUM');
    setDueDate('2026-07-20');
    setEstimatedTime(4.0);
  };

  return (
    <AnimatePresence>
      {taskModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 touch-none overscroll-contain select-none">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setTaskModalOpen(false)}
            className="absolute inset-0 bg-slate-950/40 backdrop-blur-sm touch-none overscroll-none"
          ></motion.div>

          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 12 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="glass-modal w-full max-w-md max-h-[88vh] overflow-y-auto p-4 sm:p-6 relative z-50 rounded-2xl sm:rounded-3xl modal-dialog-contain overscroll-contain"
          >
            <button
              type="button"
              onClick={() => setTaskModalOpen(false)}
              className="absolute top-3 right-3 sm:top-4 sm:right-4 min-w-[44px] min-h-[44px] sm:min-w-9 sm:min-h-9 flex items-center justify-center rounded-full bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-color)] cursor-pointer transition-colors"
              title="Close"
              aria-label="Close modal"
            >
              <X className="w-4.5 h-4.5" />
            </button>

            <h2 className="text-md font-black text-slate-800 dark:text-white flex items-center gap-2 mb-4">
              <CheckSquare className="w-5 h-5 text-blue-500" /> {isTaskEditMode ? 'Edit Task Parameters' : 'Create Workspace Task'}
            </h2>

            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              <div className="space-y-1">
                <div className="flex justify-between items-center">
                  <label className="text-[10px] font-black uppercase text-slate-500 dark:text-slate-400 tracking-wider">Task Title</label>
                  <span className="text-[9px] font-semibold text-rose-500 dark:text-rose-400">Required</span>
                </div>
                <input
                  type="text"
                  placeholder="e.g. Integrate Auth Token verification"
                  value={title}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    if (titleError) setTitleError(null);
                  }}
                  className={`w-full px-4 py-2.5 bg-slate-50 dark:bg-white/5 rounded-xl text-slate-900 dark:text-white outline-none font-semibold text-xs transition-all duration-200 ${
                    titleError
                      ? 'border border-rose-500/80 ring-2 ring-rose-500/25 dark:ring-rose-500/35 bg-rose-50/20 dark:bg-rose-950/20 shadow-[0_0_15px_rgba(244,63,94,0.18)]'
                      : 'border border-slate-200 dark:border-white/10 focus:border-blue-500'
                  } ${shakeTitle ? 'animate-shake' : ''}`}
                />
                <AnimatePresence>
                  {titleError && (
                    <motion.div
                      initial={{ opacity: 0, y: -4, scale: 0.96 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -4, scale: 0.96 }}
                      className="mt-1.5 px-3 py-1.5 rounded-lg bg-rose-500/10 dark:bg-rose-500/15 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs font-semibold flex items-center justify-between shadow-xs"
                    >
                      <div className="flex items-center gap-2">
                        <span className="relative flex h-2 w-2 shrink-0">
                          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75" />
                          <span className="relative inline-flex rounded-full h-2 w-2 bg-rose-500" />
                        </span>
                        <span className="text-[11px] font-medium">{titleError}</span>
                      </div>
                      <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-600 dark:text-rose-300">
                        Required
                      </span>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              <div className="space-y-1">
                <div className="flex justify-between items-center">
                  <label className="text-[10px] font-black uppercase text-slate-500 dark:text-slate-400 tracking-wider">Description</label>
                  {aiAnalyzing && (
                    <span className="text-[8px] font-black text-blue-500 uppercase tracking-widest flex items-center gap-1">
                      <Sparkles className="w-3 h-3 animate-spin" /> AI analyzing description...
                    </span>
                  )}
                </div>
                <textarea
                  placeholder="Describe task parameters (AI analyzes on field blur...)"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  onBlur={handleDescriptionBlur}
                  className="w-full px-4 py-2.5 bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10 rounded-xl text-slate-900 dark:text-white outline-none focus:border-blue-500 transition-all font-semibold text-xs h-20 resize-none"
                ></textarea>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[10px] font-black uppercase text-slate-500 dark:text-slate-400 tracking-wider flex items-center gap-1">
                    <Folder className="w-3.5 h-3.5 text-blue-500" /> Project Workspace
                  </label>
                  <LuxurySelect
                    value={activeProjectId || ''}
                    onChange={(val) => setActiveProjectId(val ? Number(val) : null)}
                    placeholder="Select Workspace..."
                    options={projectsList.map(p => ({
                      value: String(p.id),
                      label: p.name,
                      icon: <Folder className="w-3.5 h-3.5 text-blue-500" />
                    }))}
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-black uppercase text-slate-500 dark:text-slate-400 tracking-wider flex items-center gap-1">
                    <User className="w-3.5 h-3.5 text-blue-500" /> Assignee
                  </label>
                  <LuxurySelect
                    value={assigneeId || ''}
                    onChange={(val) => setAssigneeId(val ? Number(val) : null)}
                    placeholder="Unassigned"
                    options={[
                      { value: '', label: 'Unassigned' },
                      ...usersList.map(u => ({
                        value: String(u.id),
                        label: u.name,
                        subLabel: u.designation ? u.designation.replace(/Devoloper/g, 'Developer') : undefined,
                        icon: <User className="w-3.5 h-3.5 text-indigo-400" />
                      }))
                    ]}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[10px] font-black uppercase text-slate-500 dark:text-slate-400 tracking-wider">Priority</label>
                  <LuxurySelect
                    value={priority}
                    onChange={(val) => setPriority(val)}
                    options={[
                      { value: 'LOW', label: 'Low', subLabel: 'Minor enhancement', badge: 'LOW', badgeColor: 'bg-slate-500/20 text-slate-400' },
                      { value: 'MEDIUM', label: 'Medium', subLabel: 'Standard ticket', badge: 'MED', badgeColor: 'bg-blue-500/20 text-blue-400' },
                      { value: 'HIGH', label: 'High', subLabel: 'Important milestone', badge: 'HIGH', badgeColor: 'bg-amber-500/20 text-amber-400' },
                      { value: 'CRITICAL', label: 'Critical', subLabel: 'Blocker / urgent issue', badge: 'CRIT', badgeColor: 'bg-rose-500/20 text-rose-400' }
                    ]}
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-black uppercase text-slate-500 dark:text-slate-400 tracking-wider flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 text-amber-500" /> Est Hours
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    value={estimatedTime}
                    onChange={(e) => setEstimatedTime(Number(e.target.value))}
                    className="w-full px-4 py-2 bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10 rounded-xl text-slate-900 dark:text-white outline-none focus:border-blue-500 transition-all font-semibold text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[10px] font-black uppercase text-slate-500 dark:text-slate-400 tracking-wider">Status (Stage)</label>
                  <LuxurySelect
                    value={status}
                    onChange={(val) => setStatus(val)}
                    options={[
                      { value: 'BACKLOG', label: 'Backlog', subLabel: 'Ideation & backlog' },
                      { value: 'TO_DO', label: 'To Do', subLabel: 'Ready for sprint queue' },
                      { value: 'IN_PROGRESS', label: 'In Progress', subLabel: 'Active development' },
                      { value: 'TESTING', label: 'Testing', subLabel: 'QA & validation gate' },
                      { value: 'REVIEW', label: 'Review', subLabel: 'Peer review & audit' },
                      { value: 'COMPLETED', label: 'Completed', subLabel: 'Delivered & verified' }
                    ]}
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-black uppercase text-slate-500 dark:text-slate-400 tracking-wider">Due Date</label>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full px-4 py-2 bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10 rounded-xl text-slate-900 dark:text-white outline-none focus:border-blue-500 transition-all font-semibold text-xs"
                  />
                </div>
              </div>

              {/* PDF Spec Modules: Task Dependency Graph & Resource Capacity Allocation */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[10px] font-black uppercase text-slate-500 dark:text-slate-400 tracking-wider flex items-center gap-1">
                    🔗 Precedent Dependency
                  </label>
                  <LuxurySelect
                    value={dependencyId || ''}
                    onChange={(val) => setDependencyId(val ? Number(val) : null)}
                    placeholder="No Precedent Task"
                    options={[
                      { value: '', label: 'No Precedent Task' },
                      ...existingTasks
                        .filter(t => !editingTask || t.id !== editingTask.id)
                        .map(t => ({
                          value: String(t.id),
                          label: t.title,
                          subLabel: t.status ? t.status.replace('_', ' ') : undefined
                        }))
                    ]}
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-semibold uppercase text-[var(--text-secondary)] tracking-wider flex items-center gap-1">
                    Resource Allocation %
                  </label>
                  <input
                    type="number"
                    min="10"
                    max="200"
                    step="10"
                    value={allocationPercent}
                    onChange={(e) => setAllocationPercent(Number(e.target.value))}
                    className="w-full px-4 py-2 bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10 rounded-xl text-slate-900 dark:text-white outline-none focus:border-blue-500 transition-all font-semibold text-xs"
                    placeholder="e.g. 50% or 100%"
                  />
                </div>
              </div>

              <div className="flex gap-3 justify-end pt-4 mt-6">
                <button
                  type="button"
                  onClick={() => setTaskModalOpen(false)}
                  className="min-h-[42px] px-4 py-2 bg-[var(--bg-secondary)] border border-[var(--border-color)] rounded-xl hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] font-bold text-xs cursor-pointer transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="min-h-[42px] px-5 py-2 bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-white rounded-xl font-bold text-xs cursor-pointer shadow-sm transition-all active:scale-98 disabled:opacity-50"
                >
                  {loading ? 'Saving...' : (isTaskEditMode ? 'Save Changes' : 'Create Task')}
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
