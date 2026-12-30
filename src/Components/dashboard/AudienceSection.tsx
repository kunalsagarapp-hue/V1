import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Filter,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Tags,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import {
  createAudienceContact,
  createAudienceProperty,
  createAudienceSegment,
  createAudienceTopic,
  deleteAudienceContact,
  deleteAudienceProperty,
  deleteAudienceTopic,
  fetchAudienceSnapshot,
  importAudienceContacts,
} from '../../lib/apiClient';
import { VarkyroMark } from '../../Logo';
import type {
  AudienceContactRecord,
  AudiencePropertyRecord,
  AudienceSegmentRecord,
  AudienceTopicRecord,
  UserSession,
} from '../../lib/types';

type AudienceTab = 'contacts' | 'properties' | 'segments' | 'topics';

interface AudienceSectionProps {
  session: UserSession;
}

export const AudienceSection: React.FC<AudienceSectionProps> = ({ session }) => {
  const [tab, setTab] = useState<AudienceTab>('contacts');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const [contacts, setContacts] = useState<AudienceContactRecord[]>([]);
  const [properties, setProperties] = useState<AudiencePropertyRecord[]>([]);
  const [segments, setSegments] = useState<AudienceSegmentRecord[]>([]);
  const [topics, setTopics] = useState<AudienceTopicRecord[]>([]);

  // Modal & form states
  const [showAddContact, setShowAddContact] = useState(false);
  const [showImportCsv, setShowImportCsv] = useState(false);
  const [csvText, setCsvText] = useState('email,firstName,lastName,subscribed\n');
  const [csvSegment, setCsvSegment] = useState('');
  const [csvResult, setCsvResult] = useState<string | null>(null);
  const [cEmail, setCEmail] = useState('');
  const [cFirst, setCFirst] = useState('');
  const [cLast, setCLast] = useState('');
  const [cSubscribed, setCSubscribed] = useState(true);

  const [propName, setPropName] = useState('');
  const [propType, setPropType] = useState<'string' | 'number' | 'boolean'>('string');
  const [propDefault, setPropDefault] = useState('');

  const [segName, setSegName] = useState('');
  const [segDesc, setSegDesc] = useState('');

  const [topicName, setTopicName] = useState('');
  const [topicDesc, setTopicDesc] = useState('');
  const [topicDefaultSub, setTopicDefaultSub] = useState(true);

  const loadSnapshot = useCallback(async () => {
    setLoading(true);
    try {
      const snap = await fetchAudienceSnapshot();
      setContacts(snap.contacts);
      setProperties(snap.properties);
      setSegments(snap.segments);
      setTopics(snap.topics);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSnapshot();
  }, [loadSnapshot]);

  const handleAddContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cEmail.includes('@')) return;
    setBusy(true);
    try {
      await createAudienceContact({
        email: cEmail.trim().toLowerCase(),
        firstName: cFirst.trim() || undefined,
        lastName: cLast.trim() || undefined,
        subscribed: cSubscribed,
      });
      setCEmail('');
      setCFirst('');
      setCLast('');
      setShowAddContact(false);
      await loadSnapshot();
    } finally {
      setBusy(false);
    }
  };

  const handleImportCsvFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setCsvText(text);
    e.target.value = '';
  };

  const handleSubmitCsvImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!csvText.trim()) return;
    setBusy(true);
    setCsvResult(null);
    try {
      const res = await importAudienceContacts({
        csvText,
        segment: csvSegment || undefined,
      });
      setCsvResult(
        `Imported ${res.importedCount} contact(s), skipped ${res.skippedCount} duplicate(s), ${res.invalidCount} invalid row(s).`
      );
      await loadSnapshot();
    } catch (err) {
      setCsvResult(err instanceof Error ? err.message : 'CSV import failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddProperty = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!propName.trim()) return;
    setBusy(true);
    try {
      await createAudienceProperty({
        label: propName.trim(),
        type: propType,
        defaultValue: propDefault.trim() || undefined,
      });
      setPropName('');
      setPropDefault('');
      await loadSnapshot();
    } finally {
      setBusy(false);
    }
  };

  const handleAddSegment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!segName.trim()) return;
    setBusy(true);
    try {
      await createAudienceSegment({
        name: segName.trim(),
        description: segDesc.trim(),
      });
      setSegName('');
      setSegDesc('');
      await loadSnapshot();
    } finally {
      setBusy(false);
    }
  };

  const handleAddTopic = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!topicName.trim()) return;
    setBusy(true);
    try {
      await createAudienceTopic({
        name: topicName.trim(),
        description: topicDesc.trim(),
        defaultOptIn: topicDefaultSub,
      });
      setTopicName('');
      setTopicDesc('');
      await loadSnapshot();
    } finally {
      setBusy(false);
    }
  };

  const totalContacts = contacts.length;
  const optedIn = contacts.filter((c) => c.subscribed).length;
  const unsubscribed = contacts.filter((c) => !c.subscribed).length;
  const cutoff30d = Date.now() - 30 * 24 * 60 * 60 * 1000;
  const new30d = contacts.filter((c) => Date.parse(c.createdAtIso) >= cutoff30d).length;

  const filteredContacts = contacts.filter((c) => {
    const q = searchQuery.toLowerCase();
    return (
      !q ||
      c.email.toLowerCase().includes(q) ||
      (c.firstName || '').toLowerCase().includes(q) ||
      (c.lastName || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-white">Audience</h1>
          <p className="text-xs text-zinc-400 mt-0.5">
            Manage contacts, custom attributes, dynamic segments, and subscription preference topics.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadSnapshot()}
            className="h-9 px-3 rounded-lg border border-white/15 bg-[#0D0D10] text-xs font-medium text-zinc-200 hover:bg-white/10 hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setCsvResult(null);
              setShowImportCsv(true);
            }}
            className="h-9 px-3 rounded-lg border border-white/15 bg-[#0D0D10] text-xs font-medium text-zinc-200 hover:bg-white/10 hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Import CSV</span>
          </button>
          <button
            type="button"
            onClick={() => setShowAddContact(true)}
            className="h-9 px-3.5 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add contact</span>
          </button>
        </div>
      </div>

      {/* 4 Tabs */}
      <div className="flex flex-wrap items-center gap-1 border-b border-white/10">
        {(
          [
            { id: 'contacts', label: `Contacts (${contacts.length})` },
            { id: 'properties', label: `Properties (${properties.length})` },
            { id: 'segments', label: `Segments (${segments.length})` },
            { id: 'topics', label: `Topics (${topics.length})` },
          ] as Array<{ id: AudienceTab; label: string }>
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`px-3.5 py-2 text-xs font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tab === item.id
                ? 'border-white text-white'
                : 'border-transparent text-zinc-400 hover:text-white'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* CONTACTS TAB */}
      {tab === 'contacts' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            {[
              { label: 'ALL CONTACTS', value: totalContacts },
              { label: 'OPTED IN', value: optedIn },
              { label: 'UNSUBSCRIBED', value: unsubscribed },
              { label: 'NEW (30D)', value: new30d },
            ].map((stat) => (
              <div key={stat.label} className="rounded-xl border border-white/10 bg-[#08080A] p-4">
                <p className="text-[11px] font-mono uppercase tracking-wider text-zinc-500">
                  {stat.label}
                </p>
                <p className="mt-1.5 text-2xl font-semibold text-white font-mono tabular-nums">
                  {stat.value}
                </p>
              </div>
            ))}
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search contacts by email or name..."
              className="w-full h-9 pl-9 pr-3 rounded-lg bg-[#0D0D10] border border-white/15 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
            />
          </div>

          {filteredContacts.length === 0 ? (
            <div className="rounded-xl border border-white/10 bg-[#08080A] py-14 px-6 flex flex-col items-center text-center">
              <div className="w-10 h-10 rounded-xl border border-white/15 bg-[#0D0D10] flex items-center justify-center mb-3">
                <Users className="w-5 h-5 text-zinc-300" />
              </div>
              <h2 className="text-base font-semibold text-white">No contacts yet</h2>
              <p className="mt-1 text-sm text-zinc-400 max-w-sm">
                Add your first recipient manually or sync contacts from your application via the Audience REST API.
              </p>
              <button
                type="button"
                onClick={() => setShowAddContact(true)}
                className="mt-4 px-4 py-2 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add contact</span>
              </button>
            </div>
          ) : (
            <div className="rounded-xl border border-white/10 bg-[#08080A] overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#0C0C0F] border-b border-white/10 text-zinc-400">
                  <tr>
                    <th className="py-3 px-4 font-medium">Email</th>
                    <th className="py-3 px-4 font-medium">Name</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-4 font-medium text-right">Added</th>
                    <th className="py-3 px-4 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {filteredContacts.map((c) => (
                    <tr key={c.id} className="hover:bg-white/[0.03]">
                      <td className="py-3 px-4 font-mono text-white">{c.email}</td>
                      <td className="py-3 px-4 text-zinc-300">
                        {[c.firstName, c.lastName].filter(Boolean).join(' ') || '—'}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-medium border ${
                            c.subscribed
                              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/25'
                              : 'bg-white/10 text-zinc-400 border-white/15'
                          }`}
                        >
                          {c.subscribed ? 'Subscribed' : 'Unsubscribed'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right text-zinc-400 tabular-nums">
                        {new Date(c.createdAtIso).toLocaleDateString()}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            void deleteAudienceContact(c.id).then(loadSnapshot)
                          }
                          className="p-1 text-zinc-400 hover:text-red-400 cursor-pointer"
                          aria-label={`Delete ${c.email}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* PROPERTIES TAB */}
      {tab === 'properties' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <form
            onSubmit={handleAddProperty}
            className="rounded-xl border border-white/10 bg-[#08080A] p-5 space-y-3.5"
          >
            <h2 className="text-sm font-semibold text-white">Create Contact Property</h2>
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Property Key</label>
              <input
                type="text"
                value={propName}
                onChange={(e) => setPropName(e.target.value)}
                placeholder="plan_tier"
                required
                className="w-full h-9 px-3 rounded-lg border border-white/15 bg-[#0D0D10] text-xs font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Data Type</label>
              <select
                value={propType}
                onChange={(e) =>
                  setPropType(e.target.value as 'string' | 'number' | 'boolean')
                }
                className="w-full h-9 px-3 rounded-lg border border-white/15 bg-[#0D0D10] text-xs text-white focus:outline-none focus:border-white/45"
              >
                <option className="bg-[#0D0D10] text-white" value="string">string</option>
                <option className="bg-[#0D0D10] text-white" value="number">number</option>
                <option className="bg-[#0D0D10] text-white" value="boolean">boolean</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Default Value (optional)</label>
              <input
                type="text"
                value={propDefault}
                onChange={(e) => setPropDefault(e.target.value)}
                placeholder="free"
                className="w-full h-9 px-3 rounded-lg border border-white/15 bg-[#0D0D10] text-xs font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full h-9 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 cursor-pointer disabled:opacity-60"
            >
              Add Property
            </button>
          </form>

          <div className="lg:col-span-2 rounded-xl border border-white/10 bg-[#08080A] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-white/10 bg-[#0C0C0F]">
              <h2 className="text-sm font-semibold text-white">Schema Attributes</h2>
            </div>
            <div className="divide-y divide-white/10">
              {properties.length === 0 ? (
                <p className="py-12 px-5 text-center text-xs text-zinc-500">
                  No custom contact properties defined yet.
                </p>
              ) : (
                properties.map((p) => (
                  <div key={p.id} className="px-5 py-3 flex items-center justify-between text-xs">
                    <div>
                      <p className="font-mono font-medium text-white">{p.label}</p>
                      <p className="text-zinc-400 mt-0.5">
                        Key: {p.key} · Type: {p.type}
                        {p.defaultValue ? ` · Default: ${p.defaultValue}` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void deleteAudienceProperty(p.id).then(loadSnapshot)
                      }
                      className="p-1.5 text-zinc-400 hover:text-red-400 cursor-pointer"
                      aria-label={`Delete property ${p.label}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* SEGMENTS TAB */}
      {tab === 'segments' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <form
            onSubmit={handleAddSegment}
            className="rounded-xl border border-white/10 bg-[#08080A] p-5 space-y-3.5"
          >
            <h2 className="text-sm font-semibold text-white">New Audience Segment</h2>
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Segment Name</label>
              <input
                type="text"
                value={segName}
                onChange={(e) => setSegName(e.target.value)}
                placeholder="Active Developers"
                required
                className="w-full h-9 px-3 rounded-lg border border-white/15 bg-[#0D0D10] text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Filter Description</label>
              <input
                type="text"
                value={segDesc}
                onChange={(e) => setSegDesc(e.target.value)}
                placeholder="Subscribed contacts with API activity"
                className="w-full h-9 px-3 rounded-lg border border-white/15 bg-[#0D0D10] text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full h-9 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 cursor-pointer disabled:opacity-60"
            >
              Create Segment
            </button>
          </form>

          <div className="lg:col-span-2 rounded-xl border border-white/10 bg-[#08080A] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-white/10 bg-[#0C0C0F] flex items-center gap-2">
              <Filter className="w-4 h-4 text-zinc-300" />
              <h2 className="text-sm font-semibold text-white">Saved Segments</h2>
            </div>
            <div className="divide-y divide-white/10">
              {segments.length === 0 ? (
                <p className="py-12 px-5 text-center text-xs text-zinc-500">
                  No segments configured yet. Create a segment to target broadcasts and automations.
                </p>
              ) : (
                segments.map((s) => (
                  <div key={s.id} className="px-5 py-3.5 flex items-center justify-between text-xs">
                    <div>
                      <p className="font-medium text-white">{s.name}</p>
                      <p className="text-zinc-400 mt-0.5">{s.description || 'Dynamic filter'}</p>
                    </div>
                    <span className="px-2.5 py-0.5 rounded bg-white/10 border border-white/15 font-mono text-zinc-200 tabular-nums">
                      {contacts.filter((c) => c.segments.includes(s.id)).length} contacts
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* TOPICS TAB */}
      {tab === 'topics' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="space-y-4">
            <form
              onSubmit={handleAddTopic}
              className="rounded-xl border border-white/10 bg-[#08080A] p-5 space-y-3.5"
            >
              <div className="flex items-center gap-2">
                <Tags className="w-4 h-4 text-zinc-300" />
                <h2 className="text-sm font-semibold text-white">Create Subscription Topic</h2>
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Topic Name</label>
                <input
                  type="text"
                  value={topicName}
                  onChange={(e) => setTopicName(e.target.value)}
                  placeholder="Product Changelog"
                  required
                  className="w-full h-9 px-3 rounded-lg border border-white/15 bg-[#0D0D10] text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Description</label>
                <input
                  type="text"
                  value={topicDesc}
                  onChange={(e) => setTopicDesc(e.target.value)}
                  placeholder="Release notes and SDK upgrades"
                  className="w-full h-9 px-3 rounded-lg border border-white/15 bg-[#0D0D10] text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={topicDefaultSub}
                  onChange={(e) => setTopicDefaultSub(e.target.checked)}
                />
                <span>Opt-in new contacts by default</span>
              </label>
              <button
                type="submit"
                disabled={busy}
                className="w-full h-9 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 cursor-pointer disabled:opacity-60"
              >
                Create Topic
              </button>
            </form>

            {/* Topic list */}
            <div className="rounded-xl border border-white/10 bg-[#08080A] overflow-hidden">
              <div className="px-4 py-3 border-b border-white/10 bg-[#0C0C0F]">
                <h3 className="text-xs font-semibold text-white">Configured Topics</h3>
              </div>
              <div className="divide-y divide-white/10">
                {topics.length === 0 ? (
                  <p className="py-6 px-4 text-center text-xs text-zinc-500">
                    No subscription topics yet.
                  </p>
                ) : (
                  topics.map((t) => (
                    <div key={t.id} className="px-4 py-3 flex items-center justify-between text-xs">
                      <div>
                        <p className="font-medium text-white">{t.name}</p>
                        <p className="text-[11px] text-zinc-400">
                          {t.defaultOptIn ? 'Opt-in by default' : 'Opt-out by default'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          void deleteAudienceTopic(t.id).then(loadSnapshot)
                        }
                        className="p-1 text-zinc-400 hover:text-red-400 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Live Preference Center Preview Card matching Varkyro dark card spec */}
          <div className="lg:col-span-2 rounded-xl border border-white/10 bg-black p-8 flex items-center justify-center">
            <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#0A0A0D] p-7 text-center space-y-5">
              <div className="flex justify-center">
                <VarkyroMark size={32} variant="dark" />
              </div>
              <div>
                <h3 className="text-lg font-semibold text-white">
                  Do you want to unsubscribe?
                </h3>
                <p className="text-xs text-zinc-400 mt-1.5">
                  Choose which updates from {session.workspaceName} you wish to continue receiving.
                </p>
              </div>
              <div className="rounded-xl border border-white/10 bg-black/50 divide-y divide-white/10 text-left">
                {topics.length === 0 ? (
                  <div className="p-4 text-xs text-zinc-400 flex items-center justify-between">
                    <span>Transactional &amp; Security Alerts</span>
                    <span className="inline-flex items-center gap-1 text-emerald-400">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Active
                    </span>
                  </div>
                ) : (
                  topics.map((t) => (
                    <div key={t.id} className="p-3.5 flex items-center justify-between text-xs">
                      <div>
                        <p className="font-medium text-white">{t.name}</p>
                        {t.description && (
                          <p className="text-[11px] text-zinc-400">{t.description}</p>
                        )}
                      </div>
                      <span className="px-2 py-0.5 rounded bg-white/10 text-zinc-200 text-[11px]">
                        {t.defaultOptIn ? 'Subscribed' : 'Optional'}
                      </span>
                    </div>
                  ))
                )}
              </div>
              <p className="text-[11px] text-zinc-500 pt-1">Powered by Varkyro</p>
            </div>
          </div>
        </div>
      )}

      {/* Add Contact Modal */}
      {showAddContact && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleAddContact}
            className="w-full max-w-md rounded-2xl border border-white/15 bg-[#0C0C0F] text-white shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">Add Contact</h3>
              <button
                type="button"
                onClick={() => setShowAddContact(false)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3.5 text-xs">
              <div>
                <label className="block font-medium text-zinc-300 mb-1">Email address</label>
                <input
                  type="email"
                  value={cEmail}
                  onChange={(e) => setCEmail(e.target.value)}
                  placeholder="user@example.com"
                  required
                  className="w-full h-9 px-3 rounded-lg border border-white/15 bg-[#0D0D10] font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-zinc-300 mb-1">First name</label>
                  <input
                    type="text"
                    value={cFirst}
                    onChange={(e) => setCFirst(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-white/15 bg-[#0D0D10] text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
                  />
                </div>
                <div>
                  <label className="block font-medium text-zinc-300 mb-1">Last name</label>
                  <input
                    type="text"
                    value={cLast}
                    onChange={(e) => setCLast(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-white/15 bg-[#0D0D10] text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={cSubscribed}
                  onChange={(e) => setCSubscribed(e.target.checked)}
                />
                <span>Opted in for broadcasts and notifications</span>
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddContact(false)}
                  className="h-9 px-3.5 rounded-lg border border-white/15 bg-[#0D0D10] text-zinc-200 hover:bg-white/10 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="h-9 px-4 rounded-lg bg-white text-zinc-950 font-medium hover:bg-zinc-200 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Save contact</span>
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* CSV Import Modal */}
      {showImportCsv && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitCsvImport}
            className="w-full max-w-lg rounded-2xl border border-white/15 bg-[#0C0C0F] text-white shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">Import Contacts via CSV</h3>
              <button
                type="button"
                onClick={() => setShowImportCsv(false)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/15 bg-[#0D0D10] text-zinc-200 hover:bg-white/10 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload .csv file</span>
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    onChange={(e) => void handleImportCsvFile(e)}
                    className="hidden"
                  />
                </label>
                {segments.length > 0 && (
                  <select
                    value={csvSegment}
                    onChange={(e) => setCsvSegment(e.target.value)}
                    className="h-8 px-2.5 rounded-lg border border-white/15 bg-[#0D0D10] text-xs text-white"
                  >
                    <option value="">No segment assignment</option>
                    {segments.map((s) => (
                      <option key={s.id} value={s.id}>
                        Assign segment: {s.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div>
                <label className="block font-medium text-zinc-300 mb-1">
                  CSV Payload (email, firstName, lastName, subscribed)
                </label>
                <textarea
                  rows={6}
                  value={csvText}
                  onChange={(e) => setCsvText(e.target.value)}
                  className="w-full p-3 rounded-lg border border-white/15 bg-[#0D0D10] font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
                />
              </div>

              {csvResult && (
                <div className="p-3 rounded-lg border border-white/15 bg-[#08080A] text-zinc-200">
                  {csvResult}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowImportCsv(false)}
                  className="h-9 px-3.5 rounded-lg border border-white/15 bg-[#0D0D10] text-zinc-200 hover:bg-white/10 hover:text-white cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="h-9 px-4 rounded-lg bg-white text-zinc-950 font-medium hover:bg-zinc-200 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Import contacts</span>
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
