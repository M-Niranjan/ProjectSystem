import React, { useState, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useQueryClient } from '@tanstack/react-query';
import { Folder, X, Plus, Check, DollarSign, Calendar, Mail, ChevronDown, UserPlus, Users } from 'lucide-react';
import { useUIStore } from '../store/useUIStore';
import { useAuthStore } from '../store/useAuthStore';
import api from '../services/api';
import { dispatchNotificationAlert } from '../services/notificationService';
import { projectsQueryKey, upsertProjectInCache } from '../hooks/useProjectsQuery';
import TeamMemberPickerModal from './TeamMemberPickerModal';
import { useScrollLock } from '../hooks/useScrollLock';
import { useEscapeKey } from '../hooks/useEscapeKey';
import LuxurySelect from './common/LuxurySelect';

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

export default function CreateProjectModal() {
  const { projectModalOpen, setProjectModalOpen, showToast } = useUIStore();

  const user = useAuthStore((s) => s.user);
  const activeOrganizationId = useAuthStore((s) => s.activeOrganizationId);
  const queryClient = useQueryClient();
  const submittingRef = useRef(false);
  const clientRequestIdRef = useRef<string>(`req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);

  // Lock background scroll when Create Project modal is open
  useScrollLock(projectModalOpen);
  useEscapeKey(projectModalOpen, () => setProjectModalOpen(false));

  const [name, setName] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [shakeName, setShakeName] = useState(false);
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState('ACTIVE');
  const [priority, setPriority] = useState('MEDIUM');
  const [budget, setBudget] = useState(10000);
  const [deadline, setDeadline] = useState('2026-08-01');
  const [colorLabel, setColorLabel] = useState('#3B82F6');
  
  // Currency state
  const [selectedCurrency, setSelectedCurrency] = useState<CurrencyOption>(CURRENCIES[0]);
  const [currencyDropdownOpen, setCurrencyDropdownOpen] = useState(false);

  // Member invites & Directory Picker
  const [memberEmail, setMemberEmail] = useState('');
  const [invitedEmails, setInvitedEmails] = useState<string[]>([]);
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [loading, setLoading] = useState(false);

  const colors = ['#3B82F6', '#6366F1', '#8B5CF6', '#22C55E', '#F59E0B', '#EF4444'];

  const addMemberEmail = () => {
    const email = memberEmail.trim();
    if (email && !invitedEmails.includes(email) && email.includes('@')) {
      setInvitedEmails([...invitedEmails, email]);
      setMemberEmail('');
    }
  };

  const removeMemberEmail = (email: string) => {
    setInvitedEmails(invitedEmails.filter(e => e !== email));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current || loading) return;
    if (!name.trim()) {
      setNameError('Project name is required');
      setShakeName(true);
      setTimeout(() => setShakeName(false), 450);
      return;
    }

    submittingRef.current = true;
    setLoading(true);
    const payload = {
      name,
      description,
      status,
      priority,
      budget,
      currency: selectedCurrency.code,
      currencySymbol: selectedCurrency.symbol,
      deadline,
      colorLabel,
      clientRequestId: clientRequestIdRef.current,
    };

    try {
      const res = await api.post('/api/projects', payload);
      const createdProject = res.data;
      const newProjectId = createdProject?.id;
      
      // Save members if invited
      if (newProjectId && invitedEmails.length > 0) {
        await api.post(`/api/projects/${newProjectId}/members`, { invitedEmails }).catch(() => {});
      }

      const verifiedUid = String((user as any)?.firebaseUid || user?.uid || user?.id || '');
      const verifiedOrgId = String(activeOrganizationId || user?.organizationId || '');
      if (createdProject && verifiedUid && verifiedOrgId) {
        upsertProjectInCache(queryClient, verifiedUid, verifiedOrgId, createdProject);
        void queryClient.invalidateQueries({ queryKey: projectsQueryKey(verifiedUid, verifiedOrgId) });
      }

      dispatchNotificationAlert({
        title: 'New Project Created by Team Leader',
        message: `Team Leader created project workspace "${name}".`,
        type: 'PROJECT_UPDATE',
        recipientId: 'ALL'
      });

      window.dispatchEvent(new Event('project-created'));
      showToast(`Project workspace "${name}" created.`, 'success');
      setProjectModalOpen(false);
      resetForm();
      clientRequestIdRef.current = `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    } catch (err: any) {
      console.error('Failed to create project:', err);
      const errMsg = err?.response?.data?.message || err?.response?.data || 'Unable to create project. Please try again.';
      showToast(typeof errMsg === 'string' ? errMsg : 'Unable to create project.', 'error');
    } finally {
      submittingRef.current = false;
      setLoading(false);
    }
  };

  const resetForm = () => {
    setName('');
    setNameError(null);
    setShakeName(false);
    setDescription('');
    setStatus('ACTIVE');
    setPriority('MEDIUM');
    setBudget(10000);
    setSelectedCurrency(CURRENCIES[0]);
    setDeadline('2026-08-01');
    setColorLabel('#3B82F6');
    setInvitedEmails([]);
  };

  return (
    <>
      <AnimatePresence>
        {projectModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 touch-none overscroll-contain select-none">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setProjectModalOpen(false)}
              className="absolute inset-0 bg-slate-950/40 backdrop-blur-sm touch-none overscroll-none"
            ></motion.div>

            <motion.div
              initial={{ opacity: 0, scale: 0.94, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94, y: 12 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              className="glass-modal w-full max-w-lg p-4 sm:p-6 relative z-50 max-h-[90vh] overflow-y-auto rounded-2xl sm:rounded-3xl modal-dialog-contain overscroll-contain"
            >
              <button
                type="button"
                onClick={() => setProjectModalOpen(false)}
                className="absolute top-3 right-3 sm:top-4 sm:right-4 min-w-[44px] min-h-[44px] sm:min-w-9 sm:min-h-9 flex items-center justify-center rounded-full bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-color)] cursor-pointer transition-colors"
                title="Close"
                aria-label="Close modal"
              >
                <X className="w-4.5 h-4.5" />
              </button>

              <h2 className="text-md font-black text-slate-800 dark:text-white flex items-center gap-2 mb-4">
                <Folder className="w-5 h-5 text-blue-500" /> Initialize New Project Workspace
              </h2>

              <form onSubmit={handleSubmit} noValidate className="space-y-4">
                <div className="space-y-1">
                  <div className="flex justify-between items-center">
                    <label className="text-[10px] font-black uppercase text-slate-500 dark:text-slate-400 tracking-wider">Project Name</label>
                    <span className="text-[9px] font-semibold text-rose-500 dark:text-rose-400">Required</span>
                  </div>
                  <input
                    type="text"
                    placeholder="e.g. Notion Sync Engine"
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      if (nameError) setNameError(null);
                    }}
                    className={`w-full px-4 py-2.5 bg-slate-50 dark:bg-white/5 rounded-xl text-slate-900 dark:text-white outline-none font-semibold text-xs transition-all duration-200 ${
                      nameError
                        ? 'border border-rose-500/80 ring-2 ring-rose-500/25 dark:ring-rose-500/35 bg-rose-50/20 dark:bg-rose-950/20 shadow-[0_0_15px_rgba(244,63,94,0.18)]'
                        : 'border border-slate-200 dark:border-white/10 focus:border-blue-500'
                    } ${shakeName ? 'animate-shake' : ''}`}
                  />
                  <AnimatePresence>
                    {nameError && (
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
                          <span className="text-[11px] font-medium">{nameError}</span>
                        </div>
                        <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-600 dark:text-rose-300">
                          Required
                        </span>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-black uppercase text-slate-500 dark:text-slate-400 tracking-wider">Description</label>
                  <textarea
                    placeholder="Provide context and milestone targets..."
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    className="w-full px-4 py-2.5 bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10 rounded-xl text-slate-900 dark:text-white outline-none focus:border-blue-500 transition-all font-semibold text-xs h-16 resize-none"
                  ></textarea>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[10px] font-black uppercase text-slate-500 dark:text-slate-400 tracking-wider">Status</label>
                    <LuxurySelect
                      value={status}
                      onChange={(val) => setStatus(val)}
                      options={[
                        { value: 'PLANNING', label: 'Planning', subLabel: 'Scoping & roadmap' },
                        { value: 'ACTIVE', label: 'Active', subLabel: 'Live execution' },
                        { value: 'COMPLETED', label: 'Completed', subLabel: 'Delivered project' },
                        { value: 'ARCHIVED', label: 'Archived', subLabel: 'Read-only archive' }
                      ]}
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10px] font-black uppercase text-slate-500 dark:text-slate-400 tracking-wider">Priority</label>
                    <LuxurySelect
                      value={priority}
                      onChange={(val) => setPriority(val)}
                      options={[
                        { value: 'LOW', label: 'Low', subLabel: 'Standard pace', badge: 'LOW', badgeColor: 'bg-slate-500/20 text-slate-400' },
                        { value: 'MEDIUM', label: 'Medium', subLabel: 'Normal delivery', badge: 'MED', badgeColor: 'bg-blue-500/20 text-blue-400' },
                        { value: 'HIGH', label: 'High', subLabel: 'Priority release', badge: 'HIGH', badgeColor: 'bg-amber-500/20 text-amber-400' },
                        { value: 'CRITICAL', label: 'Critical', subLabel: 'Mission critical', badge: 'CRIT', badgeColor: 'bg-rose-500/20 text-rose-400' }
                      ]}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <label className="text-[10px] font-black uppercase text-slate-500 dark:text-slate-400 tracking-wider">
                        Budget ({selectedCurrency.symbol} {selectedCurrency.code})
                      </label>
                    </div>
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
                        value={budget}
                        onChange={(e) => setBudget(Number(e.target.value))}
                        className="w-full pl-16 pr-4 py-2 bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10 rounded-xl text-slate-900 dark:text-white outline-none focus:border-blue-500 transition-all font-semibold text-xs"
                      />

                      {/* Currency Dropdown Menu */}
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
                    <label className="text-[10px] font-black uppercase text-slate-500 dark:text-slate-400 tracking-wider">Deadline</label>
                    <div className="relative">
                      <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                      <input
                        type="date"
                        value={deadline}
                        onChange={(e) => setDeadline(e.target.value)}
                        className="w-full pl-9 pr-4 py-2 bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10 rounded-xl text-slate-900 dark:text-white outline-none focus:border-blue-500 transition-all font-semibold text-xs"
                      />
                    </div>
                  </div>
                </div>

                {/* Workspace Color Label */}
                <div className="space-y-1">
                  <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider block">Workspace Tag Color</label>
                  <div className="flex gap-2.5">
                    {colors.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setColorLabel(c)}
                        className="w-6 h-6 rounded-full border border-white/20 relative cursor-pointer"
                        style={{ backgroundColor: c }}
                      >
                        {colorLabel === c && <Check className="absolute inset-0 m-auto w-3.5 h-3.5 text-white" />}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Team Members Invite section */}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider block">
                      Invite Team Members
                    </label>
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
                    <div className="relative flex-1">
                      <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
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
                        className="w-full pl-9 pr-4 py-2 bg-[var(--bg-input)] border border-[var(--border-color)] rounded-xl text-[var(--text-primary)] outline-none focus:border-[var(--border-focus)] transition-all font-semibold text-xs"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={addMemberEmail}
                      className="min-h-[40px] px-4 py-2 bg-[var(--bg-secondary)] border border-[var(--border-color)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] rounded-xl font-bold text-xs cursor-pointer transition-colors"
                    >
                      Add
                    </button>
                  </div>

                  {/* Render invited chips */}
                  {invitedEmails.length > 0 && (
                    <div className="space-y-1.5 pt-1">
                      <div className="flex items-center justify-between text-[10px] font-bold text-slate-400 px-0.5">
                        <span className="flex items-center gap-1">
                          <Users className="w-3 h-3 text-blue-500" />
                          <span>Invited Teammates ({invitedEmails.length})</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => setInvitedEmails([])}
                          className="text-red-400 hover:text-red-300 transition-colors cursor-pointer text-[10px]"
                        >
                          Clear all
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto pr-1">
                        {invitedEmails.map(email => (
                          <span
                            key={email}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-blue-500/10 border border-blue-500/20 text-blue-500 dark:text-blue-400 rounded-lg text-[10px] font-bold shadow-xs"
                          >
                            <span className="truncate max-w-[170px]">{email}</span>
                            <button
                              type="button"
                              onClick={() => removeMemberEmail(email)}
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

                <div className="flex gap-3 justify-end pt-4 mt-6">
                  <button
                    type="button"
                    onClick={() => setProjectModalOpen(false)}
                    className="min-h-[42px] px-4 py-2 bg-[var(--bg-secondary)] border border-[var(--border-color)] rounded-xl hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] font-bold text-xs cursor-pointer transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={loading}
                    className="min-h-[42px] px-5 py-2 bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-white rounded-xl font-bold text-xs cursor-pointer shadow-sm transition-all active:scale-98 disabled:opacity-50"
                  >
                    {loading ? 'Initializing...' : 'Initialize Workspace'}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Team Member Picker Modal */}
      <TeamMemberPickerModal
        isOpen={isPickerOpen}
        onClose={() => setIsPickerOpen(false)}
        alreadySelectedEmails={invitedEmails}
        onConfirm={(newSelected) => {
          const merged = Array.from(new Set([...invitedEmails, ...newSelected]));
          setInvitedEmails(merged);
        }}
      />
    </>
  );
}
