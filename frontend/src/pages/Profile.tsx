import React from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  User,
  Mail,
  Phone,
  Building2,
  Calendar,
  Lock,
  ArrowLeft,
  ArrowRight,
  Sun,
  Moon,
  Briefcase,
  IdCard,
  Settings as SettingsIcon,
  LogOut
} from 'lucide-react';
import { useAuthStore } from '../store/useAuthStore';
import { useUIStore } from '../store/useUIStore';
import { formatRoleName, normalizeRole, formatDisplayId } from '../services/authRoles';
import { resolveAvatar } from '../services/avatar';

export default function Profile() {
  const navigate = useNavigate();
  const { user, activeOrganization } = useAuthStore();
  const { darkMode, toggleTheme, setSignOutModalOpen } = useUIStore();

  const role = normalizeRole(user?.role);
  const isAdmin = role === 'ROLE_ADMIN';
  const isTeamLead = role === 'ROLE_MANAGER';

  // Display Fields (strictly derived from verified user object, no placeholder person data)
  const name = user?.name || (user?.email ? user.email.split('@')[0] : 'Workspace Member');
  const email = user?.email || 'Not provided';
  const phone = user?.phone || 'Not provided';
  const department = user?.department || 'General';
  const designation =
    user?.designation || (isTeamLead ? 'Team Lead' : isAdmin ? 'System Administrator' : 'Team Member');
  const employeeId = formatDisplayId((user as any)?.employeeId || user?.uid || user?.id, isTeamLead ? 'TL' : isAdmin ? 'ADM' : 'EMP');
  const formatJoiningDate = (dateVal: any) => {
    if (!dateVal) return 'Not recorded';
    try {
      let d: Date;
      if (typeof dateVal === 'number') {
        d = new Date(dateVal);
      } else if (typeof dateVal === 'object' && dateVal?.seconds) {
        d = new Date(dateVal.seconds * 1000);
      } else if (typeof dateVal === 'object' && dateVal?._seconds) {
        d = new Date(dateVal._seconds * 1000);
      } else if (typeof dateVal === 'string') {
        d = new Date(dateVal);
      } else {
        return 'Not recorded';
      }
      if (isNaN(d.getTime())) return 'Not recorded';
      return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
    } catch {
      return 'Not recorded';
    }
  };
  const joiningDate = formatJoiningDate(user?.createdAt);

  const displayAvatar = resolveAvatar(user?.profilePhoto, name, user?.gender);

  return (
    <div className="w-full max-w-2xl mx-auto pb-28 sm:pb-20 lg:pb-12 min-w-0 transition-colors duration-200">
      {/* Top Bar */}
      <div className="flex items-center justify-between pb-2 px-0.5">
        <button
          type="button"
          onClick={() => navigate(-1)}
          aria-label="Go back"
          className="min-w-[44px] min-h-[44px] sm:min-w-9 sm:min-h-9 flex items-center justify-center p-1.5 rounded-lg text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
          title="Go Back"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>

        <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-[var(--text-primary)] font-heading">
          Profile &amp; Credentials
        </h1>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={darkMode ? 'Switch to Pearl Platinum' : 'Switch to Obsidian Black'}
            className="min-w-[44px] min-h-[44px] sm:min-w-9 sm:min-h-9 flex items-center justify-center p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
            title={darkMode ? 'Switch to Pearl Platinum' : 'Switch to Obsidian Black'}
          >
            {darkMode ? <Sun className="w-4 h-4 text-[var(--status-warning)]" /> : <Moon className="w-4 h-4 text-[var(--accent-primary)]" />}
          </button>
        </div>
      </div>

      {/* Header Summary Card (Restrained, Recruiter & ATS-Clean Presentation) */}
      <section aria-label="Profile overview" className="glass-panel p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 mt-1.5">
        <div className="flex items-center gap-3.5 sm:gap-4 min-w-0">
          <div className="relative shrink-0">
            <img
              src={displayAvatar}
              alt={name}
              className="w-16 h-16 sm:w-18 sm:h-18 rounded-full object-cover ring-2 ring-[var(--border-color)] shadow-sm"
            />
          </div>

          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-semibold text-[var(--text-primary)] truncate">
                {name}
              </h2>
              <span className="px-2.5 py-0.5 rounded-md text-[11px] font-semibold bg-[var(--accent-light)] text-[var(--accent-primary)] border border-[var(--border-glass-highlight)]">
                {formatRoleName(user?.role)}
              </span>
            </div>

            <p className="text-xs font-medium text-[var(--text-secondary)] flex items-center gap-1.5 truncate">
              <Building2 className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
              <span className="truncate">{activeOrganization?.organizationName || 'Project System Workspace'}</span>
            </p>

            <p className="text-xs text-[var(--text-muted)] flex items-center gap-1.5 pt-0.5">
              <span className="w-2 h-2 rounded-full bg-[var(--status-success)] shrink-0" />
              <span>{designation} &bull; {department}</span>
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => navigate('/settings?tab=account&edit=true')}
          className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-lg bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] border border-[var(--border-color)] text-xs font-semibold text-[var(--text-primary)] transition-colors shrink-0 cursor-pointer"
        >
          <SettingsIcon className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
          <span>Edit in Settings</span>
        </button>
      </section>

      {/* Single-Column Structured ATS-Readable Identity Details */}
      <motion.div
        initial={{ opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.14 }}
        className="space-y-3.5 mt-3.5"
      >
        <section aria-label="Personal and employment details" className="p-4 sm:p-5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-color)] shadow-[var(--shadow-sm)] space-y-4">
          <div className="flex items-center gap-3 border-b border-[var(--border-color)] pb-3">
            <div className="w-9 h-9 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-color)] text-[var(--text-secondary)] flex items-center justify-center shrink-0">
              <User className="w-4.5 h-4.5" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-semibold text-[var(--text-primary)]">
                Personal &amp; Organization Information
              </h3>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                Verified identity, role title, and contact records
              </p>
            </div>
          </div>

          <dl className="divide-y divide-[var(--border-color)] text-sm">
            {[
              { label: 'Full Name', value: name, icon: User, locked: false },
              { label: 'Employee ID', value: employeeId, icon: IdCard, locked: true, mono: true },
              { label: 'Email Address', value: email, icon: Mail, locked: false },
              { label: 'Phone Number', value: phone, icon: Phone, locked: false },
              { label: 'Department', value: department, icon: Building2, locked: true },
              { label: 'Job Title', value: designation, icon: Briefcase, locked: true },
              { label: 'Joining Date', value: joiningDate, icon: Calendar, locked: true },
            ].map((row) => {
              const IconComp = row.icon;
              return (
                <div key={row.label} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-4">
                  <dt className="flex items-center gap-2 text-xs font-medium text-[var(--text-secondary)] shrink-0 sm:w-44">
                    <IconComp className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                    <span>{row.label}</span>
                  </dt>
                  <dd className={`text-xs sm:text-[13px] font-medium text-[var(--text-primary)] flex items-center justify-between gap-2 min-w-0 flex-1 px-3 py-1.5 rounded-lg border border-[var(--border-color)] ${
                    row.locked ? 'bg-[var(--bg-secondary)] text-[var(--text-secondary)]' : 'bg-[var(--bg-input)]'
                  } ${row.mono ? 'font-mono' : ''}`}>
                    <span className="truncate">{row.value}</span>
                    {row.locked && <Lock className="w-3 h-3 text-[var(--text-muted)] shrink-0" aria-label="Managed by administrator" />}
                  </dd>
                </div>
              );
            })}
          </dl>
        </section>

        {/* Settings Action Panel */}
        <div className="p-4 sm:p-5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-color)] shadow-[var(--shadow-sm)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-[var(--accent-light)] text-[var(--accent-primary)] flex items-center justify-center shrink-0 mt-0.5">
              <SettingsIcon className="w-4 h-4" />
            </div>
            <div className="flex-1 min-w-0">
              <h4 className="text-xs sm:text-sm font-semibold text-[var(--text-primary)]">
                Manage Account &amp; Credentials
              </h4>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5 leading-relaxed">
                Update contact details, password, or theme settings inside Account Preferences.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => navigate('/settings?tab=account&edit=true')}
            className="min-h-[42px] py-2 px-4 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-white font-semibold text-xs shadow-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
          >
            <span>Open Settings</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </motion.div>

      {/* ========================================================================= */}
      {/* 4. SIGN OUT ACTION                                                        */}
      {/* ========================================================================= */}
      <div className="pt-2">
        <button
          type="button"
          onClick={() => setSignOutModalOpen(true)}
          className="w-full py-3.5 px-6 rounded-2xl border border-rose-200 dark:border-rose-500/20 bg-rose-50/50 dark:bg-rose-500/10 text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-500/20 font-bold text-xs sm:text-sm transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-[0.99]"
        >
          <LogOut className="w-4 h-4 text-rose-500" />
          <span>Sign Out from Workspace</span>
        </button>
      </div>
    </div>
  );
}
