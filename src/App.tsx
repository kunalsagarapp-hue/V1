import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { VarkyroMark } from './Logo';
import { ErrorBoundary } from './Components/ErrorBoundary';
import { OfflineIndicator } from './Components/PWAInstallButton';
import { FestivalBrandProvider } from './Components/festival/FestivalBrandContext';
import { LandingPage } from './Pages/LandingPage';
import {
  clearStoredSessionToken,
  fetchCurrentSession,
  logoutSession,
} from './lib/authClient';
import {
  updateEmailTemplate,
  verifyOtpChallenge,
} from './lib/apiClient';
import { mmdOrchestrator } from './lib/mmdEngine';
import {
  createApiKey,
  createAutomationRule,
  createDomain,
  createEmailLog,
  createEmailTemplate,
  createInbox,
  createOtpCode,
  createPermissionMember,
  createWebhookEndpoint,
  getSavedBrowserSession,
  listApiKeys,
  listAutomations,
  listDomains,
  listEmailLogs,
  listEmailTemplates,
  listInboxes,
  listMmdConfigs,
  listOtpCodes,
  listPermissions,
  listWebhooks,
  removeApiKey,
  removeAutomationRule,
  removeDomain,
  removeEmailTemplate,
  removePermissionMember,
  removeWebhookEndpoint,
  saveBrowserSession,
  syncUserProfile,
  toggleAutomationRule,
  toggleMmdConfig,
  toggleWebhookEndpoint,
  updateDisplayName,
  updateDomainRouting,
  updateDomainVerification,
  updateWorkspaceName,
} from './lib/dataService';
import type {
  ApiKeyRecord,
  AppView,
  AutomationAction,
  AutomationRuleRecord,
  AutomationTrigger,
  DashboardSection,
  DnsRecordItem,
  DomainRecord,
  DomainStatus,
  EmailAttachmentInput,
  EmailLogRecord,
  EmailTemplateRecord,
  InboxRecord,
  MemberRole,
  MmdConfigRecord,
  OtpChannel,
  OtpCodeRecord,
  OtpPurpose,
  PermissionRecord,
  TemplateCategory,
  UserSession,
  WebhookEndpointRecord,
} from './lib/types';

function lazyWithRetry<T extends React.ComponentType<any>>(
  factory: () => Promise<{ default: T }>,
  retries = 3,
  delayMs = 600
): React.LazyExoticComponent<T> {
  return lazy(() =>
    new Promise<{ default: T }>((resolve, reject) => {
      const attempt = (remaining: number) => {
        factory()
          .then(resolve)
          .catch((err) => {
            if (remaining <= 0) {
              reject(err);
            } else {
              setTimeout(() => attempt(remaining - 1), delayMs);
            }
          });
      };
      attempt(retries);
    })
  );
}

import { PricingPage } from './Pages/PricingPage';

const FirstPage = lazyWithRetry(() =>
  import('./Pages/FirstPage').then((m) => ({ default: m.FirstPage }))
);
const TrustCenterPage = lazyWithRetry(() =>
  import('./Pages/TrustCenterPage').then((m) => ({ default: m.TrustCenterPage }))
);
const PublicInfoPages = lazyWithRetry(() =>
  import('./Pages/PublicInfoPages').then((m) => ({ default: m.PublicInfoPages }))
);
const AuthPage = lazyWithRetry(() => import('./Pages/AuthPage').then((m) => ({ default: m.AuthPage })));
const AccountPage = lazyWithRetry(() =>
  import('./Pages/AccountPage').then((m) => ({ default: m.AccountPage }))
);
const DashboardSidebar = lazyWithRetry(() =>
  import('./Components/DashboardSidebar').then((m) => ({ default: m.DashboardSidebar }))
);
const DashboardHomePage = lazyWithRetry(() =>
  import('./Pages/DashboardHomePage').then((m) => ({ default: m.DashboardHomePage }))
);
const DomainsPage = lazyWithRetry(() =>
  import('./Pages/DomainsPage').then((m) => ({ default: m.DomainsPage }))
);
const DomainHealthPage = lazyWithRetry(() =>
  import('./Pages/DomainHealthPage').then((m) => ({ default: m.DomainHealthPage }))
);
const MailInfrastructureSection = lazyWithRetry(() =>
  import('./Components/dashboard/MailInfrastructureSection').then((m) => ({
    default: m.MailInfrastructureSection,
  }))
);
const InboxMailboxSection = lazyWithRetry(() =>
  import('./Components/dashboard/InboxMailboxSection').then((m) => ({
    default: m.InboxMailboxSection,
  }))
);
const InternalSectionViews = lazyWithRetry(() =>
  import('./Pages/InternalSectionViews').then((m) => ({ default: m.InternalSectionViews }))
);
const MonitoringPage = lazyWithRetry(() =>
  import('./Pages/MonitoringPage').then((m) => ({ default: m.MonitoringPage }))
);
const AdminConsolePage = lazyWithRetry(() =>
  import('./Pages/AdminConsolePage').then((m) => ({ default: m.AdminConsolePage }))
);
const ControlCenterPage = lazyWithRetry(() =>
  import('./Pages/ControlCenterPage').then((m) => ({ default: m.ControlCenterPage }))
);
const DatabaseCloudSection = lazyWithRetry(() =>
  import('./Components/dashboard/DatabaseCloudSection').then((m) => ({
    default: m.DatabaseCloudSection,
  }))
);
const DatabaseApiAndPortalSection = lazyWithRetry(() =>
  import('./Components/dashboard/DatabaseApiAndPortalSection').then((m) => ({
    default: m.DatabaseApiAndPortalSection,
  }))
);
const McpConsentPage = lazyWithRetry(() =>
  import('./Pages/McpConsentPage').then((m) => ({ default: m.McpConsentPage }))
);

const RouteFallback = ({ dark = true }: { dark?: boolean }) => (
  <div
    className={`min-h-screen flex flex-col items-center justify-center gap-3 ${
      dark ? 'bg-[#040405] text-zinc-400' : 'bg-white text-zinc-500'
    }`}
  >
    <VarkyroMark size={32} variant={dark ? 'dark' : 'light'} withTile={!dark} />
    <div className="w-4 h-4 rounded-full border-2 border-current border-t-transparent animate-spin" />
  </div>
);

const PENDING_OAUTH_KEY = 'varkyro_pending_oauth_provider';
const MCP_RETURN_KEY = 'varkyro_mcp_return';

function takeMcpReturn(): string | null {
  try {
    const raw = sessionStorage.getItem(MCP_RETURN_KEY);
    sessionStorage.removeItem(MCP_RETURN_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { q?: unknown; at?: unknown };
    if (
      typeof parsed.q === 'string' &&
      parsed.q.startsWith('?') &&
      typeof parsed.at === 'number' &&
      Date.now() - parsed.at < 10 * 60 * 1000
    ) {
      return `/mcp/consent${parsed.q}`;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

const VALID_DASHBOARD_SECTIONS = new Set<DashboardSection>([
  'overview',
  'emails',
  'otp',
  'templates',
  'audience',
  'inboxes',
  'broadcasts',
  'automations',
  'metrics',
  'domains',
  'domain-health',
  'mail-infrastructure',
  'logs',
  'api-keys',
  'webhooks',
  'settings',
  'monitoring',
  'control-center',
  'admin',
  'billing',
  'account',
  'database',
  'storage',
  'realtime',
  'edge-functions',
  'vector-db',
  'database-api',
  'connectors',
  'developer-portal',
  'mcp-server',
  'backup-restore',
  'data-management',
]);

const PUBLIC_INFO_VIEWS = new Set<AppView>([
  'features',
  'integrations',
  'trust-scale',
  'pricing',
  'services',
  'about',
  'founder',
  'security',
  'privacy',
  'terms',
  'cookies',
  'acceptable-use',
  'contact',
  'help',
  'unsubscribe',
  'not-found',
]);

function parseLocationRoute(pathname: string): { view: AppView; section?: DashboardSection } {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/') return { view: 'landing' };
  if (clean === '/first-page') return { view: 'first-page' };
  if (clean === '/trust') return { view: 'trust' };
  if (clean === '/features') return { view: 'features' };
  if (clean === '/integrations') return { view: 'integrations' };
  if (clean === '/trust-scale') return { view: 'trust-scale' };
  if (clean === '/pricing') return { view: 'pricing' };
  if (clean === '/services') return { view: 'services' };
  if (clean === '/about') return { view: 'about' };
  if (clean === '/founder') return { view: 'founder' };
  if (clean === '/security') return { view: 'security' };
  if (clean === '/privacy') return { view: 'privacy' };
  if (clean === '/terms') return { view: 'terms' };
  if (clean === '/cookies') return { view: 'cookies' };
  if (clean === '/acceptable-use' || clean === '/aup') return { view: 'acceptable-use' };
  if (clean === '/contact') return { view: 'contact' };
  if (clean === '/help' || clean === '/docs' || clean === '/documentation') return { view: 'help' };
  if (clean === '/unsubscribe') return { view: 'unsubscribe' };
  if (clean === '/login' || clean === '/auth' || clean === '/forgot-password' || clean === '/reset-password' || clean === '/verify-email') {
    return { view: 'login' };
  }
  if (clean === '/signup' || clean === '/register') return { view: 'signup' };
  if (clean === '/mcp/consent') return { view: 'mcp-consent' };
  if (clean === '/account') return { view: 'account' };
  // Canonical unified route aliases (preserving all /dashboard/* routes)
  if (clean === '/email') return { view: 'dashboard', section: 'emails' };
  if (clean === '/email/api') return { view: 'dashboard', section: 'api-keys' };
  if (clean === '/database') return { view: 'dashboard', section: 'database' };
  if (clean === '/database/api') return { view: 'dashboard', section: 'database-api' };
  if (clean === '/storage') return { view: 'dashboard', section: 'storage' };
  if (clean === '/realtime') return { view: 'dashboard', section: 'realtime' };
  if (clean === '/edge-functions') return { view: 'dashboard', section: 'edge-functions' };
  if (clean === '/vector-database' || clean === '/vector-db') return { view: 'dashboard', section: 'vector-db' };
  if (clean === '/connectors') return { view: 'dashboard', section: 'connectors' };
  if (clean === '/developer' || clean === '/developer-portal') return { view: 'dashboard', section: 'developer-portal' };
  if (clean === '/mcp') return { view: 'dashboard', section: 'mcp-server' };
  if (clean === '/backups' || clean === '/backup-restore') return { view: 'dashboard', section: 'backup-restore' };
  if (clean === '/billing') return { view: 'dashboard', section: 'billing' };
  if (clean === '/settings') return { view: 'dashboard', section: 'settings' };
  if (clean === '/dashboard') return { view: 'dashboard', section: 'emails' };
  if (clean.startsWith('/dashboard/')) {
    const seg = clean.slice('/dashboard/'.length).split('/')[0] as DashboardSection;
    return {
      view: 'dashboard',
      section: VALID_DASHBOARD_SECTIONS.has(seg) ? seg : 'emails',
    };
  }
  return { view: 'not-found' };
}

function buildPathForRoute(view: AppView, section?: DashboardSection): string {
  if (view === 'landing') return '/';
  if (view === 'first-page') return '/first-page';
  if (view === 'trust') return '/trust';
  if (view === 'login') return '/login';
  if (view === 'signup') return '/signup';
  if (view === 'account') return '/account';
  if (view === 'dashboard') {
    if (section && section !== 'emails') return `/dashboard/${section}`;
    return '/dashboard';
  }
  if (PUBLIC_INFO_VIEWS.has(view) && view !== 'not-found') {
    return `/${view}`;
  }
  return window.location.pathname || '/';
}

export default function App() {
  const initialRoute = parseLocationRoute(window.location.pathname);

  const [session, setSession] = useState<UserSession | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState('');
  const [view, setView] = useState<AppView>(initialRoute.view);
  const [section, setSection] = useState<DashboardSection>(initialRoute.section ?? 'emails');
  const [startAddDomainFlow, setStartAddDomainFlow] = useState(false);
  const [healthTargetDomain, setHealthTargetDomain] = useState<string | undefined>(undefined);
  const [redirectToBillingAfterAuth, setRedirectToBillingAfterAuth] = useState(false);

  const viewRef = useRef<AppView>(initialRoute.view);
  const sessionRef = useRef<UserSession | null>(null);
  const authReadyRef = useRef(false);
  const postAuthTargetRef = useRef<{ view: AppView; section?: DashboardSection } | null>(
    initialRoute.view === 'dashboard' || initialRoute.view === 'account'
      ? { view: initialRoute.view, section: initialRoute.section }
      : null
  );

  const [domains, setDomains] = useState<DomainRecord[]>([]);
  const [apiKeys, setApiKeys] = useState<ApiKeyRecord[]>([]);
  const [inboxes, setInboxes] = useState<InboxRecord[]>([]);
  const [emailLogs, setEmailLogs] = useState<EmailLogRecord[]>([]);
  const [otpCodes, setOtpCodes] = useState<OtpCodeRecord[]>([]);
  const [mmdConfigs, setMmdConfigs] = useState<MmdConfigRecord[]>([]);
  const [permissions, setPermissions] = useState<PermissionRecord[]>([]);
  const [automations, setAutomations] = useState<AutomationRuleRecord[]>([]);
  const [webhooks, setWebhooks] = useState<WebhookEndpointRecord[]>([]);
  const [templates, setTemplates] = useState<EmailTemplateRecord[]>([]);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);

  const navigateTo = useCallback(
    (
      nextView: AppView,
      nextSection?: DashboardSection,
      options?: { replace?: boolean; preserveSearch?: boolean }
    ) => {
      const resolvedSection = nextSection ?? (nextView === 'dashboard' ? 'emails' : undefined);
      viewRef.current = nextView;
      setView(nextView);
      if (resolvedSection) {
        setSection(resolvedSection);
      }

      const targetPath = buildPathForRoute(nextView, resolvedSection);
      const currentCleanPath = window.location.pathname.replace(/\/+$/, '') || '/';
      if (currentCleanPath !== targetPath) {
        const nextUrl = options?.preserveSearch ? `${targetPath}${window.location.search}` : targetPath;
        const method = options?.replace ? 'replaceState' : 'pushState';
        window.history[method]({ view: nextView, section: resolvedSection }, '', nextUrl);
      }
      if (nextView !== 'landing') {
        window.scrollTo({ top: 0, behavior: 'auto' });
      }
    },
    []
  );

  useEffect(() => {
    const handlePopState = () => {
      const parsed = parseLocationRoute(window.location.pathname);
      if (
        (parsed.view === 'dashboard' || parsed.view === 'account') &&
        authReadyRef.current &&
        !sessionRef.current
      ) {
        postAuthTargetRef.current = { view: parsed.view, section: parsed.section };
        navigateTo('login', undefined, { replace: true });
        return;
      }
      viewRef.current = parsed.view;
      setView(parsed.view);
      if (parsed.section) {
        setSection(parsed.section);
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [navigateTo]);

  useEffect(() => {
    let active = true;
    const savedOnBoot = getSavedBrowserSession();

    const bootstrapSession = async () => {
      try {
        const params = new URLSearchParams(window.location.search);
        const oauthError = params.get('oauth_error');
        const oauthStatus = params.get('oauth_status');
        const oauthProvider = params.get('provider');

        if (oauthProvider === 'google' || oauthProvider === 'github') {
          try {
            localStorage.setItem('varkyro_last_provider', oauthProvider);
          } catch {
            // ignore
          }
        }

        if (oauthError) {
          setAuthError(oauthError);
          window.history.replaceState({}, '', window.location.pathname);
          navigateTo('login', undefined, { replace: true });
        } else if (oauthStatus === '2fa_required' && params.get('pending2fa')) {
          navigateTo('login', undefined, { replace: true, preserveSearch: true });
          return;
        } else if (oauthStatus === 'success') {
          window.history.replaceState({}, '', window.location.pathname);
        }

        const serverSession = await fetchCurrentSession();
        if (!active) return;

        if (serverSession) {
          const existingWorkspace =
            savedOnBoot && savedOnBoot.uid === serverSession.uid
              ? savedOnBoot.workspaceName
              : undefined;
          const hydrated: UserSession = {
            ...serverSession,
            workspaceName: serverSession.workspaceName || existingWorkspace || 'varkyro.app',
          };
          sessionRef.current = hydrated;
          setSession(hydrated);
          saveBrowserSession(hydrated);
          void syncUserProfile(hydrated);

          const hasPaymentRedirect =
            params.has('razorpay_order_id') ||
            params.has('razorpay_payment_id') ||
            params.has('payment_status');

          const currentView = viewRef.current;
          if (hasPaymentRedirect) {
            navigateTo('dashboard', 'billing', { replace: true, preserveSearch: true });
          } else if (oauthStatus === 'success' || currentView === 'login' || currentView === 'signup') {
            const mcpReturn = takeMcpReturn();
            if (mcpReturn) {
              window.location.assign(mcpReturn);
              return;
            }
            const target = postAuthTargetRef.current;
            postAuthTargetRef.current = null;
            if (target?.view === 'account') {
              navigateTo('account', undefined, { replace: true });
            } else {
              navigateTo('dashboard', target?.section ?? 'emails', { replace: true });
            }
          }
        } else {
          saveBrowserSession(null);
          clearStoredSessionToken();
          sessionRef.current = null;
          setSession(null);
          const currentView = viewRef.current;
          if (currentView === 'dashboard' || currentView === 'account') {
            postAuthTargetRef.current = {
              view: currentView,
              section: parseLocationRoute(window.location.pathname).section,
            };
            navigateTo('login', undefined, { replace: true });
          }
        }
      } catch {
        if (!active) return;
        saveBrowserSession(null);
        sessionRef.current = null;
        setSession(null);
      } finally {
        if (active) {
          try {
            sessionStorage.removeItem(PENDING_OAUTH_KEY);
          } catch {
            // ignore
          }
          authReadyRef.current = true;
          setAuthReady(true);
        }
      }
    };

    void bootstrapSession();

    return () => {
      active = false;
    };
  }, [navigateTo]);

  const loadWorkspaceData = useCallback(async (activeSession: UserSession) => {
    setLoadingWorkspace(true);
    try {
      const [doms, keys, inbs, logs, otps, cfgs, perms, autos, hooks, tpls] = await Promise.all([
        listDomains(activeSession),
        listApiKeys(activeSession),
        listInboxes(activeSession),
        listEmailLogs(activeSession),
        listOtpCodes(activeSession),
        listMmdConfigs(activeSession),
        listPermissions(activeSession),
        listAutomations(activeSession),
        listWebhooks(activeSession),
        listEmailTemplates(activeSession),
      ]);
      setDomains(doms);
      setApiKeys(keys);
      setInboxes(inbs);
      setEmailLogs(logs);
      setOtpCodes(otps);
      setMmdConfigs(cfgs);
      setPermissions(perms);
      setAutomations(autos);
      setWebhooks(hooks);
      setTemplates(tpls);
    } finally {
      setLoadingWorkspace(false);
    }
  }, []);

  useEffect(() => {
    if (session && (view === 'dashboard' || view === 'account')) {
      void loadWorkspaceData(session);
    }
  }, [session, view, loadWorkspaceData]);

  const handleAuthenticated = (newSession: UserSession) => {
    saveBrowserSession(newSession);
    sessionRef.current = newSession;
    setSession(newSession);

    void mmdOrchestrator.reportEvent(newSession.uid, {
      service: 'authentication',
      action: 'session.authenticated',
      detail: `${newSession.email} signed in via ${newSession.provider}`,
      severity: 'success',
      actor: newSession.email,
    });

    const mcpReturn = takeMcpReturn();
    if (mcpReturn) {
      window.location.assign(mcpReturn);
      return;
    }

    const savedTarget = postAuthTargetRef.current;
    postAuthTargetRef.current = null;
    if (redirectToBillingAfterAuth) {
      setRedirectToBillingAfterAuth(false);
      navigateTo('dashboard', 'billing');
    } else if (savedTarget?.view === 'account') {
      navigateTo('account');
    } else {
      navigateTo('dashboard', savedTarget?.section ?? 'emails');
    }
  };

  const handleLogout = async () => {
    if (session) {
      void mmdOrchestrator.reportEvent(session.uid, {
        service: 'authentication',
        action: 'session.terminated',
        detail: `${session.email} logged out of workspace`,
        severity: 'info',
        actor: session.email,
      });
    }
    saveBrowserSession(null);
    clearStoredSessionToken();
    try {
      sessionStorage.removeItem(PENDING_OAUTH_KEY);
      sessionStorage.removeItem(MCP_RETURN_KEY);
    } catch {
      // ignore storage availability issues
    }
    sessionRef.current = null;
    postAuthTargetRef.current = null;
    setSession(null);
    setDomains([]);
    setApiKeys([]);
    setInboxes([]);
    setEmailLogs([]);
    setOtpCodes([]);
    setMmdConfigs([]);
    setPermissions([]);
    setAutomations([]);
    setWebhooks([]);
    setTemplates([]);
    navigateTo('landing');
    await logoutSession();
  };

  const handleUpdateWorkspace = async (name: string) => {
    if (!session) return;
    await updateWorkspaceName(session, name);
    const updated = { ...session, workspaceName: name };
    setSession(updated);
    saveBrowserSession(updated);
    void mmdOrchestrator.reportEvent(session.uid, {
      service: 'users',
      action: 'workspace.renamed',
      detail: `Workspace identity updated to ${name}`,
      severity: 'info',
      actor: session.email,
    });
  };

  const handleUpdateDisplayName = async (name: string) => {
    if (!session) return;
    await updateDisplayName(session, name);
    const updated = { ...session, displayName: name };
    setSession(updated);
    saveBrowserSession(updated);
  };

  const handleCreateDomain = async (domainName: string, region: string) => {
    if (!session) throw new Error('Not authenticated');
    const created = await createDomain(session, domainName, region);
    setDomains((prev) => [created, ...prev]);
    void mmdOrchestrator.reportEvent(session.uid, {
      service: 'domain',
      action: 'domain.provisioned',
      detail: `${domainName} provisioned in ${region}`,
      severity: 'success',
      actor: session.email,
    });
    return created;
  };

  const handleUpdateVerification = async (
    domainId: string,
    status: DomainStatus,
    records: DnsRecordItem[]
  ) => {
    if (!session) return;
    await updateDomainVerification(session, domainId, status, records);
    setDomains((prev) =>
      prev.map((d) =>
        d.id === domainId ? { ...d, status, records, updatedAtIso: new Date().toISOString() } : d
      )
    );
    void mmdOrchestrator.reportEvent(session.uid, {
      service: 'dns',
      action: `dns.${status}`,
      detail: `DNS verification state updated to ${status}`,
      severity: status === 'verified' ? 'success' : status === 'failed' ? 'warning' : 'info',
      actor: session.email,
    });
  };

  const handleUpdateRouting = async (
    domainId: string,
    enableSending: boolean,
    enableReceiving: boolean,
    records: DnsRecordItem[]
  ) => {
    if (!session) return;
    await updateDomainRouting(session, domainId, enableSending, enableReceiving, records);
    setDomains((prev) =>
      prev.map((d) =>
        d.id === domainId
          ? { ...d, enableSending, enableReceiving, records, updatedAtIso: new Date().toISOString() }
          : d
      )
    );
  };

  const handleDeleteDomain = async (domainId: string) => {
    if (!session) return;
    await removeDomain(session, domainId);
    setDomains((prev) => prev.filter((d) => d.id !== domainId));
    void mmdOrchestrator.reportEvent(session.uid, {
      service: 'domain',
      action: 'domain.deleted',
      detail: `Removed domain ${domainId}`,
      severity: 'warning',
      actor: session.email,
    });
  };

  const handleCreateApiKey = async (
    name: string,
    permission: 'full_access' | 'sending_access',
    domainScope: string
  ) => {
    if (!session) throw new Error('Not authenticated');
    const { record, fullSecret } = await createApiKey(session, name, permission, domainScope);
    setApiKeys((prev) => [record, ...prev]);
    void mmdOrchestrator.reportEvent(session.uid, {
      service: 'api',
      action: 'apikey.created',
      detail: `Issued ${permission} key "${name}" (${domainScope})`,
      severity: 'success',
      actor: session.email,
    });
    return fullSecret;
  };

  const handleDeleteApiKey = async (keyId: string) => {
    if (!session) return;
    await removeApiKey(session, keyId);
    setApiKeys((prev) => prev.filter((k) => k.id !== keyId));
    void mmdOrchestrator.reportEvent(session.uid, {
      service: 'api',
      action: 'apikey.revoked',
      detail: `Revoked API key ${keyId}`,
      severity: 'warning',
      actor: session.email,
    });
  };

  const handleCreateInbox = async (
    displayName: string,
    localPart: string,
    domainName: string
  ) => {
    if (!session) return;
    const record = await createInbox(session, displayName, localPart, domainName);
    setInboxes((prev) => [record, ...prev]);
    void mmdOrchestrator.reportEvent(session.uid, {
      service: 'email',
      action: 'inbox.created',
      detail: `Created mailbox ${record.address}`,
      severity: 'success',
      actor: session.email,
    });
  };

  const handleSendEmail = async (
    fromAddress: string,
    toAddress: string,
    subject: string,
    region: string,
    bodyText?: string,
    options?: {
      cc?: string[];
      bcc?: string[];
      replyTo?: string;
      strictResidency?: boolean;
      attachments?: EmailAttachmentInput[];
    }
  ): Promise<EmailLogRecord> => {
    if (!session) throw new Error('Not authenticated');
    const record = await createEmailLog(
      session,
      fromAddress,
      toAddress,
      subject,
      region,
      bodyText ? `<p>${bodyText}</p>` : undefined,
      bodyText,
      options
    );
    setEmailLogs((prev) => [record, ...prev]);
    void mmdOrchestrator.reportEvent(session.uid, {
      service: 'email',
      action: 'email.dispatched',
      detail: `${fromAddress} -> ${toAddress} (${record.status}, ${record.latencyMs}ms)`,
      severity: record.status === 'Failed' || record.status === 'Rejected' ? 'warning' : 'success',
      actor: session.email,
    });
    return record;
  };

  const handleIssueOtp = async (
    recipient: string,
    channel: OtpChannel,
    purpose: OtpPurpose = 'verification'
  ) => {
    if (!session) throw new Error('Not authenticated');
    const record = await createOtpCode(session, recipient, channel, purpose);
    setOtpCodes((prev) => [record, ...prev]);
    void mmdOrchestrator.reportEvent(session.uid, {
      service: 'otp',
      action: 'otp.issued',
      detail: `Issued ${channel.toUpperCase()} ${purpose} challenge for ${recipient}`,
      severity: 'success',
      actor: session.email,
    });
    return record;
  };

  const handleVerifyOtp = async (
    otpId: string,
    codeInput: string
  ): Promise<{
    verified: boolean;
    error?: string;
    status?: string;
    attemptsRemaining?: number;
  }> => {
    if (!session) return { verified: false, error: 'Authentication required' };
    const res = await verifyOtpChallenge({ otpId, code: codeInput });
    setOtpCodes((prev) =>
      prev.map((o) =>
        o.id === otpId
          ? {
              ...o,
              status:
                res.status === 'Verified' || res.verified
                  ? 'Verified'
                  : res.status === 'Locked'
                  ? 'Locked'
                  : res.status === 'Expired'
                  ? 'Expired'
                  : o.status,
              attemptsRemaining:
                typeof res.attemptsRemaining === 'number'
                  ? res.attemptsRemaining
                  : o.attemptsRemaining,
              verifiedAtIso: res.verifiedAtIso || o.verifiedAtIso,
            }
          : o
      )
    );
    if (res.verified) {
      const target = otpCodes.find((o) => o.id === otpId);
      void mmdOrchestrator.reportEvent(session.uid, {
        service: 'otp',
        action: 'otp.verified',
        detail: `Verified challenge for ${target?.recipient || otpId}`,
        severity: 'success',
        actor: session.email,
      });
    }
    return {
      verified: res.verified,
      error: res.error,
      status: res.status,
      attemptsRemaining: res.attemptsRemaining,
    };
  };

  const handleToggleMmdConfig = async (cfg: MmdConfigRecord) => {
    if (!session) return;
    const next = await toggleMmdConfig(session, cfg);
    setMmdConfigs((prev) => prev.map((c) => (c.id === next.id ? next : c)));
    void mmdOrchestrator.reportEvent(session.uid, {
      service: 'monitoring',
      action: `module.${next.enabled ? 'enabled' : 'paused'}`,
      detail: `${next.serviceKey} orchestrated module switched ${next.enabled ? 'ON' : 'OFF'}`,
      severity: next.enabled ? 'success' : 'warning',
      actor: session.email,
    });
  };

  const handleAddPermissionMember = async (
    name: string,
    email: string,
    role: MemberRole
  ) => {
    if (!session) return;
    const record = await createPermissionMember(session, name, email, role);
    setPermissions((prev) => [...prev, record]);
    void mmdOrchestrator.reportEvent(session.uid, {
      service: 'users',
      action: 'member.invited',
      detail: `Granted ${role} access to ${email}`,
      severity: 'success',
      actor: session.email,
    });
  };

  const handleRemovePermissionMember = async (id: string) => {
    if (!session) return;
    await removePermissionMember(session, id);
    setPermissions((prev) => prev.filter((p) => p.id !== id));
    void mmdOrchestrator.reportEvent(session.uid, {
      service: 'users',
      action: 'member.removed',
      detail: `Revoked member access (${id})`,
      severity: 'warning',
      actor: session.email,
    });
  };

  const handleCreateAutomation = async (
    name: string,
    triggerEvent: AutomationTrigger,
    actionType: AutomationAction,
    target: string
  ) => {
    if (!session) return;
    const record = await createAutomationRule(session, name, triggerEvent, actionType, target);
    setAutomations((prev) => [record, ...prev]);
    void mmdOrchestrator.reportEvent(session.uid, {
      service: 'automation',
      action: 'workflow.created',
      detail: `${name} (${triggerEvent} -> ${actionType})`,
      severity: 'success',
      actor: session.email,
    });
  };

  const handleToggleAutomation = async (rule: AutomationRuleRecord, triggerRun = false) => {
    if (!session) return;
    const next = await toggleAutomationRule(session, rule, triggerRun);
    setAutomations((prev) => prev.map((r) => (r.id === next.id ? next : r)));
    void mmdOrchestrator.reportEvent(session.uid, {
      service: 'automation',
      action: triggerRun ? 'workflow.executed' : 'workflow.toggled',
      detail: `${next.name} (${next.executionsCount} runs)`,
      severity: 'info',
      actor: session.email,
    });
  };

  const handleDeleteAutomation = async (id: string) => {
    if (!session) return;
    await removeAutomationRule(session, id);
    setAutomations((prev) => prev.filter((r) => r.id !== id));
  };

  const handleCreateWebhook = async (url: string, events: string[]) => {
    if (!session) return;
    const record = await createWebhookEndpoint(session, url, events);
    setWebhooks((prev) => [record, ...prev]);
    void mmdOrchestrator.reportEvent(session.uid, {
      service: 'webhooks',
      action: 'webhook.registered',
      detail: `${url} (${events.join(', ')})`,
      severity: 'success',
      actor: session.email,
    });
  };

  const handleToggleWebhook = async (hook: WebhookEndpointRecord, pingOnly = false) => {
    if (!session) return;
    const next = await toggleWebhookEndpoint(session, hook, pingOnly);
    setWebhooks((prev) => prev.map((w) => (w.id === next.id ? next : w)));
    void mmdOrchestrator.reportEvent(session.uid, {
      service: 'webhooks',
      action: pingOnly ? 'webhook.pinged' : 'webhook.toggled',
      detail: `${next.url} -> HTTP ${next.lastStatusCode}`,
      severity: 'info',
      actor: session.email,
    });
  };

  const handleDeleteWebhook = async (id: string) => {
    if (!session) return;
    await removeWebhookEndpoint(session, id);
    setWebhooks((prev) => prev.filter((w) => w.id !== id));
  };

  const handleCreateTemplate = async (
    name: string,
    subject: string,
    bodyPreview: string,
    category: TemplateCategory
  ) => {
    if (!session) return;
    const record = await createEmailTemplate(session, name, subject, bodyPreview, category);
    setTemplates((prev) => [record, ...prev]);
    void mmdOrchestrator.reportEvent(session.uid, {
      service: 'notifications',
      action: 'template.created',
      detail: `Saved "${name}" (${category})`,
      severity: 'success',
      actor: session.email,
    });
  };

  const handleUpdateTemplate = async (
    id: string,
    payload: {
      name?: string;
      subject?: string;
      bodyPreview?: string;
      html?: string;
      category?: TemplateCategory;
    }
  ): Promise<EmailTemplateRecord> => {
    if (!session) throw new Error('Not authenticated');
    const updated = await updateEmailTemplate(id, payload);
    setTemplates((prev) => prev.map((t) => (t.id === id ? updated : t)));
    void mmdOrchestrator.reportEvent(session.uid, {
      service: 'notifications',
      action: 'template.updated',
      detail: `Updated "${updated.name}" (v${updated.version ?? 1})`,
      severity: 'info',
      actor: session.email,
    });
    return updated;
  };

  const handleDeleteTemplate = async (id: string) => {
    if (!session) return;
    await removeEmailTemplate(session, id);
    setTemplates((prev) => prev.filter((t) => t.id !== id));
  };

  if (!authReady && (view === 'dashboard' || view === 'account')) {
    return <RouteFallback dark />;
  }

  return (
    <FestivalBrandProvider>
      <ErrorBoundary>
      {view === 'landing' && (
        <LandingPage
          isSignedIn={Boolean(session)}
          onNavigateLogin={() => {
            setAuthError('');
            navigateTo('login');
          }}
          onNavigateSignup={() => {
            setAuthError('');
            navigateTo('signup');
          }}
          onNavigateAccount={() => {
            if (session) {
              navigateTo('account');
            } else {
              postAuthTargetRef.current = { view: 'account' };
              navigateTo('login');
            }
          }}
          onEnterWorkspace={() => {
            if (!session) {
              postAuthTargetRef.current = { view: 'dashboard', section: 'emails' };
              navigateTo('login');
              return;
            }
            navigateTo('dashboard', 'emails');
          }}
          onSelectPlan={() => {
            if (session) {
              navigateTo('dashboard', 'billing');
            } else {
              setRedirectToBillingAfterAuth(true);
              navigateTo('signup');
            }
          }}
          onNavigatePublic={(next) => navigateTo(next)}
        />
      )}

      {view === 'first-page' && (
        <Suspense fallback={<RouteFallback dark />}>
          <FirstPage
            onNavigateHome={() => navigateTo('landing')}
            onOpenWorkspace={() => {
              if (!session) {
                postAuthTargetRef.current = { view: 'dashboard', section: 'emails' };
                navigateTo('login');
                return;
              }
              navigateTo('dashboard', 'emails');
            }}
            onOpenPricing={() => {
              if (session) {
                navigateTo('dashboard', 'billing');
              } else {
                navigateTo('landing');
              }
            }}
            onOpenDocs={() => {
              navigateTo('landing');
            }}
          />
        </Suspense>
      )}

      {view === 'trust' && (
        <Suspense fallback={<RouteFallback dark />}>
          <TrustCenterPage
            onNavigateHome={() => navigateTo('landing')}
            onNavigateLogin={() => navigateTo('login')}
            onNavigateSignup={() => navigateTo('signup')}
            onNavigatePublic={(next) => navigateTo(next)}
          />
        </Suspense>
      )}

      {PUBLIC_INFO_VIEWS.has(view) && (
        <Suspense fallback={<RouteFallback dark />}>
          <PublicInfoPages
            view={view}
            isSignedIn={Boolean(session)}
            onNavigatePublic={(next) => navigateTo(next)}
            onNavigateLogin={() => {
              setAuthError('');
              navigateTo('login');
            }}
            onNavigateSignup={() => {
              setAuthError('');
              navigateTo('signup');
            }}
            onNavigateAccount={() => {
              if (session) navigateTo('account');
              else {
                postAuthTargetRef.current = { view: 'account' };
                navigateTo('login');
              }
            }}
            onEnterWorkspace={() => {
              if (!session) {
                postAuthTargetRef.current = { view: 'dashboard', section: 'emails' };
                navigateTo('login');
                return;
              }
              navigateTo('dashboard', 'emails');
            }}
            onSelectPlan={() => {
              if (session) {
                navigateTo('dashboard', 'billing');
              } else {
                setRedirectToBillingAfterAuth(true);
                navigateTo('signup');
              }
            }}
          />
        </Suspense>
      )}

      {(view === 'login' || view === 'signup') && (
        <Suspense fallback={<RouteFallback dark />}>
          <AuthPage
            mode={view}
            initialError={authError}
            onClearInitialError={() => setAuthError('')}
            onSwitchMode={(next) => {
              setAuthError('');
              navigateTo(next);
            }}
            onBackHome={() => {
              setAuthError('');
              navigateTo('landing');
            }}
            onAuthenticated={handleAuthenticated}
          />
        </Suspense>
      )}

      {view === 'mcp-consent' && (
        <Suspense fallback={<RouteFallback dark />}>
          <McpConsentPage
            session={session}
            onRequireLogin={() => {
              try {
                if (window.location.search.startsWith('?')) {
                  sessionStorage.setItem(
                    MCP_RETURN_KEY,
                    JSON.stringify({ q: window.location.search, at: Date.now() })
                  );
                }
              } catch {
                // ignore storage availability issues
              }
              navigateTo('login');
            }}
            onBackDashboard={() => navigateTo('dashboard', 'mcp-server')}
          />
        </Suspense>
      )}

      {view === 'account' && session && (
        <Suspense fallback={<RouteFallback dark />}>
          <AccountPage
            session={session}
            domains={domains}
            apiKeys={apiKeys}
            emailLogs={emailLogs}
            otpCodes={otpCodes}
            mmdConfigs={mmdConfigs}
            permissions={permissions}
            automations={automations}
            webhooks={webhooks}
            templates={templates}
            onUpdateDisplayName={handleUpdateDisplayName}
            onUpdateWorkspace={handleUpdateWorkspace}
            onSessionUpdated={(next) => {
              sessionRef.current = next;
              setSession(next);
              saveBrowserSession(next);
            }}
            onOpenDashboard={() => navigateTo('dashboard', 'emails')}
            onBackHome={() => navigateTo('landing')}
            onLogout={handleLogout}
          />
        </Suspense>
      )}

      {view === 'dashboard' && session && (
        <Suspense fallback={<RouteFallback dark />}>
          <div className="min-h-screen bg-[#040405] text-white flex flex-col lg:flex-row">
            <DashboardSidebar
              session={session}
              activeSection={section}
              onSelectSection={(next) => navigateTo('dashboard', next)}
              onUpdateWorkspace={handleUpdateWorkspace}
              onLogout={handleLogout}
              onBackToSite={() => navigateTo('landing')}
            />

            <main className="flex-1 min-w-0 px-6 sm:px-10 py-8 max-w-5xl">
              {loadingWorkspace && domains.length === 0 && apiKeys.length === 0 ? (
                <div className="space-y-4">
                  <div className="flex items-center gap-2.5 text-xs text-zinc-400">
                    <VarkyroMark size={24} variant="dark" withTile />
                    <span>Synchronizing MMD Control Plane...</span>
                  </div>
                  <div className="h-8 w-48 bg-[#111115] border border-white/10 rounded-lg animate-pulse" />
                  <div className="h-10 w-full bg-[#111115] border border-white/10 rounded-lg animate-pulse" />
                  <div className="h-64 w-full bg-[#0C0C0F] border border-white/10 rounded-xl animate-pulse" />
                </div>
              ) : section === 'overview' ? (
                <DashboardHomePage
                  session={session}
                  domains={domains}
                  apiKeys={apiKeys}
                  emailLogs={emailLogs}
                  otpCodes={otpCodes}
                  mmdConfigs={mmdConfigs}
                  permissions={permissions}
                  automations={automations}
                  webhooks={webhooks}
                  templates={templates}
                  onNavigateSection={(next) => navigateTo('dashboard', next)}
                  onStartAddDomain={() => {
                    setStartAddDomainFlow(true);
                    navigateTo('dashboard', 'domains');
                  }}
                  onToggleMmdService={handleToggleMmdConfig}
                />
              ) : section === 'domains' ? (
                <DomainsPage
                  domains={domains}
                  initialAddFlow={startAddDomainFlow}
                  onConsumeInitialAddFlow={() => setStartAddDomainFlow(false)}
                  onCreateDomain={handleCreateDomain}
                  onUpdateVerification={handleUpdateVerification}
                  onUpdateRouting={handleUpdateRouting}
                  onDeleteDomain={handleDeleteDomain}
                  onOpenDomainHealth={(domainName) => {
                    setHealthTargetDomain(domainName);
                    navigateTo('dashboard', 'domain-health');
                  }}
                />
              ) : section === 'domain-health' ? (
                <DomainHealthPage
                  domains={domains}
                  initialDomain={healthTargetDomain}
                  onNavigateDomains={() => navigateTo('dashboard', 'domains')}
                />
              ) : section === 'mail-infrastructure' ? (
                <MailInfrastructureSection />
              ) : section === 'database' ||
                section === 'storage' ||
                section === 'realtime' ||
                section === 'edge-functions' ||
                section === 'vector-db' ? (
                <DatabaseCloudSection
                  section={section}
                  onNavigateSection={(next) => navigateTo('dashboard', next)}
                />
              ) : section === 'database-api' ||
                section === 'connectors' ||
                section === 'developer-portal' ||
                section === 'mcp-server' ||
                section === 'backup-restore' ||
                section === 'data-management' ? (
                <DatabaseApiAndPortalSection
                  section={section}
                  onNavigateSection={(next) => navigateTo('dashboard', next)}
                />
              ) : section === 'inboxes' ? (
                <InboxMailboxSection defaultFromEmail={session.email || 'noreply@varkyro.com'} />
              ) : section === 'monitoring' ? (
                <MonitoringPage
                  session={session}
                  onOpenAdminQueue={() => navigateTo('dashboard', 'admin')}
                />
              ) : section === 'control-center' ? (
                <ControlCenterPage session={session} />
              ) : section === 'admin' ? (
                <AdminConsolePage
                  session={session}
                  domains={domains}
                  apiKeys={apiKeys}
                  emailLogs={emailLogs}
                  otpCodes={otpCodes}
                  mmdConfigs={mmdConfigs}
                  permissions={permissions}
                  automations={automations}
                  webhooks={webhooks}
                  templates={templates}
                  onAddPermissionMember={handleAddPermissionMember}
                  onRemovePermissionMember={handleRemovePermissionMember}
                  onGoToDomains={() => navigateTo('dashboard', 'domains')}
                />
              ) : section === 'billing' ? (
                <PricingPage
                  mode="workspace"
                  session={session}
                  onReturnToBilling={() => navigateTo('dashboard', 'billing')}
                />
              ) : section === 'account' ? (
                <AccountPage
                  embedded
                  session={session}
                  domains={domains}
                  apiKeys={apiKeys}
                  emailLogs={emailLogs}
                  otpCodes={otpCodes}
                  mmdConfigs={mmdConfigs}
                  permissions={permissions}
                  automations={automations}
                  webhooks={webhooks}
                  templates={templates}
                  onUpdateDisplayName={handleUpdateDisplayName}
                  onUpdateWorkspace={handleUpdateWorkspace}
                  onSessionUpdated={(next) => {
                    sessionRef.current = next;
                    setSession(next);
                    saveBrowserSession(next);
                  }}
                  onOpenDashboard={() => navigateTo('dashboard', 'overview')}
                  onBackHome={() => navigateTo('landing')}
                  onLogout={handleLogout}
                />
              ) : (
                <InternalSectionViews
                  section={section}
                  session={session}
                  domains={domains}
                  apiKeys={apiKeys}
                  inboxes={inboxes}
                  emailLogs={emailLogs}
                  otpCodes={otpCodes}
                  mmdConfigs={mmdConfigs}
                  permissions={permissions}
                  automations={automations}
                  webhooks={webhooks}
                  templates={templates}
                  onCreateApiKey={handleCreateApiKey}
                  onDeleteApiKey={handleDeleteApiKey}
                  onCreateInbox={handleCreateInbox}
                  onSendEmail={handleSendEmail}
                  onIssueOtp={handleIssueOtp}
                  onVerifyOtp={handleVerifyOtp}
                  onToggleMmdConfig={handleToggleMmdConfig}
                  onAddPermissionMember={handleAddPermissionMember}
                  onRemovePermissionMember={handleRemovePermissionMember}
                  onCreateAutomation={handleCreateAutomation}
                  onToggleAutomation={handleToggleAutomation}
                  onDeleteAutomation={handleDeleteAutomation}
                  onCreateWebhook={handleCreateWebhook}
                  onToggleWebhook={handleToggleWebhook}
                  onDeleteWebhook={handleDeleteWebhook}
                  onCreateTemplate={handleCreateTemplate}
                  onUpdateTemplate={handleUpdateTemplate}
                  onDeleteTemplate={handleDeleteTemplate}
                  onUpdateWorkspace={handleUpdateWorkspace}
                  onGoToDomains={() => navigateTo('dashboard', 'domains')}
                  onNavigateSection={(next) => navigateTo('dashboard', next)}
                />
              )}
            </main>
          </div>
        </Suspense>
      )}

      <OfflineIndicator />
      </ErrorBoundary>
    </FestivalBrandProvider>
  );
}
