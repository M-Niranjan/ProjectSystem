import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { useQueryClient } from '@tanstack/react-query';
import { FolderGit2, Star, Trash2, LayoutGrid, List, Search, Plus, Calendar, DollarSign, Users, X, Info, Check, Pencil, ChevronDown, UserPlus } from 'lucide-react';
import api from '../services/api';
import { useUIStore } from '../store/useUIStore';
import TeamMemberPickerModal from '../components/TeamMemberPickerModal';
import { useScrollLock } from '../hooks/useScrollLock';
import { useEscapeKey } from '../hooks/useEscapeKey';
import LuxurySelect from '../components/common/LuxurySelect';
import { useAuthStore } from '../store/useAuthStore';
import { canCreateOrManageProjects } from '../services/authRoles';
import {
  useProjectsQuery,
  projectsQueryKey,
  upsertProjectInCache,
  removeProjectFromCache,
  type ProjectRecord,
} from '../hooks/useProjectsQuery';

interface CurrencyOption {
  code: string;
  symbol: string;
  name: string;
}

const CURRENCIES: CurrencyOption[] = [
  { code: 'USD', symbol: '$', name: 'US Dollar' },
  { code: 'INR', symbol: '₹', name: 'Indian Rupee' },
  { code: 'EUR', symbol: '€', name: 'Euro' },
  { code: 'GBP', symbol: '£', name: 'British Pound' },
  { code: 'JPY', symbol: '¥', name: 'Japanese Yen' },
  { code: 'AED', symbol: 'AED', name: 'UAE Dirham' },
  { code: 'CAD', symbol: 'C$', name: 'Canadian Dollar' },
  { code: 'AUD', symbol: 'A$', name: 'Australian Dollar' },
];

type Project = ProjectRecord;

export default function Projects() {
  const { user, activeOrganizationId, activeOrgRole, orgMemberships } = useAuthStore();
  const canCreateProject = canCreateOrManageProjects(
    activeOrgRole || user?.role,
    activeOrganizationId || user?.organizationId,
    orgMemberships
  );

  const queryClient = useQueryClient();
  const {
    projects,
    isInitialLoading,
    isFetching,
    isError,
    refetch,
    verifiedUid,
    verifiedOrgId,
  } = useProjectsQuery();
  const [isGridView, setIsGridView] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [isModalOpen, setIsModalOpen] = useState(false);

  // Lock background scroll when create/edit project modal is open
  useScrollLock(isModalOpen);

  const [isEditMode, setIsEditMode] = useState(false);
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const { setView, setProjectModalOpen } = useUIStore();

  // Form states
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState('ACTIVE');
  const [priority, setPriority] = useState('MEDIUM');
  const [budget, setBudget] = useState('10000');
  const [selectedCurrency, setSelectedCurrency] = useState<CurrencyOption>(CURRENCIES[0]);
  const [currencyDropdownOpen, setCurrencyDropdownOpen] = useState(false);
  const [deadline, setDeadline] = useState('');
  const [colorLabel, setColorLabel] = useState('#3B82F6');
  const [memberEmail, setMemberEmail] = useState('');
  const [addedEmails, setAddedEmails] = useState<string[]>([]);
  const [isPickerOpen, setIsPickerOpen] = useState(false);

  const fetchProjects = async () => {
    await refetch();
  };

  useScrollLock(isModalOpen || isPickerOpen);
  useEscapeKey(isModalOpen && !isPickerOpen, () => setIsModalOpen(false));

  const toggleFavorite = async (id: string | number, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      const response = await api.put(`/api/projects/${id}/favorite`);
      if (response.data) {
        upsertProjectInCache(queryClient, verifiedUid, verifiedOrgId, response.data);
      }
    } catch (err) {
      console.warn('Toggle favorite warning:', err);
    }
  };

  const openEditModal = (project: Project, e: React.MouseEvent) => {
    e.stopPropagation();
    setIsEditMode(true);
    setEditingProject(project);
    setName(project.name);
    setDescription(project.description);
    setStatus(project.status);
    setPriority(project.priority);
    setBudget(project.budget.toString());
    setDeadline(project.deadline);
    setColorLabel(project.colorLabel || '#3B82F6');
    setAddedEmails([]);
    setIsModalOpen(true);
  };

  const openCreateModal = () => {
    setIsEditMode(false);
    setEditingProject(null);
    setName('');
    setDescription('');
    setStatus('ACTIVE');
    setPriority('MEDIUM');
    setBudget('10000');
    setDeadline('');
    setColorLabel('#3B82F6');
    setAddedEmails([]);
    setIsModalOpen(true);
  };

  const deleteProject = async (id: string | number, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await api.delete(`/api/projects/${id}`);
      removeProjectFromCache(queryClient, verifiedUid, verifiedOrgId, id);
      void queryClient.invalidateQueries({ queryKey: projectsQueryKey(verifiedUid, verifiedOrgId) });
    } catch (err) {
      console.warn('Delete project notice:', err);
    }
  };

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    if (isEditMode && editingProject) {
      const payload = {
        id: editingProject.id,
        name,
        description,
        status,
        priority,
        budget: parseFloat(budget),
        deadline: deadline || editingProject.deadline,
        colorLabel,
        spent: editingProject.spent,
        isFavorite: editingProject.isFavorite
      };
      try {
        const res = await api.put(`/api/projects/${editingProject.id}`, payload);
        if (res.data) {
          upsertProjectInCache(queryClient, verifiedUid, verifiedOrgId, res.data);
        }
        void queryClient.invalidateQueries({ queryKey: projectsQueryKey(verifiedUid, verifiedOrgId) });
      } catch (err) {
        console.warn('Update project warning:', err);
      }
      setIsModalOpen(false);
      return;
    }

    const payload = {
      name,
      description,
      status,
      priority,
      budget: parseFloat(budget),
      deadline: deadline || new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
      colorLabel,
      spent: 0
    };

    try {
      const response = await api.post('/api/projects', payload);
      const savedProj = response.data;
      if (savedProj) {
        upsertProjectInCache(queryClient, verifiedUid, verifiedOrgId, savedProj);
      }
      for (const email of addedEmails) {
        try {
          await api.post(`/api/projects/${savedProj.id}/members?email=${email}`);
        } catch (err) {
          console.error('Failed to add project member', email);
        }
      }
      void queryClient.invalidateQueries({ queryKey: projectsQueryKey(verifiedUid, verifiedOrgId) });
    } catch (err) {
      console.error('Failed to create project:', err);
      return;
    }

    // Reset form
    setName('');
    setDescription('');
    setStatus('ACTIVE');
    setPriority('MEDIUM');
    setBudget('10000');
    setDeadline('');
    setColorLabel('#3B82F6');
    setAddedEmails([]);
    setIsModalOpen(false);
  };

  const addMemberEmail = () => {
    if (memberEmail.trim() && memberEmail.includes('@') && !addedEmails.includes(memberEmail)) {
      setAddedEmails([...addedEmails, memberEmail.trim()]);
      setMemberEmail('');
    }
  };

  const removeAddedEmail = (email: string) => {
    setAddedEmails(addedEmails.filter(e => e !== email));
  };

  const filtered = projects.filter(p => {
    const nameVal = p.name || '';
    const descVal = p.description || '';
    const matchesSearch = nameVal.toLowerCase().includes(searchQuery.toLowerCase()) || 
                          descVal.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesStatus = statusFilter === 'ALL' || p.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  return (
    <div className="flex flex-col min-h-[calc(100vh-100px)] pb-20 lg:pb-12">
      {/* Title Header */}
      <div className="flex-shrink-0 flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-3 sm:pb-4 border-b border-slate-200/10 dark:border-white/5">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-slate-800 dark:text-white">
            Projects Portfolio
          </h1>
          <p className="text-xs sm:text-sm font-semibold text-slate-500 dark:text-slate-400 mt-1">
            Build, edit, and assign members to your enterprise workspaces.
          </p>
        </div>

        {canCreateProject && (
          <button
            type="button"
            onClick={() => setProjectModalOpen(true)}
            className="hidden sm:flex items-center justify-center gap-2 px-4 py-2.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl font-bold text-sm shadow-lg shadow-blue-500/20 cursor-pointer transition-colors flex-shrink-0"
          >
            <Plus className="w-4 h-4" /> Create Project
          </button>
        )}
      </div>

      {/* Main Content */}
      <div className="mt-4 sm:mt-5 space-y-4 sm:space-y-6">
        {/* Filters & View Switches bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white/5 border border-slate-200/50 dark:border-white/5 p-3 rounded-2xl backdrop-blur-md">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative w-full sm:w-64 md:w-72">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input
              type="text"
              placeholder="Search projects..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-4 py-2 bg-slate-100/50 dark:bg-white/5 border border-slate-200/50 dark:border-white/5 rounded-xl text-slate-800 dark:text-white outline-none focus:border-blue-500/50 transition-all font-semibold text-xs"
            />
          </div>

          {/* Status filter selection */}
          <div className="flex items-center gap-1.5 bg-[var(--bg-secondary)] border border-[var(--border-subtle)] p-1 rounded-lg overflow-x-auto max-w-full scrollbar-none no-scrollbar">
            {['ALL', 'PLANNING', 'ACTIVE', 'COMPLETED', 'ARCHIVED'].map(statusVal => (
              <button
                key={statusVal}
                onClick={() => setStatusFilter(statusVal)}
                className={`px-3 py-1.5 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                  statusFilter === statusVal
                    ? 'bg-[var(--accent-solid)] text-white shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                {statusVal}
              </button>
            ))}
          </div>
        </div>

        {/* Layout grid/list switches */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setIsGridView(true)}
            aria-label="Grid view"
            className={`w-9 h-9 flex items-center justify-center rounded-lg border border-[var(--border-subtle)] cursor-pointer transition-colors ${
              isGridView ? 'bg-[var(--accent-primary)] text-white border-transparent' : 'bg-[var(--bg-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            <LayoutGrid className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setIsGridView(false)}
            aria-label="List view"
            className={`w-9 h-9 flex items-center justify-center rounded-lg border border-[var(--border-subtle)] cursor-pointer transition-colors ${
              !isGridView ? 'bg-[var(--accent-primary)] text-white border-transparent' : 'bg-[var(--bg-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            <List className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Background sync indicator when cached projects are visible */}
      {isFetching && projects.length > 0 && (
        <div className="flex items-center gap-2 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
          Syncing workspace projects...
        </div>
      )}

      {/* Projects Presentation */}
      {isInitialLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6" aria-busy="true">
          {[1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="h-44 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)] p-5 animate-pulse space-y-3"
            >
              <div className="h-4 w-24 rounded bg-[var(--bg-hover)]" />
              <div className="h-5 w-3/4 rounded bg-[var(--bg-hover)]" />
              <div className="h-3 w-full rounded bg-[var(--bg-hover)]" />
              <div className="h-3 w-2/3 rounded bg-[var(--bg-hover)]" />
            </div>
          ))}
        </div>
      ) : isError && projects.length === 0 ? (
        <div className="flex flex-col items-center justify-center p-10 bg-rose-500/5 border border-rose-500/20 rounded-2xl text-center">
          <p className="text-sm font-bold text-rose-500">Unable to load projects right now.</p>
          <p className="text-xs text-[var(--text-secondary)] mt-1">Check your connection and retry.</p>
          <button
            type="button"
            onClick={() => void fetchProjects()}
            className="mt-4 px-4 py-2 bg-[var(--accent-solid)] text-white text-xs font-bold rounded-xl cursor-pointer hover:opacity-90 transition-opacity"
          >
            Retry
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="glass-panel p-16 text-center text-slate-400 text-sm font-bold flex flex-col items-center gap-3">
          <FolderGit2 className="w-12 h-12 text-slate-300 dark:text-slate-700 animate-pulse" />
          No projects matching your search parameters were found.
        </div>
      ) : isGridView ? (
        // Grid View layout
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filtered.map(project => {
            const pct = project.budget > 0 ? Math.round((project.spent / project.budget) * 100) : 0;
            return (
              <motion.div
                key={project.id}
                layout
                onClick={() => setView('boards', project.id as any)}
                className="glass-card-dashboard group glass-panel-hover p-6 flex flex-col justify-between h-64 cursor-pointer relative"
              >
                {/* Color label tag indicator */}
                <div
                  className="absolute top-0 left-0 right-0 h-1.5 rounded-t-2xl"
                  style={{ backgroundColor: project.colorLabel || '#3B82F6' }}
                ></div>

                <div className="space-y-4">
                  <div className="flex items-start justify-between">
                    <span className={`text-[10px] font-semibold px-2 py-0.5 rounded uppercase tracking-wide ${
                      project.status === 'COMPLETED' ? 'bg-[var(--status-success-bg)] text-[var(--status-success)]' :
                      project.status === 'PLANNING' ? 'bg-[var(--bg-secondary)] text-[var(--text-secondary)]' :
                      'bg-[var(--nav-active-bg)] text-[var(--accent-primary)]'
                    }`}>
                      {project.status}
                    </span>
                    
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={(e) => toggleFavorite(project.id, e)}
                        aria-label={project.isFavorite ? `Remove ${project.name} from favorites` : `Favorite ${project.name}`}
                        className={`p-1 rounded-lg hover:bg-[var(--bg-hover)] transition-colors cursor-pointer ${project.isFavorite ? 'text-[var(--status-warning)]' : 'text-[var(--text-muted)]'}`}
                      >
                        <Star className="w-4 h-4 fill-current" />
                      </button>
                      {canCreateProject && (
                        <>
                          <button
                            type="button"
                            onClick={(e) => openEditModal(project, e)}
                            aria-label={`Edit ${project.name}`}
                            className="p-1 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-muted)] hover:text-[var(--accent-primary)] transition-colors cursor-pointer"
                            title="Edit Project"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => deleteProject(project.id, e)}
                            aria-label={`Delete ${project.name}`}
                            className="p-1 rounded-lg hover:bg-[var(--status-error-bg)] text-[var(--text-muted)] hover:text-[var(--status-error)] transition-colors cursor-pointer"
                            title="Delete Project"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  <div>
                    <h3 className="text-base font-semibold text-[var(--text-primary)] line-clamp-1">{project.name}</h3>
                    <p className="text-xs text-[var(--text-secondary)] mt-1 line-clamp-2">{project.description}</p>
                  </div>
                </div>

                <div className="space-y-3">
                  {/* Budget tracking progress */}
                  <div className="space-y-1">
                    <div className="flex justify-between items-center text-[11px] font-medium text-[var(--text-secondary)]">
                      <span>Budget: ${project.spent} / ${project.budget}</span>
                      <span>{pct}% spent</span>
                    </div>
                    <div className="w-full h-1.5 bg-[var(--bg-secondary)] rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[var(--accent-primary)] rounded-full"
                        style={{ width: `${Math.min(100, pct)}%` }}
                      ></div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-[11px] font-medium text-[var(--text-secondary)] border-t border-[var(--border-subtle)] pt-3">
                    <span className="flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5" /> Due {project.deadline}
                    </span>
                    <span className="flex items-center gap-1">
                      <Users className="w-3.5 h-3.5" /> {project.membersCount || 1} team
                    </span>
                  </div>
                </div>
              </motion.div>
            );
          })}
        </div>
      ) : (
        // List View layout
        <div className="glass-panel overflow-hidden divide-y divide-slate-100 dark:divide-white/5">
          {filtered.map(project => {
            const pct = project.budget > 0 ? Math.round((project.spent / project.budget) * 100) : 0;
            return (
              <div
                key={project.id}
                onClick={() => setView('boards', project.id as any)}
                className="p-3 sm:p-4 hover:bg-white/5 transition-colors cursor-pointer flex items-center justify-between gap-2.5 sm:gap-4"
              >
                <div className="flex items-center gap-3 flex-1 min-w-0">
                  <div className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: project.colorLabel || '#3B82F6' }}></div>
                  <div className="truncate">
                    <h3 className="text-sm font-black text-slate-800 dark:text-white truncate">{project.name}</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">{project.description}</p>
                  </div>
                </div>

                <div className="flex items-center gap-2 sm:gap-3 md:gap-5 flex-shrink-0">
                  <div className="w-[100px] justify-center hidden sm:flex flex-shrink-0">
                    <span className={`text-[8px] font-black px-2 py-0.5 rounded uppercase text-center min-w-[75px] ${
                      project.status === 'COMPLETED' ? 'bg-green-500/10 text-green-500' :
                      project.status === 'PLANNING' ? 'bg-slate-500/10 text-slate-400' :
                      'bg-blue-500/10 text-blue-500'
                    }`}>
                      {project.status}
                    </span>
                  </div>

                  <span className="w-[160px] text-xs font-bold text-slate-500 hidden md:inline-block text-center truncate flex-shrink-0">
                    Budget: ${project.spent} / ${project.budget}
                  </span>

                  <span className="w-[110px] text-xs font-bold text-slate-500 hidden xs:flex items-center justify-center gap-1 flex-shrink-0">
                    <Calendar className="w-3.5 h-3.5" /> {project.deadline}
                  </span>

                  <div className="flex items-center justify-end gap-1 sm:gap-1.5 flex-shrink-0">
                    <button
                      type="button"
                      onClick={(e) => toggleFavorite(project.id, e)}
                      aria-label={project.isFavorite ? 'Remove favorite' : 'Favorite project'}
                      className={`p-2 sm:p-1.5 rounded-lg hover:bg-[var(--bg-hover)] transition-colors cursor-pointer ${project.isFavorite ? 'text-amber-500' : 'text-[var(--text-muted)]'}`}
                    >
                      <Star className="w-4 h-4 fill-current" />
                    </button>
                    {canCreateProject && (
                      <>
                        <button
                          type="button"
                          onClick={(e) => openEditModal(project, e)}
                          aria-label={`Edit ${project.name}`}
                          className="p-2 sm:p-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-muted)] hover:text-[var(--accent-primary)] transition-colors cursor-pointer"
                          title="Edit Project"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => deleteProject(project.id, e)}
                          aria-label={`Delete ${project.name}`}
                          className="p-2 sm:p-1.5 rounded-lg hover:bg-[var(--status-error-bg)] text-[var(--text-muted)] hover:text-[var(--status-error)] transition-colors cursor-pointer"
                          title="Delete Project"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      </div>

      {/* Create Project Modal */}
      {isModalOpen && createPortal(
        <div className="fixed inset-0 z-[99999] flex items-center justify-center p-4 touch-none overscroll-contain modal-dialog-root">
          <div
            onClick={() => setIsModalOpen(false)}
            className="absolute inset-0 bg-slate-950/50 backdrop-blur-sm cursor-pointer"
          />

          <div
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
            className="glass-modal w-full max-w-lg max-h-[88vh] overflow-y-auto p-6 relative rounded-3xl modal-dialog-contain overscroll-contain pointer-events-auto select-text touch-auto"
          >
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                aria-label="Close modal"
                className="absolute top-3.5 right-3.5 min-w-[44px] min-h-[44px] sm:min-w-9 sm:min-h-9 flex items-center justify-center rounded-full bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-color)] cursor-pointer transition-colors"
              >
                <X className="w-4.5 h-4.5" />
              </button>

              <h2 className="text-xl font-black text-[var(--text-primary)] flex items-center gap-2 mb-4 pr-10">
                <FolderGit2 className="w-5 h-5 text-[var(--accent-primary)]" /> {isEditMode ? 'Edit Project Workspace' : 'Initialize New Project Workspace'}
              </h2>

              <form onSubmit={handleCreateProject} className="space-y-4">
                <div className="space-y-1">
                  <label className="text-[10px] font-black uppercase text-[var(--text-muted)] tracking-wider">Project Name</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Prologue mobile app"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full px-4 py-2.5 bg-[var(--bg-input)] border border-[var(--border-color)] rounded-xl text-[var(--text-primary)] outline-none focus:border-[var(--border-focus)] transition-all font-semibold text-xs"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-black uppercase text-[var(--text-muted)] tracking-wider">Description</label>
                  <textarea
                    rows={2}
                    placeholder="Provide context and milestone targets..."
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    className="w-full px-4 py-2 bg-[var(--bg-input)] border border-[var(--border-color)] rounded-xl text-[var(--text-primary)] outline-none focus:border-[var(--border-focus)] transition-all font-semibold text-xs resize-none"
                  ></textarea>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Status</label>
                    <LuxurySelect
                      value={status}
                      onChange={(val) => setStatus(val)}
                      options={[
                        { value: 'PLANNING', label: 'Planning' },
                        { value: 'ACTIVE', label: 'Active' },
                        { value: 'ON_HOLD', label: 'On Hold' },
                        { value: 'COMPLETED', label: 'Completed' },
                        { value: 'ARCHIVED', label: 'Archived' }
                      ]}
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Priority</label>
                    <LuxurySelect
                      value={priority}
                      onChange={(val) => setPriority(val)}
                      options={[
                        { value: 'LOW', label: 'Low', badge: 'LOW', badgeColor: 'bg-slate-500/20 text-slate-400' },
                        { value: 'MEDIUM', label: 'Medium', badge: 'MED', badgeColor: 'bg-blue-500/20 text-blue-400' },
                        { value: 'HIGH', label: 'High', badge: 'HIGH', badgeColor: 'bg-amber-500/20 text-amber-400' },
                        { value: 'CRITICAL', label: 'Critical', badge: 'CRIT', badgeColor: 'bg-rose-500/20 text-rose-400' }
                      ]}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider">
                      Budget ({selectedCurrency.symbol} {selectedCurrency.code})
                    </label>
                    <div className="relative">
                      {/* Currency Selector Pill */}
                      <button
                        type="button"
                        onClick={() => setCurrencyDropdownOpen(!currencyDropdownOpen)}
                        className="absolute left-1.5 top-1/2 -translate-y-1/2 px-2 py-1 bg-slate-200/50 dark:bg-white/10 hover:bg-slate-200 dark:hover:bg-white/15 rounded-lg border border-slate-300/50 dark:border-white/10 text-slate-800 dark:text-white font-black text-xs flex items-center gap-1 cursor-pointer transition-colors z-10"
                        title="Change Currency"
                      >
                        <span>{selectedCurrency.symbol}</span>
                        <ChevronDown className="w-3 h-3 text-slate-400" />
                      </button>

                      <input
                        type="number"
                        placeholder="10000"
                        value={budget}
                        onChange={(e) => setBudget(e.target.value)}
                        className="w-full pl-16 pr-4 py-2 bg-white/5 border border-slate-200/50 dark:border-white/5 rounded-xl text-slate-800 dark:text-white outline-none focus:border-blue-500/50 transition-all font-semibold text-xs"
                      />

                      {/* Currency Dropdown */}
                      <AnimatePresence>
                        {currencyDropdownOpen && (
                          <>
                            <div className="fixed inset-0 z-20" onClick={() => setCurrencyDropdownOpen(false)} />
                            <motion.div
                              initial={{ opacity: 0, y: -4, scale: 0.95 }}
                              animate={{ opacity: 1, y: 0, scale: 1 }}
                              exit={{ opacity: 0, y: -4, scale: 0.95 }}
                              className="absolute left-0 top-full mt-1.5 w-52 max-w-[calc(100vw-3rem)] p-1.5 glass-panel rounded-xl border border-slate-200/60 dark:border-white/10 shadow-2xl z-50 max-h-48 overflow-y-auto"
                            >
                              {CURRENCIES.map((curr) => (
                                <button
                                  key={curr.code}
                                  type="button"
                                  onClick={() => {
                                    setSelectedCurrency(curr);
                                    setCurrencyDropdownOpen(false);
                                  }}
                                  className={`w-full px-2.5 py-1.5 rounded-lg flex items-center justify-between text-xs font-semibold cursor-pointer transition-colors ${
                                    selectedCurrency.code === curr.code
                                      ? 'bg-blue-600 text-white font-bold'
                                      : 'text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-white/10'
                                  }`}
                                >
                                  <div className="flex items-center gap-2">
                                    <span className="font-extrabold w-5 text-center">{curr.symbol}</span>
                                    <span className="truncate">{curr.name}</span>
                                  </div>
                                  <span className="text-[10px] opacity-70 font-mono uppercase">{curr.code}</span>
                                </button>
                              ))}
                            </motion.div>
                          </>
                        )}
                      </AnimatePresence>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Deadline</label>
                    <div className="relative">
                      <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                      <input
                        type="date"
                        value={deadline}
                        onChange={(e) => setDeadline(e.target.value)}
                        className="w-full pl-9 pr-4 py-2 bg-white/5 border border-slate-200/50 dark:border-white/5 rounded-xl text-slate-800 dark:text-white outline-none focus:border-blue-500/50 transition-all font-semibold text-xs cursor-pointer"
                      />
                    </div>
                  </div>
                </div>

                {/* Color Label templates picker */}
                <div className="space-y-1">
                  <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider block">Workspace Tag Color</label>
                  <div className="flex gap-2.5">
                    {['#3B82F6', '#6366F1', '#8B5CF6', '#22C55E', '#F59E0B', '#EF4444'].map(color => (
                      <button
                        type="button"
                        key={color}
                        onClick={() => setColorLabel(color)}
                        className="w-6 h-6 rounded-full border border-white/20 relative cursor-pointer"
                        style={{ backgroundColor: color }}
                      >
                        {colorLabel === color && <Check className="absolute inset-0 m-auto w-3.5 h-3.5 text-white" />}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Team invites */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Invite Team Members</label>
                    <button
                      type="button"
                      onClick={() => setIsPickerOpen(true)}
                      className="px-2.5 py-1 bg-blue-600/10 hover:bg-blue-600/20 border border-blue-500/30 text-blue-500 dark:text-blue-400 hover:text-blue-600 dark:hover:text-blue-300 rounded-lg font-bold text-[11px] flex items-center gap-1.5 cursor-pointer transition-all shadow-xs"
                      title="Choose from registered team members"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>Choose Team Members</span>
                    </button>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="email"
                      placeholder="teammate@company.com"
                      value={memberEmail}
                      onChange={(e) => setMemberEmail(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addMemberEmail();
                        }
                      }}
                      className="flex-1 px-4 py-2 bg-[var(--bg-input)] border border-[var(--border-color)] rounded-xl text-[var(--text-primary)] outline-none focus:border-[var(--border-focus)] transition-all font-semibold text-xs"
                    />
                    <button
                      type="button"
                      onClick={addMemberEmail}
                      className="min-h-[40px] px-4 py-2 bg-[var(--bg-secondary)] border border-[var(--border-color)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] rounded-xl font-bold text-xs cursor-pointer transition-colors"
                    >
                      Add
                    </button>
                  </div>
                  
                  {addedEmails.length > 0 && (
                    <div className="space-y-1.5 pt-1">
                      <div className="flex items-center justify-between text-[10px] font-bold text-slate-400 px-0.5">
                        <span className="flex items-center gap-1">
                          <Users className="w-3 h-3 text-blue-500" />
                          <span>Invited Teammates ({addedEmails.length})</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => setAddedEmails([])}
                          className="text-red-400 hover:text-red-300 transition-colors cursor-pointer text-[10px]"
                        >
                          Clear all
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto pr-1">
                        {addedEmails.map(email => (
                          <span
                            key={email}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-blue-500/10 border border-blue-500/20 text-blue-500 dark:text-blue-400 rounded-lg text-[10px] font-bold shadow-xs"
                          >
                            <span className="truncate max-w-[170px]">{email}</span>
                            <button
                              type="button"
                              onClick={() => removeAddedEmail(email)}
                              className="text-blue-400 hover:text-blue-600 dark:hover:text-white cursor-pointer ml-0.5"
                              title="Remove"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Action buttons */}
                <div className="flex flex-col-reverse sm:flex-row gap-2.5 sm:gap-3 justify-end border-t border-[var(--border-color)] pt-4 mt-6">
                  <button
                    type="button"
                    onClick={() => setIsModalOpen(false)}
                    className="w-full sm:w-auto min-h-[42px] px-4 py-2.5 sm:py-2 bg-[var(--bg-secondary)] border border-[var(--border-color)] rounded-xl hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] font-bold text-xs cursor-pointer transition-colors text-center"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="w-full sm:w-auto min-h-[42px] px-5 py-2.5 sm:py-2 bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-white rounded-xl font-bold text-xs cursor-pointer shadow-sm transition-colors text-center"
                  >
                    {isEditMode ? 'Save Workspace Changes' : 'Initialize Workspace'}
                  </button>
                </div>
              </form>
          </div>
        </div>,
        document.body
      )}

      {/* Team Member Picker Modal */}
      <TeamMemberPickerModal
        isOpen={isPickerOpen}
        onClose={() => setIsPickerOpen(false)}
        alreadySelectedEmails={addedEmails}
        onConfirm={(newSelected) => {
          const merged = Array.from(new Set([...addedEmails, ...newSelected]));
          setAddedEmails(merged);
        }}
      />
    </div>
  );
}
