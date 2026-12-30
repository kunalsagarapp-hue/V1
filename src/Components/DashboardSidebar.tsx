import React, { useState } from 'react';
import {
  Activity,
  Archive,
  BarChart3,
  BookOpen,
  Boxes,
  Check,
  ChevronDown,
  Code2,
  Cpu,
  CreditCard,
  Database,
  FileText,
  Globe,
  HardDrive,
  HelpCircle,
  Home,
  Inbox,
  KeyRound,
  LogOut,
  Mail,
  Menu,
  Network,
  Plus,
  Radio,
  ScrollText,
  Server,
  Settings,
  Shield,
  ShieldCheck,
  Terminal,
  Trash2,
  User,
  Users,
  Webhook,
  Workflow,
  X,
  Zap,
} from 'lucide-react';
import { VarkyroMark } from '../Logo';
import type { DashboardSection, UserSession } from '../lib/types';

interface DashboardSidebarProps {
  session: UserSession;
  activeSection: DashboardSection;
  onSelectSection: (section: DashboardSection) => void;
  onUpdateWorkspace: (name: string) => void;
  onLogout: () => void;
  onBackToSite: () => void;
}

interface NavItem {
  id: DashboardSection;
  label: string;
  icon: React.ReactNode;
}

const GROUP_1: NavItem[] = [
  { id: 'emails', label: 'Emails', icon: <Mail className="w-4 h-4" /> },
  { id: 'templates', label: 'Templates', icon: <FileText className="w-4 h-4" /> },
  { id: 'audience', label: 'Audience', icon: <Users className="w-4 h-4" /> },
];

const GROUP_2: NavItem[] = [
  { id: 'inboxes', label: 'Inboxes', icon: <Inbox className="w-4 h-4" /> },
  { id: 'broadcasts', label: 'Broadcasts', icon: <Radio className="w-4 h-4" /> },
  { id: 'automations', label: 'Automations', icon: <Workflow className="w-4 h-4" /> },
];

const GROUP_3: NavItem[] = [
  { id: 'metrics', label: 'Metrics', icon: <BarChart3 className="w-4 h-4" /> },
  { id: 'domains', label: 'Domains', icon: <Globe className="w-4 h-4" /> },
  { id: 'domain-health', label: 'Domain Health', icon: <Activity className="w-4 h-4" /> },
  { id: 'mail-infrastructure', label: 'Mail Infrastructure', icon: <Server className="w-4 h-4" /> },
  { id: 'logs', label: 'Logs', icon: <ScrollText className="w-4 h-4" /> },
  { id: 'api-keys', label: 'Email API keys', icon: <KeyRound className="w-4 h-4" /> },
  { id: 'webhooks', label: 'Webhooks', icon: <Webhook className="w-4 h-4" /> },
  { id: 'settings', label: 'Settings', icon: <Settings className="w-4 h-4" /> },
];

const DB_CLOUD_GROUP: NavItem[] = [
  { id: 'database', label: 'Database', icon: <Database className="w-4 h-4" /> },
  { id: 'storage', label: 'Storage', icon: <HardDrive className="w-4 h-4" /> },
  { id: 'realtime', label: 'Realtime', icon: <Radio className="w-4 h-4" /> },
  { id: 'edge-functions', label: 'Edge Functions', icon: <Zap className="w-4 h-4" /> },
  { id: 'vector-db', label: 'Vector DB', icon: <Network className="w-4 h-4" /> },
];

const PLATFORM_GROUP: NavItem[] = [
  { id: 'database-api', label: 'Database API', icon: <KeyRound className="w-4 h-4" /> },
  { id: 'connectors', label: 'Connectors', icon: <Boxes className="w-4 h-4" /> },
  { id: 'developer-portal', label: 'Developer Portal', icon: <Code2 className="w-4 h-4" /> },
  { id: 'mcp-server', label: 'MCP Server', icon: <Terminal className="w-4 h-4" /> },
  { id: 'backup-restore', label: 'Backup & Migrate', icon: <Archive className="w-4 h-4" /> },
];

const GROUP_4: NavItem[] = [
  { id: 'overview', label: 'MMD Control Plane', icon: <Home className="w-4 h-4" /> },
  { id: 'control-center', label: 'Control Center', icon: <Cpu className="w-4 h-4" /> },
  { id: 'otp', label: 'OTP Service', icon: <ShieldCheck className="w-4 h-4" /> },
  { id: 'monitoring', label: 'Monitoring', icon: <Server className="w-4 h-4" /> },
  { id: 'admin', label: 'Admin Console', icon: <Shield className="w-4 h-4" /> },
  { id: 'data-management', label: 'Data & Deletion', icon: <Trash2 className="w-4 h-4" /> },
  { id: 'billing', label: 'Billing', icon: <CreditCard className="w-4 h-4" /> },
  { id: 'account', label: 'Account', icon: <User className="w-4 h-4" /> },
];

export const DashboardSidebar: React.FC<DashboardSidebarProps> = ({
  session,
  activeSection,
  onSelectSection,
  onUpdateWorkspace,
  onLogout,
  onBackToSite,
}) => {
  const [teamMenuOpen, setTeamMenuOpen] = useState(false);
  const [creatingTeam, setCreatingTeam] = useState(false);
  const [newTeamName, setNewTeamName] = useState('');
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleCreateTeam = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTeamName.trim()) return;
    onUpdateWorkspace(newTeamName.trim());
    setNewTeamName('');
    setCreatingTeam(false);
    setTeamMenuOpen(false);
  };

  const renderNavContent = () => (
    <div className="flex flex-col h-full bg-[#070709] border-r border-white/10 select-none">
      {/* Workspace switcher header */}
      <div className="p-3.5 relative">
        <button
          type="button"
          onClick={() => setTeamMenuOpen((prev) => !prev)}
          className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg hover:bg-white/8 transition-colors cursor-pointer"
        >
          <span className="flex items-center gap-2.5 min-w-0">
            <VarkyroMark size={22} variant="dark" withTile />
            <span className="text-sm font-medium text-white truncate">
              {session.workspaceName}
            </span>
          </span>
          <ChevronDown className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
        </button>

        {teamMenuOpen && (
          <div className="absolute left-3 right-3 top-14 z-50 rounded-xl bg-[#0C0C0F] border border-white/15 shadow-[0_24px_64px_rgba(0,0,0,0.85)] overflow-hidden">
            <div className="p-3 border-b border-white/10">
              <p className="text-[11px] font-medium text-zinc-400 mb-2 px-1">Team</p>
              <div className="flex items-center justify-between px-2 py-1.5 rounded-lg bg-[#111115] border border-white/10">
                <span className="flex items-center gap-2 min-w-0">
                  <VarkyroMark size={20} variant="dark" withTile />
                  <span className="text-xs font-medium text-white truncate">
                    {session.workspaceName}
                  </span>
                </span>
                <Check className="w-3.5 h-3.5 text-white shrink-0" />
              </div>

              {creatingTeam ? (
                <form onSubmit={handleCreateTeam} className="mt-2 flex gap-1.5">
                  <input
                    type="text"
                    value={newTeamName}
                    onChange={(e) => setNewTeamName(e.target.value)}
                    placeholder="team.varkyro.app"
                    className="flex-1 min-w-0 h-8 px-2 text-xs rounded-md bg-black border border-white/15 text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/40"
                    autoFocus
                  />
                  <button
                    type="submit"
                    className="px-2.5 h-8 rounded-md bg-white text-zinc-950 hover:bg-zinc-200 text-xs font-medium cursor-pointer"
                  >
                    Save
                  </button>
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => setCreatingTeam(true)}
                  className="mt-1.5 w-full flex items-center gap-2 px-2 py-1.5 text-xs text-zinc-300 hover:bg-white/8 hover:text-white rounded-lg cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-zinc-400" />
                  <span>Create team</span>
                </button>
              )}
            </div>

            <div className="p-2">
              <p className="px-2 py-1 text-xs text-zinc-500 truncate">{session.email}</p>
              <button
                type="button"
                onClick={() => {
                  setTeamMenuOpen(false);
                  setMobileOpen(false);
                  onSelectSection('account');
                }}
                className="w-full flex items-center gap-2 px-2 py-1.5 text-xs text-zinc-300 hover:bg-white/8 hover:text-white rounded-lg cursor-pointer"
              >
                <User className="w-3.5 h-3.5 text-zinc-400" />
                <span>My profile</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setTeamMenuOpen(false);
                  onLogout();
                }}
                className="w-full flex items-center gap-2 px-2 py-1.5 text-xs text-zinc-300 hover:bg-white/8 hover:text-white rounded-lg cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5 text-zinc-400" />
                <span>Log out</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Navigation Groups */}
      <nav className="flex-1 px-2.5 py-2 space-y-4 overflow-y-auto">
        {[
          { label: 'Email Platform', items: GROUP_1 },
          { label: null, items: GROUP_2 },
          { label: null, items: GROUP_3 },
          { label: 'Database Cloud', items: DB_CLOUD_GROUP },
          { label: 'APIs & Ecosystem', items: PLATFORM_GROUP },
          { label: 'Workspace & Control', items: GROUP_4 },
        ].map((group, gIdx) => (
          <div
            key={gIdx}
            className={gIdx > 0 ? 'pt-3.5 border-t border-white/10 space-y-0.5' : 'space-y-0.5'}
          >
            {group.label && (
              <p className="px-2.5 pb-1 text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                {group.label}
              </p>
            )}
            {group.items.map((item) => {
              const active = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onSelectSection(item.id);
                    setMobileOpen(false);
                  }}
                  className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[13px] transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-white/12 text-white font-medium'
                      : 'text-zinc-400 hover:text-white hover:bg-white/6'
                  }`}
                >
                  <span className={active ? 'text-white shrink-0' : 'text-zinc-500 shrink-0'}>
                    {item.icon}
                  </span>
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      {/* Bottom Utility Strip */}
      <div className="px-3.5 py-3 border-t border-white/10 flex items-center justify-between text-xs text-zinc-500">
        <button
          type="button"
          onClick={onBackToSite}
          className="inline-flex items-center gap-1.5 hover:text-white transition-colors cursor-pointer"
        >
          <BookOpen className="w-3.5 h-3.5" />
          <span>Public site</span>
        </button>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => onSelectSection('overview')}
            title="MMD Core"
            className="hover:text-white transition-colors cursor-pointer"
          >
            <Activity className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onSelectSection('account')}
            title="Account & Export"
            className="hover:text-white transition-colors cursor-pointer"
          >
            <HelpCircle className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-[240px] shrink-0 h-screen sticky top-0">
        {renderNavContent()}
      </aside>

      {/* Mobile Top Header */}
      <div className="lg:hidden sticky top-0 z-30 bg-[#040405]/95 backdrop-blur-md border-b border-white/10 px-4 h-14 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <VarkyroMark size={24} variant="dark" withTile />
          <span className="text-sm font-semibold text-white">{session.workspaceName}</span>
        </div>
        <button
          type="button"
          onClick={() => setMobileOpen(true)}
          className="p-2 rounded-lg text-zinc-300 hover:bg-white/10 hover:text-white cursor-pointer"
          aria-label="Open navigation"
        >
          <Menu className="w-5 h-5" />
        </button>
      </div>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative w-[260px] max-w-[82vw] h-full bg-[#070709] z-10">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="absolute top-3 right-3 p-1.5 rounded-lg text-zinc-400 hover:text-white z-20 cursor-pointer"
              aria-label="Close navigation"
            >
              <X className="w-4 h-4" />
            </button>
            {renderNavContent()}
          </div>
        </div>
      )}
    </>
  );
};
