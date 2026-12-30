import React, { useCallback, useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  Check,
  Database,
  Download,
  KeyRound,
  Lock,
  LogOut,
  MailCheck,
  MonitorSmartphone,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  User,
} from 'lucide-react';
import { VarkyroWordmark } from '../Logo';
import {
  changePassword,
  confirmEmailVerification,
  deleteAccountApi,
  disableTotp2fa,
  enableTotp2fa,
  exportAccountDataApi,
  listActiveSessions,
  logoutAllSessions,
  regenerateBackupCodes,
  requestEmailVerification,
  revokeActiveSession,
  setupTotp2fa,
  type ActiveSessionRecord,
} from '../lib/authClient';
import { buildMigrationSqlDump } from '../lib/dataService';
import { VARKYRO_EASE } from '../Animations/motionVariants';
import type {
  ApiKeyRecord,
  AutomationRuleRecord,
  DomainRecord,
  EmailLogRecord,
  EmailTemplateRecord,
  MmdConfigRecord,
  OtpCodeRecord,
  PermissionRecord,
  UserSession,
  WebhookEndpointRecord,
} from '../lib/types';

interface AccountPageProps {
  session: UserSession;
  domains: DomainRecord[];
  apiKeys: ApiKeyRecord[];
  emailLogs: EmailLogRecord[];
  otpCodes: OtpCodeRecord[];
  mmdConfigs: MmdConfigRecord[];
  permissions: PermissionRecord[];
  automations?: AutomationRuleRecord[];
  webhooks?: WebhookEndpointRecord[];
  templates?: EmailTemplateRecord[];
  onUpdateDisplayName: (name: string) => Promise<void>;
  onUpdateWorkspace: (name: string) => Promise<void>;
  onSessionUpdated?: (next: UserSession) => void;
  onOpenDashboard: () => void;
  onBackHome: () => void;
  onLogout: () => void;
  embedded?: boolean;
}

export const AccountPage: React.FC<AccountPageProps> = ({
  session,
  domains,
  apiKeys,
  emailLogs,
  otpCodes,
  mmdConfigs,
  permissions,
  automations = [],
  webhooks = [],
  templates = [],
  onUpdateDisplayName,
  onUpdateWorkspace,
  onSessionUpdated,
  onOpenDashboard,
  onBackHome,
  onLogout,
  embedded = false,
}) => {
  const [nameInput, setNameInput] = useState(session.displayName);
  const [workspaceInput, setWorkspaceInput] = useState(session.workspaceName);
  const [saved, setSaved] = useState(false);

  const [securityBanner, setSecurityBanner] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);

  // Email verification
  const [verifyCodeInput, setVerifyCodeInput] = useState('');
  const [verifyBusy, setVerifyBusy] = useState(false);

  // Password update
  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [pwBusy, setPwBusy] = useState(false);

  // 2FA TOTP state
  const [totpSetup, setTotpSetup] = useState<{ secret: string; otpauthUrl: string } | null>(null);
  const [totpEnableCode, setTotpEnableCode] = useState('');
  const [totpDisablePw, setTotpDisablePw] = useState('');
  const [totpDisableCode, setTotpDisableCode] = useState('');
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null);
  const [totpBusy, setTotpBusy] = useState(false);

  // Active device sessions
  const [activeSessions, setActiveSessions] = useState<ActiveSessionRecord[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);

  // Danger zone deletion
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);

  const loadSessions = useCallback(async () => {
    setSessionsLoading(true);
    try {
      const list = await listActiveSessions();
      setActiveSessions(list);
    } finally {
      setSessionsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    await Promise.all([onUpdateDisplayName(nameInput), onUpdateWorkspace(workspaceInput)]);
    setSaved(true);
    window.setTimeout(() => setSaved(false), 1800);
  };

  const triggerDownload = (filename: string, content: string, mimeType: string) => {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const handleExportJson = async () => {
    try {
      const serverSnapshot = await exportAccountDataApi();
      triggerDownload(
        `varkyro-account-${session.uid}.json`,
        JSON.stringify(serverSnapshot, null, 2),
        'application/json'
      );
    } catch {
      const bundle = {
        exportedAt: new Date().toISOString(),
        schemaVersion: 'varkyro-mmd-v1',
        account: session,
        domains,
        apiKeys,
        emailLogs,
        otpCodes,
        mmdConfigs,
        permissions,
        automations,
        webhooks,
        templates,
      };
      triggerDownload(
        `varkyro-migration-${session.uid}.json`,
        JSON.stringify(bundle, null, 2),
        'application/json'
      );
    }
  };

  const handleExportSql = () => {
    const sql = buildMigrationSqlDump({
      session,
      domains,
      apiKeys,
      emailLogs,
      otpCodes,
      mmdConfigs,
      permissions,
      automations,
      webhooks,
      templates,
    });
    triggerDownload(`varkyro-migration-${session.uid}.sql`, sql, 'text/sql');
  };

  const handleSendVerifyEmail = async () => {
    setVerifyBusy(true);
    setSecurityBanner(null);
    try {
      const res = await requestEmailVerification();
      setSecurityBanner({
        kind: 'success',
        text: res.dispatched
          ? 'Verification code sent to your email address.'
          : 'Verification code generated (configure an outbound provider in Settings to deliver external emails).',
      });
    } catch (err) {
      setSecurityBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to send verification code.',
      });
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleConfirmVerifyEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setVerifyBusy(true);
    setSecurityBanner(null);
    try {
      await confirmEmailVerification({ token: verifyCodeInput.trim(), email: session.email });
      onSessionUpdated?.({ ...session, emailVerified: true });
      setVerifyCodeInput('');
      setSecurityBanner({ kind: 'success', text: 'Email address verified.' });
    } catch (err) {
      setSecurityBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Invalid verification code.',
      });
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwBusy(true);
    setSecurityBanner(null);
    try {
      await changePassword({ currentPassword: currentPw, newPassword: newPw });
      setCurrentPw('');
      setNewPw('');
      onSessionUpdated?.({ ...session, hasPassword: true });
      setSecurityBanner({ kind: 'success', text: 'Password updated and other sessions revoked.' });
      await loadSessions();
    } catch (err) {
      setSecurityBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to update password.',
      });
    } finally {
      setPwBusy(false);
    }
  };

  const handleInitTotp = async () => {
    setTotpBusy(true);
    setSecurityBanner(null);
    try {
      const res = await setupTotp2fa();
      setTotpSetup(res);
    } catch (err) {
      setSecurityBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to initialize TOTP setup.',
      });
    } finally {
      setTotpBusy(false);
    }
  };

  const handleEnableTotp = async (e: React.FormEvent) => {
    e.preventDefault();
    setTotpBusy(true);
    setSecurityBanner(null);
    try {
      const res = await enableTotp2fa(totpEnableCode.trim());
      setBackupCodes(res.backupCodes);
      setTotpSetup(null);
      setTotpEnableCode('');
      onSessionUpdated?.({ ...session, totpEnabled: true });
      setSecurityBanner({
        kind: 'success',
        text: 'Two-factor authentication enabled. Save your single-use backup codes below.',
      });
    } catch (err) {
      setSecurityBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to enable 2FA.',
      });
    } finally {
      setTotpBusy(false);
    }
  };

  const handleDisableTotp = async (e: React.FormEvent) => {
    e.preventDefault();
    setTotpBusy(true);
    setSecurityBanner(null);
    try {
      await disableTotp2fa({
        password: totpDisablePw || undefined,
        code: totpDisableCode.trim(),
      });
      setTotpDisableCode('');
      setTotpDisablePw('');
      setBackupCodes(null);
      onSessionUpdated?.({ ...session, totpEnabled: false });
      setSecurityBanner({ kind: 'success', text: 'Two-factor authentication disabled.' });
    } catch (err) {
      setSecurityBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to disable 2FA.',
      });
    } finally {
      setTotpBusy(false);
    }
  };

  const handleRegenerateCodes = async () => {
    setTotpBusy(true);
    setSecurityBanner(null);
    try {
      const res = await regenerateBackupCodes();
      setBackupCodes(res.backupCodes);
      setSecurityBanner({ kind: 'success', text: 'Generated fresh single-use backup codes.' });
    } catch (err) {
      setSecurityBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to regenerate backup codes.',
      });
    } finally {
      setTotpBusy(false);
    }
  };

  const handleRevokeSession = async (id: string) => {
    await revokeActiveSession(id);
    setActiveSessions((prev) => prev.filter((s) => s.id !== id));
  };

  const handleLogoutAllDevices = async () => {
    await logoutAllSessions();
    onLogout();
  };

  const handleDeleteAccount = async () => {
    if (deleteConfirmText.trim().toUpperCase() !== 'DELETE') return;
    setDeleteBusy(true);
    try {
      await deleteAccountApi();
      onLogout();
    } catch (err) {
      setSecurityBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to delete account.',
      });
      setDeleteBusy(false);
    }
  };

  const content = (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, ease: VARKYRO_EASE }}
      className={embedded ? 'max-w-3xl space-y-6' : 'max-w-3xl mx-auto px-6 py-12 space-y-6'}
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-white">
            Account &amp; Security
          </h1>
          <p className="text-xs mt-1 text-zinc-400">
            Manage your Varkyro identity, 2FA authenticator protection, active sessions, and full data exports.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {!embedded && (
            <button
              type="button"
              onClick={onOpenDashboard}
              className="px-4 py-2 rounded-lg bg-white text-zinc-950 text-xs font-semibold hover:bg-zinc-200 transition-colors cursor-pointer"
            >
              Open Console
            </button>
          )}
          <button
            type="button"
            onClick={onLogout}
            className="px-3.5 py-2 rounded-lg border border-white/15 bg-[#0D0D10] text-xs font-medium inline-flex items-center gap-1.5 text-zinc-200 hover:text-white hover:border-white/30 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign out</span>
          </button>
        </div>
      </div>

      {securityBanner && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs ${
            securityBanner.kind === 'success'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
              : 'border-rose-500/30 bg-rose-500/10 text-rose-200'
          }`}
        >
          {securityBanner.text}
        </div>
      )}

      {/* Connected Identity Card */}
      <div className="rounded-2xl border border-white/12 bg-[#08080A] p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-white/10">
          <div className="flex items-center gap-3.5">
            {session.photoURL ? (
              <img
                src={session.photoURL}
                alt={session.displayName}
                referrerPolicy="no-referrer"
                className="w-11 h-11 rounded-xl object-cover border border-white/15 shrink-0"
              />
            ) : (
              <div className="w-11 h-11 rounded-xl bg-white text-zinc-950 flex items-center justify-center text-sm font-semibold shrink-0">
                {session.displayName?.trim().slice(0, 1).toUpperCase() || <User className="w-5 h-5" />}
              </div>
            )}
            <div>
              <p className="text-sm font-semibold text-white">{session.displayName}</p>
              <p className="text-xs font-mono text-zinc-400">{session.email}</p>
            </div>
          </div>

          <div className="text-right">
            <p className="text-[11px] uppercase tracking-wider text-zinc-500">Auth Provider</p>
            <p className="text-xs font-semibold capitalize mt-0.5 text-white">
              {session.provider} · {session.emailVerified ? 'Verified' : 'Unverified'}
            </p>
          </div>
        </div>

        <form onSubmit={handleSaveProfile} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1.5 text-zinc-300">
                Display Name
              </label>
              <input
                type="text"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-white/15 bg-black text-white text-sm focus:outline-none focus:border-white/45"
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1.5 text-zinc-300">
                Workspace Name
              </label>
              <input
                type="text"
                value={workspaceInput}
                onChange={(e) => setWorkspaceInput(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-white/15 bg-black text-white text-sm focus:outline-none focus:border-white/45"
              />
            </div>
          </div>

          <div className="flex items-center justify-between pt-1">
            <span className="text-xs font-mono text-zinc-500">UID: {session.uid}</span>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 bg-white text-zinc-950 hover:bg-zinc-200 cursor-pointer transition-colors"
            >
              {saved ? <Check className="w-3.5 h-3.5" /> : null}
              <span>{saved ? 'Saved' : 'Save changes'}</span>
            </button>
          </div>
        </form>
      </div>

      {/* Email Verification */}
      {!session.emailVerified && (
        <div className="rounded-2xl border border-amber-500/25 bg-[#08080A] p-6 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <MailCheck className="w-4 h-4 text-amber-300" />
              <h2 className="text-sm font-semibold text-white">Verify Your Email Address</h2>
            </div>
            <button
              type="button"
              disabled={verifyBusy}
              onClick={() => void handleSendVerifyEmail()}
              className="px-3 py-1.5 rounded-lg border border-white/15 bg-[#0D0D10] text-xs font-medium text-white hover:bg-white/10 cursor-pointer disabled:opacity-50"
            >
              Send Verification Code
            </button>
          </div>
          <form onSubmit={handleConfirmVerifyEmail} className="flex items-center gap-2 pt-1">
            <input
              type="text"
              value={verifyCodeInput}
              onChange={(e) => setVerifyCodeInput(e.target.value)}
              placeholder="Enter verification code"
              className="flex-1 h-9 px-3 rounded-lg border border-white/15 bg-black text-xs font-mono text-white"
              required
            />
            <button
              type="submit"
              disabled={verifyBusy}
              className="h-9 px-4 rounded-lg bg-white text-zinc-950 text-xs font-semibold hover:bg-zinc-200 cursor-pointer"
            >
              Verify Email
            </button>
          </form>
        </div>
      )}

      {/* Password & 2FA TOTP Protection */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <form
          onSubmit={handleChangePassword}
          className="rounded-2xl border border-white/12 bg-[#08080A] p-6 space-y-3.5"
        >
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-zinc-300" />
            <h2 className="text-sm font-semibold text-white">
              {session.hasPassword ? 'Change Password' : 'Set Account Password'}
            </h2>
          </div>
          {session.hasPassword && (
            <input
              type="password"
              value={currentPw}
              onChange={(e) => setCurrentPw(e.target.value)}
              placeholder="Current password"
              className="w-full h-9 px-3 rounded-lg border border-white/15 bg-black text-xs text-white"
              required
            />
          )}
          <input
            type="password"
            value={newPw}
            onChange={(e) => setNewPw(e.target.value)}
            placeholder="New password (min 8 characters)"
            className="w-full h-9 px-3 rounded-lg border border-white/15 bg-black text-xs text-white"
            required
          />
          <button
            type="submit"
            disabled={pwBusy}
            className="px-4 py-2 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 cursor-pointer disabled:opacity-50"
          >
            {pwBusy ? 'Updating...' : session.hasPassword ? 'Update Password' : 'Set Password'}
          </button>
        </form>

        <div className="rounded-2xl border border-white/12 bg-[#08080A] p-6 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-zinc-300" />
              <h2 className="text-sm font-semibold text-white">Two-Factor Auth (TOTP)</h2>
            </div>
            <span
              className={`text-[11px] font-mono px-2 py-0.5 rounded border ${
                session.totpEnabled
                  ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300'
                  : 'border-white/15 bg-white/5 text-zinc-400'
              }`}
            >
              {session.totpEnabled ? 'ENABLED' : 'OFF'}
            </span>
          </div>

          {!session.totpEnabled ? (
            !totpSetup ? (
              <div className="space-y-3">
                <p className="text-xs text-zinc-400">
                  Protect sign-in with an RFC 6238 authenticator app and 8 single-use backup codes.
                </p>
                <button
                  type="button"
                  disabled={totpBusy}
                  onClick={() => void handleInitTotp()}
                  className="px-4 py-2 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 cursor-pointer disabled:opacity-50"
                >
                  Enable 2FA Authenticator
                </button>
              </div>
            ) : (
              <form onSubmit={handleEnableTotp} className="space-y-2.5">
                <p className="text-[11px] text-zinc-400">
                  Add this secret key to your authenticator app:
                </p>
                <div className="p-2 rounded-lg bg-black border border-white/10 font-mono text-xs text-emerald-300 break-all">
                  {totpSetup.secret}
                </div>
                <input
                  type="text"
                  value={totpEnableCode}
                  onChange={(e) => setTotpEnableCode(e.target.value)}
                  placeholder="Enter 6-digit code to activate"
                  className="w-full h-9 px-3 rounded-lg border border-white/15 bg-black text-xs font-mono text-white"
                  required
                />
                <button
                  type="submit"
                  disabled={totpBusy}
                  className="w-full h-9 rounded-lg bg-white text-zinc-950 text-xs font-semibold hover:bg-zinc-200 cursor-pointer"
                >
                  Confirm &amp; Activate 2FA
                </button>
              </form>
            )
          ) : (
            <form onSubmit={handleDisableTotp} className="space-y-2.5">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={totpBusy}
                  onClick={() => void handleRegenerateCodes()}
                  className="px-3 py-1.5 rounded-lg border border-white/15 bg-[#0D0D10] text-[11px] font-medium text-white hover:bg-white/10 cursor-pointer"
                >
                  Regenerate Backup Codes
                </button>
              </div>
              {session.hasPassword && (
                <input
                  type="password"
                  value={totpDisablePw}
                  onChange={(e) => setTotpDisablePw(e.target.value)}
                  placeholder="Password (optional)"
                  className="w-full h-9 px-3 rounded-lg border border-white/15 bg-black text-xs text-white"
                />
              )}
              <input
                type="text"
                value={totpDisableCode}
                onChange={(e) => setTotpDisableCode(e.target.value)}
                placeholder="Enter TOTP or backup code to disable"
                className="w-full h-9 px-3 rounded-lg border border-white/15 bg-black text-xs font-mono text-white"
                required
              />
              <button
                type="submit"
                disabled={totpBusy}
                className="px-3 py-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 text-xs font-medium text-rose-200 hover:bg-rose-500/20 cursor-pointer"
              >
                Disable 2FA
              </button>
            </form>
          )}
        </div>
      </div>

      {backupCodes && backupCodes.length > 0 && (
        <div className="rounded-2xl border border-emerald-500/30 bg-[#08080A] p-5 space-y-2">
          <h3 className="text-xs font-semibold text-emerald-300">
            Single-Use 2FA Backup Codes (Save securely now)
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {backupCodes.map((c) => (
              <div
                key={c}
                className="rounded border border-white/10 bg-black px-2.5 py-1.5 text-center font-mono text-xs text-white"
              >
                {c}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Active Multi-Device Sessions */}
      <div className="rounded-2xl border border-white/12 bg-[#08080A] p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <MonitorSmartphone className="w-4 h-4 text-zinc-300" />
            <div>
              <h2 className="text-sm font-semibold text-white">Active Device Sessions</h2>
              <p className="text-xs text-zinc-400">
                Server-managed tokens stored securely in Varkyro PostgreSQL/store.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleLogoutAllDevices()}
            className="px-3 py-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 text-xs font-medium text-rose-200 hover:bg-rose-500/20 cursor-pointer"
          >
            Sign Out All Devices
          </button>
        </div>

        {sessionsLoading ? (
          <p className="text-xs text-zinc-500">Loading active sessions...</p>
        ) : activeSessions.length === 0 ? (
          <p className="text-xs text-zinc-500">No active session metadata recorded.</p>
        ) : (
          <div className="divide-y divide-white/10">
            {activeSessions.map((sess) => (
              <div
                key={sess.id}
                className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <p className="text-white font-medium">
                    {sess.provider.toUpperCase()} Session{' '}
                    {sess.current && (
                      <span className="ml-1.5 text-[10px] font-mono text-emerald-300">
                        (Current)
                      </span>
                    )}
                  </p>
                  <p className="text-[11px] text-zinc-500 truncate">
                    {sess.ip || 'Unknown IP'} · Active {new Date(sess.lastActiveAtIso).toLocaleString()}
                  </p>
                </div>
                {!sess.current && (
                  <button
                    type="button"
                    onClick={() => void handleRevokeSession(sess.id)}
                    className="px-2.5 py-1 rounded border border-white/15 bg-[#0D0D10] text-[11px] text-zinc-200 hover:bg-white/10 cursor-pointer"
                  >
                    Revoke
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Security & Per-User Isolation Summary */}
      <div className="rounded-2xl border border-white/12 bg-[#08080A] p-6 space-y-3">
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="w-4 h-4 text-emerald-400" />
          <h2 className="text-sm font-semibold text-white">Strict Per-User Data Isolation</h2>
        </div>
        <p className="text-xs leading-relaxed text-zinc-400">
          Your session is bound exclusively to <span className="font-mono text-zinc-200">{session.uid}</span>. All domains ({domains.length}), API keys ({apiKeys.length}), email logs ({emailLogs.length}), OTP verifications ({otpCodes.length}), automations ({automations.length}), webhooks ({webhooks.length}), templates ({templates.length}), and workspace permissions ({permissions.length}) are isolated to your authenticated identity.
        </p>
      </div>

      {/* Migration-Friendly Export Card */}
      <div className="rounded-2xl border border-white/12 bg-[#08080A] p-6 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <Database className="w-4 h-4 mt-0.5 text-zinc-300" />
            <div>
              <h2 className="text-sm font-semibold text-white">Server Migration &amp; GDPR Export</h2>
              <p className="text-xs mt-1 leading-relaxed text-zinc-400">
                Export your entire workspace in portable JSON or relational SQL format ready for dedicated Varkyro or PostgreSQL/Supabase servers.
              </p>
            </div>
          </div>
          <Lock className="w-4 h-4 shrink-0 text-zinc-500" />
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            type="button"
            onClick={() => void handleExportJson()}
            className="px-4 py-2 rounded-lg text-xs font-medium inline-flex items-center gap-2 bg-white text-zinc-950 hover:bg-zinc-200 cursor-pointer transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export JSON Bundle</span>
          </button>

          <button
            type="button"
            onClick={handleExportSql}
            className="px-4 py-2 rounded-lg border border-white/15 bg-[#0D0D10] text-xs font-medium inline-flex items-center gap-2 text-zinc-200 hover:text-white hover:border-white/30 cursor-pointer transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export SQL Migration</span>
          </button>
        </div>
      </div>

      {/* Danger Zone: Permanent Account Deletion */}
      <div className="rounded-2xl border border-rose-500/25 bg-[#08080A] p-6 space-y-3">
        <div className="flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 text-rose-400" />
          <h2 className="text-sm font-semibold text-rose-200">Danger Zone — Delete Account</h2>
        </div>
        <p className="text-xs text-zinc-400">
          Permanently delete your Varkyro user credentials, active sessions, and workspace access. Type{' '}
          <span className="font-mono text-white">DELETE</span> below to confirm.
        </p>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <input
            type="text"
            value={deleteConfirmText}
            onChange={(e) => setDeleteConfirmText(e.target.value)}
            placeholder="Type DELETE"
            className="h-9 px-3 rounded-lg border border-rose-500/30 bg-black text-xs font-mono text-white"
          />
          <button
            type="button"
            disabled={deleteBusy || deleteConfirmText.trim().toUpperCase() !== 'DELETE'}
            onClick={() => void handleDeleteAccount()}
            className="h-9 px-4 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-500 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>{deleteBusy ? 'Deleting...' : 'Delete Account Permanently'}</span>
          </button>
        </div>
      </div>
    </motion.div>
  );

  if (embedded) {
    return content;
  }

  return (
    <div className="min-h-screen bg-[#040405] text-white">
      <header className="border-b border-white/10 px-6 h-16 flex items-center justify-between max-w-5xl mx-auto">
        <button
          type="button"
          onClick={onBackHome}
          className="inline-flex items-center gap-2 text-sm text-zinc-400 hover:text-white transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Home</span>
        </button>
        <VarkyroWordmark variant="dark" size="sm" />
        <button
          type="button"
          onClick={onOpenDashboard}
          className="text-xs font-medium text-zinc-300 hover:text-white cursor-pointer"
        >
          Console
        </button>
      </header>
      {content}
    </div>
  );
};
