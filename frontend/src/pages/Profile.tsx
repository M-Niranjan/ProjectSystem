import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { getDashboardPathForRole } from '../services/authRoles';
import { navigateBackSafely } from '../utils/navigationHistory';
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
  Palette,
  LogOut,
  ShieldCheck,
  Copy,
  Check,
  Pencil,
} from 'lucide-react';
import { useAuthStore } from '../store/useAuthStore';
import { useUIStore } from '../store/useUIStore';
import { formatRoleName, normalizeRole, formatDisplayId } from '../services/authRoles';
import { resolveAvatar } from '../services/avatar';

export default function Profile() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, activeOrganization } = useAuthStore();
  const { darkMode, toggleTheme, setSignOutModalOpen, showToast } = useUIStore();
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const role = normalizeRole(user?.role);
  const isAdmin = role === 'ROLE_ADMIN';
  const isTeamLead = role === 'ROLE_MANAGER';

  const name = user?.name || (user?.email ? user.email.split('@')[0] : 'Workspace Member');
  const email = user?.email || 'Not provided';
  const phone = user?.phone || 'Not provided';
  const department = user?.department || 'General';
  const designation =
    user?.designation || (isTeamLead ? 'Team Lead' : isAdmin ? 'System Administrator' : 'Team Member');
  const employeeId = formatDisplayId(
    (user as any)?.employeeId || user?.uid || user?.id,
    isTeamLead ? 'TL' : isAdmin ? 'ADM' : 'EMP'
  );
  const organizationName = activeOrganization?.organizationName || user?.organizationName || 'Project System Workspace';
  const organizationCode = activeOrganization?.organizationCode;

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

  const skillsList = (user?.skills || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const handleCopy = async (label: string, value: string) => {
    if (!value || value === 'Not provided' || value === 'Not recorded') return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(label);
      showToast(`${label} copied to clipboard`, 'info', 2000);
      setTimeout(() => setCopiedField((prev) => (prev === label ? null : prev)), 1800);
    } catch {
      // Clipboard API unavailable in restricted contexts
    }
  };

  const identityFields = [
    { label: 'Full Name', value: name, icon: User, locked: false, copyable: false, mono: false },
    { label: 'Employee ID', value: employeeId, icon: IdCard, locked: true, copyable: true, mono: true },
    { label: 'Email', value: email, icon: Mail, locked: false, copyable: true, mono: false },
    { label: 'Phone', value: phone, icon: Phone, locked: false, copyable: phone !== 'Not provided', mono: false },
  ];

  const organizationFields = [
    { label: 'Organization', value: organizationName, icon: Building2 },
    { label: 'Department', value: department, icon: Building2 },
    { label: 'Job Title', value: designation, icon: Briefcase },
    { label: 'Joining Date', value: joiningDate, icon: Calendar },
  ];

  return (
    <div className="w-full max-w-5xl mx-auto pb-24 sm:pb-16 lg:pb-10 min-w-0 transition-colors duration-200">
      {/* Compact Top Bar */}
      <div className="flex items-center justify-between gap-3 pb-3 px-0.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => {
              const currentFull = `${location.pathname}${location.search || ''}`;
              navigateBackSafely(navigate, currentFull, getDashboardPathForRole(user?.role) || '/');
            }}
            aria-label="Go back"
            className="min-w-[40px] min-h-[40px] sm:min-w-9 sm:min-h-9 flex items-center justify-center p-1.5 rounded-lg bg-[var(--bg-glass)] border border-[var(--border-glass)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer shrink-0"
            title="Go Back"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>

          <h1 className="text-lg sm:text-xl font-semibold tracking-tight text-[var(--text-primary)] truncate">
            Profile &amp; Credentials
          </h1>
        </div>

        <button
          type="button"
          onClick={toggleTheme}
          aria-label={darkMode ? 'Switch to Pearl Platinum' : 'Switch to Obsidian Black'}
          className="min-w-[40px] min-h-[40px] sm:min-w-9 sm:min-h-9 flex items-center justify-center p-2 rounded-lg bg-[var(--bg-glass)] border border-[var(--border-glass)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer shrink-0"
          title={darkMode ? 'Switch to Pearl Platinum' : 'Switch to Obsidian Black'}
        >
          {darkMode ? (
            <Sun className="w-4 h-4 text-[var(--status-warning)]" />
          ) : (
            <Moon className="w-4 h-4 text-[var(--accent-primary)]" />
          )}
        </button>
      </div>

      {/* Unified Glassmorphic Identity Header */}
      <motion.section
        initial={{ opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.14 }}
        aria-label="Profile overview"
        className="glass-panel relative overflow-hidden p-4 sm:p-5"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-px bg-[var(--border-glass-highlight)] opacity-80"
        />

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="relative shrink-0">
              <div className="p-0.5 rounded-xl bg-[var(--bg-glass-elevated)] border border-[var(--border-glass-highlight)]">
                <img
                  src={displayAvatar}
                  alt={name}
                  className="w-14 h-14 sm:w-16 sm:h-16 rounded-lg object-cover"
                />
              </div>
              <span
                title="Verified active account"
                className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-[var(--status-success)] ring-2 ring-[var(--bg-card)]"
              />
            </div>

            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base sm:text-lg font-semibold text-[var(--text-primary)] tracking-tight truncate">
                  {name}
                </h2>
                <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-[var(--accent-light)] text-[var(--accent-primary)] border border-[var(--border-glass-highlight)]">
                  {formatRoleName(user?.role)}
                </span>
              </div>

              <p className="text-xs text-[var(--text-secondary)] truncate">
                {designation} &bull; {department}
              </p>

              <p className="text-[11px] text-[var(--text-muted)] flex items-center gap-1.5 truncate">
                <Building2 className="w-3 h-3 shrink-0" />
                <span className="truncate">
                  {organizationName}
                  {organizationCode ? ` (${organizationCode})` : ''}
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => navigate('/settings?tab=account&edit=true')}
              className="flex-1 sm:flex-none min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[var(--accent-solid)] hover:bg-[var(--accent-solid-hover)] text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5" />
              <span>Edit Profile</span>
            </button>

            <button
              type="button"
              onClick={() => navigate('/settings')}
              className="flex-1 sm:flex-none min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-glass-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-glass)] text-xs font-semibold text-[var(--text-primary)] transition-colors cursor-pointer"
            >
              <SettingsIcon className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
              <span>Settings</span>
            </button>
          </div>
        </div>
      </motion.section>

      {/* Compact 12-Column Segmented Glassmorphic Grid */}
      <motion.div
        initial={{ opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.16, delay: 0.02 }}
        className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 mt-3.5"
      >
        {/* Main Column (8 cols) */}
        <div className="lg:col-span-8 space-y-3.5 min-w-0">
          {/* Segmented Glass Card 1: Personal & Contact */}
          <section aria-label="Personal and contact details" className="glass-panel overflow-hidden">
            <div className="flex items-center justify-between gap-2 px-4 sm:px-5 py-3 border-b border-[var(--border-glass)] bg-[var(--bg-glass-elevated)]">
              <div className="flex items-center gap-2 min-w-0">
                <User className="w-4 h-4 text-[var(--accent-primary)] shrink-0" />
                <h3 className="text-sm font-semibold text-[var(--text-primary)] truncate">
                  Personal &amp; Contact
                </h3>
              </div>
              <button
                type="button"
                onClick={() => navigate('/settings?tab=account&edit=true')}
                className="text-xs font-semibold text-[var(--accent-primary)] hover:underline cursor-pointer shrink-0"
              >
                Update
              </button>
            </div>

            <dl className="divide-y divide-[var(--border-glass)]">
              {identityFields.map((field) => {
                const IconComp = field.icon;
                const isCopied = copiedField === field.label;
                const isMutedValue = field.value === 'Not provided' || field.value === 'Not recorded';

                return (
                  <div
                    key={field.label}
                    className="px-4 sm:px-5 py-2.5 sm:py-3 flex items-center justify-between gap-3 hover:bg-[var(--bg-hover)]/45 transition-colors"
                  >
                    <dt className="flex items-center gap-2 text-xs font-medium text-[var(--text-secondary)] shrink-0">
                      <IconComp className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                      <span>{field.label}</span>
                    </dt>

                    <dd className="flex items-center gap-1.5 min-w-0 justify-end">
                      <span
                        className={`text-xs sm:text-[13px] font-medium truncate ${
                          isMutedValue ? 'text-[var(--text-muted)]' : 'text-[var(--text-primary)]'
                        } ${field.mono ? 'font-mono' : ''}`}
                      >
                        {field.value}
                      </span>

                      {field.locked && (
                        <Lock
                          className="w-3 h-3 text-[var(--text-muted)] shrink-0"
                          aria-label="Managed by administrator"
                        />
                      )}

                      {field.copyable && (
                        <button
                          type="button"
                          onClick={() => handleCopy(field.label, field.value)}
                          aria-label={`Copy ${field.label}`}
                          className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer shrink-0"
                          title={`Copy ${field.label}`}
                        >
                          {isCopied ? (
                            <Check className="w-3.5 h-3.5 text-[var(--status-success)]" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      )}
                    </dd>
                  </div>
                );
              })}
            </dl>
          </section>

          {/* Segmented Glass Card 2: Organization & Role */}
          <section aria-label="Organization and role assignment" className="glass-panel overflow-hidden">
            <div className="flex items-center justify-between gap-2 px-4 sm:px-5 py-3 border-b border-[var(--border-glass)] bg-[var(--bg-glass-elevated)]">
              <div className="flex items-center gap-2 min-w-0">
                <Briefcase className="w-4 h-4 text-[var(--accent-primary)] shrink-0" />
                <h3 className="text-sm font-semibold text-[var(--text-primary)] truncate">
                  Organization &amp; Role
                </h3>
              </div>
              <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)] shrink-0">
                <Lock className="w-3 h-3" /> Admin Managed
              </span>
            </div>

            <dl className="divide-y divide-[var(--border-glass)]">
              {organizationFields.map((field) => {
                const IconComp = field.icon;
                return (
                  <div
                    key={field.label}
                    className="px-4 sm:px-5 py-2.5 sm:py-3 flex items-center justify-between gap-3 hover:bg-[var(--bg-hover)]/45 transition-colors"
                  >
                    <dt className="flex items-center gap-2 text-xs font-medium text-[var(--text-secondary)] shrink-0">
                      <IconComp className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                      <span>{field.label}</span>
                    </dt>
                    <dd className="text-xs sm:text-[13px] font-medium text-[var(--text-primary)] truncate text-right">
                      {field.value}
                    </dd>
                  </div>
                );
              })}
            </dl>

            {(user?.bio || skillsList.length > 0) && (
              <div className="px-4 sm:px-5 py-3 border-t border-[var(--border-glass)] bg-[var(--bg-glass-elevated)]/40 space-y-2.5">
                {user?.bio && (
                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{user.bio}</p>
                )}

                {skillsList.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {skillsList.map((skill) => (
                      <span
                        key={skill}
                        className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-[var(--bg-glass-elevated)] border border-[var(--border-glass)] text-[var(--text-primary)]"
                      >
                        {skill}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>
        </div>

        {/* Right Rail (4 cols) */}
        <div className="lg:col-span-4 space-y-3.5 min-w-0">
          {/* Segmented Glass Card 3: Access Status */}
          <section aria-label="Workspace access summary" className="glass-panel overflow-hidden">
            <div className="flex items-center gap-2 px-4 sm:px-5 py-3 border-b border-[var(--border-glass)] bg-[var(--bg-glass-elevated)]">
              <ShieldCheck className="w-4 h-4 text-[var(--status-success)] shrink-0" />
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Access Status
              </h3>
            </div>

            <dl className="divide-y divide-[var(--border-glass)] text-xs">
              <div className="px-4 sm:px-5 py-2.5 flex items-center justify-between gap-2">
                <dt className="text-[var(--text-secondary)]">Role Scope</dt>
                <dd className="font-semibold text-[var(--text-primary)]">{formatRoleName(user?.role)}</dd>
              </div>
              <div className="px-4 sm:px-5 py-2.5 flex items-center justify-between gap-2">
                <dt className="text-[var(--text-secondary)]">Session</dt>
                <dd className="inline-flex items-center gap-1.5 font-semibold text-[var(--status-success)]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--status-success)]" />
                  Active
                </dd>
              </div>
              <div className="px-4 sm:px-5 py-2.5 flex items-center justify-between gap-2">
                <dt className="text-[var(--text-secondary)]">Workspace ID</dt>
                <dd className="font-mono text-[var(--text-primary)]">{organizationCode || 'DEFAULT'}</dd>
              </div>
            </dl>
          </section>

          {/* Segmented Glass Card 4: Quick Actions */}
          <section aria-label="Account actions" className="glass-panel overflow-hidden">
            <div className="divide-y divide-[var(--border-glass)]">
              <button
                type="button"
                onClick={() => navigate('/settings?tab=account&edit=true')}
                className="w-full min-h-[44px] px-4 sm:px-5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-[var(--bg-hover)]/60 transition-colors cursor-pointer group"
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <SettingsIcon className="w-4 h-4 text-[var(--accent-primary)] shrink-0" />
                  <span className="text-xs sm:text-sm font-medium text-[var(--text-primary)] truncate">
                    Account Preferences
                  </span>
                </span>
                <ArrowRight className="w-3.5 h-3.5 text-[var(--text-muted)] group-hover:translate-x-0.5 transition-transform shrink-0" />
              </button>

              <button
                type="button"
                onClick={() => navigate('/settings?tab=appearance')}
                className="w-full min-h-[44px] px-4 sm:px-5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-[var(--bg-hover)]/60 transition-colors cursor-pointer group"
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Palette className="w-4 h-4 text-[var(--accent-primary)] shrink-0" />
                  <span className="text-xs sm:text-sm font-medium text-[var(--text-primary)] truncate">
                    Appearance &amp; Theme
                  </span>
                </span>
                <ArrowRight className="w-3.5 h-3.5 text-[var(--text-muted)] group-hover:translate-x-0.5 transition-transform shrink-0" />
              </button>

              <button
                type="button"
                onClick={() => setSignOutModalOpen(true)}
                className="w-full min-h-[44px] px-4 sm:px-5 py-2.5 flex items-center justify-center gap-2 text-[var(--status-error)] hover:bg-[var(--status-error-bg)] font-semibold text-xs sm:text-sm transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4 shrink-0" />
                <span>Sign Out from Workspace</span>
              </button>
            </div>
          </section>
        </div>
      </motion.div>
    </div>
  );
}
