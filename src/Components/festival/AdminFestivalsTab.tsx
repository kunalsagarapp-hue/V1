import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import { ALL_FESTIVAL_REGIONS, FESTIVAL_THEMES } from '../../lib/festivalCatalogData';
import {
  createAdminFestivalApi,
  deleteAdminFestivalApi,
  fetchFestivalAdminOverviewApi,
  syncFestivalYearApi,
  updateAdminFestivalApi,
} from '../../lib/apiClient';
import type {
  FestivalAdminAuditEntry,
  FestivalCalendarSystem,
  FestivalCategory,
  FestivalRecord,
  FestivalSyncLogEntry,
  FestivalVerificationStatus,
} from '../../lib/festivalTypes';
import { useFestivalBrand } from './FestivalBrandContext';
import { FestivalHeroAmbientLayer, FestivalLogoOverlay } from './FestivalLogoArtwork';

interface AdminFestivalsStats {
  countriesCount: number;
  indianSubdivisionsCount: number;
  totalFestivals: number;
  enabledFestivals: number;
  verifiedCount: number;
  estimatedLunarCount: number;
  needsReviewCount: number;
  rejectedCount: number;
  themesCount: number;
}

interface AdminFestivalsTabProps {
  ownerUid: string;
}

const STATUS_BADGE_CLASSES: Record<FestivalVerificationStatus, string> = {
  verified: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
  estimated_lunar: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
  needs_review: 'border-sky-500/30 bg-sky-500/10 text-sky-300',
  rejected: 'border-rose-500/30 bg-rose-500/10 text-rose-300',
};

export const AdminFestivalsTab: React.FC<AdminFestivalsTabProps> = ({ ownerUid }) => {
  const { setPreviewFestivalId, previewFestivalId } = useFestivalBrand();

  const [stats, setStats] = useState<AdminFestivalsStats | null>(null);
  const [festivals, setFestivals] = useState<FestivalRecord[]>([]);
  const [syncLogs, setSyncLogs] = useState<FestivalSyncLogEntry[]>([]);
  const [auditLogs, setAuditLogs] = useState<FestivalAdminAuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Filters
  const [query, setQuery] = useState('');
  const [countryFilter, setCountryFilter] = useState('');
  const [regionFilter, setRegionFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [calendarFilter, setCalendarFilter] = useState('');

  // Preview target inside admin stage
  const [stageFestivalId, setStageFestivalId] = useState<string>('christmas');

  // Add Festival Form
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newGreeting, setNewGreeting] = useState('');
  const [newCountry, setNewCountry] = useState('IN');
  const [newRegion, setNewRegion] = useState('');
  const [newCategory, setNewCategory] = useState<FestivalCategory>('cultural');
  const [newCalendar, setNewCalendar] = useState<FestivalCalendarSystem>('gregorian');
  const [newThemeId, setNewThemeId] = useState('default_festive');
  const [newMonth, setNewMonth] = useState(12);
  const [newDay, setNewDay] = useState(25);
  const [newDuration, setNewDuration] = useState(1);
  const [newPriority, setNewPriority] = useState(75);
  const [syncYear, setSyncYear] = useState(2026);

  const countries = useMemo(
    () => ALL_FESTIVAL_REGIONS.filter((r) => r.subdivisionType === 'country'),
    []
  );
  const indianSubdivisions = useMemo(
    () =>
      ALL_FESTIVAL_REGIONS.filter(
        (r) =>
          r.countryCode === 'IN' &&
          (r.subdivisionType === 'state' || r.subdivisionType === 'union_territory')
      ),
    []
  );

  const fetchOverview = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const qs = new URLSearchParams();
      if (query.trim()) qs.set('q', query.trim());
      if (countryFilter) qs.set('country', countryFilter);
      if (regionFilter) qs.set('region', regionFilter);
      if (statusFilter) qs.set('verificationStatus', statusFilter);
      if (calendarFilter) qs.set('calendar', calendarFilter);

      const data = (await fetchFestivalAdminOverviewApi(qs.toString())) as {
        stats: AdminFestivalsStats;
        festivals: FestivalRecord[];
        syncLogs: FestivalSyncLogEntry[];
        auditLogs: FestivalAdminAuditEntry[];
      };
      setStats(data.stats);
      setFestivals(data.festivals);
      setSyncLogs(data.syncLogs);
      setAuditLogs(data.auditLogs);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to fetch festival data.');
    } finally {
      setLoading(false);
    }
  }, [ownerUid, query, countryFilter, regionFilter, statusFilter, calendarFilter]);

  useEffect(() => {
    void fetchOverview();
  }, [fetchOverview]);

  const stageFestival =
    festivals.find((f) => f.id === stageFestivalId) ||
    festivals.find((f) => f.id === 'christmas') ||
    festivals[0] ||
    null;
  const stageTheme = stageFestival
    ? FESTIVAL_THEMES[stageFestival.themeId] || FESTIVAL_THEMES.default_festive
    : FESTIVAL_THEMES.christmas;

  const handlePatchFestival = async (id: string, patch: Record<string, unknown>, label: string) => {
    setBusy(true);
    setFeedback('');
    setErrorMsg('');
    try {
      await updateAdminFestivalApi(id, patch);
      setFeedback(label);
      await fetchOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update festival.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteFestival = async (id: string, name: string) => {
    setBusy(true);
    setFeedback('');
    setErrorMsg('');
    try {
      await deleteAdminFestivalApi(id);
      setFeedback(`Removed "${name}" from active catalog.`);
      await fetchOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete festival.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateFestival = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setBusy(true);
    setFeedback('');
    setErrorMsg('');
    try {
      const body = (await createAdminFestivalApi({
        name: newName.trim(),
        shortGreeting: newGreeting.trim() || `Happy ${newName.trim()}`,
        countryCodes: newCountry ? [newCountry] : [],
        regionCodes: newRegion ? [newRegion] : [],
        isGlobal: !newCountry,
        category: newCategory,
        calendarSystem: newCalendar,
        themeId: newThemeId,
        priority: Number(newPriority) || 75,
        verificationStatus: 'verified',
        enabled: true,
        recurrenceRule: {
          type: 'fixed_mmdd',
          month: Number(newMonth),
          day: Number(newDay),
          durationDays: Number(newDuration) || 1,
        },
      })) as { festival?: FestivalRecord };
      setFeedback(`Added "${body.festival?.name || newName}" to festival catalog.`);
      setNewName('');
      setNewGreeting('');
      setShowCreateForm(false);
      await fetchOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create festival.');
    } finally {
      setBusy(false);
    }
  };

  const handleRunSync = async () => {
    setBusy(true);
    setFeedback('');
    setErrorMsg('');
    try {
      const body = (await syncFestivalYearApi(syncYear)) as {
        syncLog?: FestivalSyncLogEntry;
      };
      setFeedback(body.syncLog?.summary || `Synced calendar occurrences for ${syncYear}.`);
      await fetchOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to run sync.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Stats Strip */}
      {stats && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {[
            { label: 'Countries', value: stats.countriesCount },
            { label: 'IN States & UTs', value: stats.indianSubdivisionsCount },
            { label: 'Total Festivals', value: stats.totalFestivals },
            { label: 'Verified', value: stats.verifiedCount },
            { label: 'Est. Lunar', value: stats.estimatedLunarCount },
            { label: 'Needs Review', value: stats.needsReviewCount },
          ].map((item) => (
            <div
              key={item.label}
              className="rounded-xl border border-white/10 bg-[#08080A] px-3.5 py-3"
            >
              <p className="text-[11px] font-mono text-zinc-400 uppercase tracking-wider">
                {item.label}
              </p>
              <p className="text-lg font-semibold text-white tabular-nums mt-0.5">{item.value}</p>
            </div>
          ))}
        </div>
      )}

      {/* Dual Location Live Preview Stage */}
      <div className="rounded-xl border border-white/12 bg-[#08080A] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-300" />
              <span>Dual Brand Transformation Stage</span>
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Live preview of Header Location A (Email Portal wordmark) and Hero Location B (central emblem monolith).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setStageFestivalId('christmas');
                setPreviewFestivalId('christmas');
                setFeedback('Global live preview switched to Christmas.');
              }}
              className="h-8 px-3 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 cursor-pointer"
            >
              Preview Christmas Live
            </button>
            {previewFestivalId && (
              <button
                type="button"
                onClick={() => {
                  setPreviewFestivalId(null);
                  setFeedback('Cleared live preview override.');
                }}
                className="h-8 px-3 rounded-lg border border-white/15 bg-[#0D0D10] text-zinc-200 text-xs font-medium hover:bg-white/10 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Clear Live Preview</span>
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Header Location A preview */}
          <div className="rounded-xl border border-white/10 bg-black p-5 flex flex-col justify-between gap-3">
            <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
              Location A · Main Header
            </span>
            <div className="flex items-center gap-2.5">
              <svg width={26} height={26} viewBox="0 0 32 32" fill="none" className="overflow-visible">
                <path
                  d="M6.5 6H13.4L20.4 23.4L24.4 13.4H27.4L21 27H15L6.5 6Z"
                  fill={stageTheme.varkyroBrand.markTintHex || '#FFFFFF'}
                />
                <FestivalLogoOverlay
                  artworkKey={stageTheme.artworkKey}
                  compact
                  accentHex={stageTheme.varkyroBrand.accentHex}
                  secondaryHex={stageTheme.varkyroBrand.secondaryHex}
                />
              </svg>
              <span
                className="relative text-[18px] font-semibold tracking-[-0.03em] text-white"
                style={{ textShadow: `0 0 18px ${stageTheme.varkyroBrand.glowRgba}` }}
              >
                Varkyro
                <span
                  aria-hidden="true"
                  className="absolute -bottom-0.5 left-0 right-0 h-[1.5px] rounded-full opacity-80"
                  style={{
                    background: `linear-gradient(90deg, ${stageTheme.varkyroBrand.wordmarkAccentHex || stageTheme.varkyroBrand.accentHex} 0%, ${stageTheme.varkyroBrand.secondaryHex} 100%)`,
                  }}
                />
              </span>
              <span
                className="text-[11px] font-mono tracking-wider px-1.5 py-0.5 rounded border"
                style={{
                  color: stageTheme.varkyroEmailBrand.badgeTextColor,
                  borderColor: stageTheme.varkyroEmailBrand.badgeBorderColor,
                  backgroundColor: stageTheme.varkyroEmailBrand.badgeBgColor,
                }}
              >
                {stageTheme.varkyroEmailBrand.labelPrefix
                  ? `${stageTheme.varkyroEmailBrand.labelPrefix} `
                  : ''}
                Email Portal
              </span>
            </div>
            <p className="text-xs text-zinc-400">
              {stageFestival ? `${stageFestival.name} — ${stageFestival.shortGreeting}` : stageTheme.name}
            </p>
          </div>

          {/* Hero Location B preview */}
          <div className="rounded-xl border border-white/10 bg-black p-5 flex items-center justify-between gap-4">
            <div className="space-y-1.5">
              <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                Location B · Hero Monolith
              </span>
              <p
                className="text-xs font-medium"
                style={{ color: stageTheme.varkyroEmailBrand.heroTitleAccentHex }}
              >
                {stageTheme.varkyroEmailBrand.heroKickerText}
              </p>
              <p className="text-[11px] text-zinc-400">
                Theme: <span className="font-mono text-zinc-200">{stageTheme.id}</span>
              </p>
            </div>
            <div
              className="relative w-24 h-24 rounded-2xl border flex items-center justify-center shrink-0 overflow-hidden"
              style={{
                background: stageTheme.varkyroEmailBrand.heroTileGradient,
                borderColor: stageTheme.varkyroEmailBrand.heroTileBorderColor,
                boxShadow: `0 0 28px ${stageTheme.varkyroBrand.glowRgba}`,
              }}
            >
              <FestivalHeroAmbientLayer
                artworkKey={stageTheme.artworkKey}
                showSnowfall={stageTheme.varkyroBrand.showSnowfall}
                showLights={stageTheme.varkyroBrand.showLights}
                showSparkles={stageTheme.varkyroBrand.showSparkles}
                accentHex={stageTheme.varkyroBrand.accentHex}
                secondaryHex={stageTheme.varkyroBrand.secondaryHex}
              />
              <svg width={44} height={44} viewBox="0 0 32 32" fill="none" className="relative z-10 overflow-visible">
                <path
                  d="M6.5 6H13.4L20.4 23.4L24.4 13.4H27.4L21 27H15L6.5 6Z"
                  fill={stageTheme.varkyroBrand.markTintHex || '#FFFFFF'}
                />
                <FestivalLogoOverlay
                  artworkKey={stageTheme.artworkKey}
                  accentHex={stageTheme.varkyroBrand.accentHex}
                  secondaryHex={stageTheme.varkyroBrand.secondaryHex}
                />
              </svg>
            </div>
          </div>
        </div>
      </div>

      {/* Feedback / Error banners */}
      {feedback && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2 text-xs text-emerald-300">
          {feedback}
        </div>
      )}
      {errorMsg && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-xs text-rose-300">
          {errorMsg}
        </div>
      )}

      {/* Controls & Filters */}
      <div className="rounded-xl border border-white/10 bg-[#08080A] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowCreateForm((v) => !v)}
              className="h-8 px-3 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Festival</span>
            </button>
            <div className="inline-flex items-center gap-1.5">
              <input
                type="number"
                min={2024}
                max={2035}
                value={syncYear}
                onChange={(e) => setSyncYear(Number(e.target.value) || 2026)}
                className="h-8 w-20 rounded-lg border border-white/15 bg-black px-2 text-xs text-white font-mono"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRunSync()}
                className="h-8 px-3 rounded-lg border border-white/15 bg-[#0D0D10] text-zinc-200 text-xs font-medium hover:bg-white/10 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
                <span>Sync Year</span>
              </button>
            </div>
          </div>

          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search festival, region, greeting..."
              className="h-8 w-full rounded-lg border border-white/15 bg-black pl-8 pr-3 text-xs text-white placeholder:text-zinc-500"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <select
            value={countryFilter}
            onChange={(e) => setCountryFilter(e.target.value)}
            className="h-8 rounded-lg border border-white/15 bg-black px-2.5 text-xs text-zinc-200"
          >
            <option value="">All Countries</option>
            {countries.map((c) => (
              <option key={c.countryCode} value={c.countryCode}>
                {c.countryName} ({c.countryCode})
              </option>
            ))}
          </select>

          <select
            value={regionFilter}
            onChange={(e) => setRegionFilter(e.target.value)}
            className="h-8 rounded-lg border border-white/15 bg-black px-2.5 text-xs text-zinc-200"
          >
            <option value="">All IN States / UTs</option>
            {indianSubdivisions.map((s) => (
              <option key={s.id} value={`IN-${s.subdivisionCode}`}>
                {s.subdivisionName}
              </option>
            ))}
          </select>

          <select
            value={calendarFilter}
            onChange={(e) => setCalendarFilter(e.target.value)}
            className="h-8 rounded-lg border border-white/15 bg-black px-2.5 text-xs text-zinc-200"
          >
            <option value="">All Calendars</option>
            <option value="gregorian">Gregorian</option>
            <option value="hindu_lunisolar">Hindu Lunisolar</option>
            <option value="hindu_solar">Hindu Solar</option>
            <option value="islamic_hijri">Islamic Hijri</option>
            <option value="chinese_lunisolar">Chinese Lunisolar</option>
            <option value="hebrew">Hebrew</option>
            <option value="buddhist">Buddhist</option>
            <option value="regional_tribal">Regional / Tribal</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-8 rounded-lg border border-white/15 bg-black px-2.5 text-xs text-zinc-200"
          >
            <option value="">All Verification Statuses</option>
            <option value="verified">Verified</option>
            <option value="estimated_lunar">Estimated Lunar</option>
            <option value="needs_review">Needs Review</option>
            <option value="rejected">Rejected</option>
          </select>
        </div>
      </div>

      {/* Add Festival Drawer */}
      {showCreateForm && (
        <form
          onSubmit={(e) => void handleCreateFestival(e)}
          className="rounded-xl border border-white/15 bg-[#0A0A0D] p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs"
        >
          <input
            required
            placeholder="Festival Name"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            className="h-8 rounded-lg border border-white/15 bg-black px-2.5 text-white"
          />
          <input
            placeholder="Short Greeting"
            value={newGreeting}
            onChange={(e) => setNewGreeting(e.target.value)}
            className="h-8 rounded-lg border border-white/15 bg-black px-2.5 text-white"
          />
          <select
            value={newCountry}
            onChange={(e) => setNewCountry(e.target.value)}
            className="h-8 rounded-lg border border-white/15 bg-black px-2.5 text-zinc-200"
          >
            <option value="">Global (All Countries)</option>
            {countries.map((c) => (
              <option key={c.countryCode} value={c.countryCode}>
                {c.countryName}
              </option>
            ))}
          </select>
          <input
            placeholder="Region code (e.g. IN-BR)"
            value={newRegion}
            onChange={(e) => setNewRegion(e.target.value.toUpperCase())}
            className="h-8 rounded-lg border border-white/15 bg-black px-2.5 text-white font-mono"
          />
          <select
            value={newCategory}
            onChange={(e) => setNewCategory(e.target.value as FestivalCategory)}
            className="h-8 rounded-lg border border-white/15 bg-black px-2.5 text-zinc-200"
          >
            <option value="cultural">Cultural</option>
            <option value="religious">Religious</option>
            <option value="national">National</option>
            <option value="state">State</option>
            <option value="regional">Regional</option>
            <option value="tribal">Tribal</option>
            <option value="harvest">Harvest</option>
            <option value="international">International</option>
          </select>
          <select
            value={newCalendar}
            onChange={(e) => setNewCalendar(e.target.value as FestivalCalendarSystem)}
            className="h-8 rounded-lg border border-white/15 bg-black px-2.5 text-zinc-200"
          >
            <option value="gregorian">Gregorian</option>
            <option value="hindu_lunisolar">Hindu Lunisolar</option>
            <option value="islamic_hijri">Islamic Hijri</option>
            <option value="regional_tribal">Regional / Tribal</option>
          </select>
          <select
            value={newThemeId}
            onChange={(e) => setNewThemeId(e.target.value)}
            className="h-8 rounded-lg border border-white/15 bg-black px-2.5 text-zinc-200"
          >
            {Object.values(FESTIVAL_THEMES).map((t) => (
              <option key={t.id} value={t.id}>
                Theme: {t.name}
              </option>
            ))}
          </select>
          <div className="flex items-center gap-1.5">
            <input
              type="number"
              min={1}
              max={12}
              value={newMonth}
              onChange={(e) => setNewMonth(Number(e.target.value))}
              className="h-8 w-14 rounded-lg border border-white/15 bg-black px-2 text-white font-mono"
              title="Month"
            />
            <input
              type="number"
              min={1}
              max={31}
              value={newDay}
              onChange={(e) => setNewDay(Number(e.target.value))}
              className="h-8 w-14 rounded-lg border border-white/15 bg-black px-2 text-white font-mono"
              title="Day"
            />
            <input
              type="number"
              min={1}
              max={14}
              value={newDuration}
              onChange={(e) => setNewDuration(Number(e.target.value))}
              className="h-8 w-14 rounded-lg border border-white/15 bg-black px-2 text-white font-mono"
              title="Duration Days"
            />
            <input
              type="number"
              min={1}
              max={100}
              value={newPriority}
              onChange={(e) => setNewPriority(Number(e.target.value))}
              className="h-8 w-14 rounded-lg border border-white/15 bg-black px-2 text-white font-mono"
              title="Priority"
            />
          </div>
          <div className="sm:col-span-2 lg:col-span-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="h-8 px-3 rounded-lg border border-white/15 text-zinc-300 hover:text-white cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="h-8 px-4 rounded-lg bg-white text-zinc-950 font-medium hover:bg-zinc-200 cursor-pointer disabled:opacity-50"
            >
              Save Festival
            </button>
          </div>
        </form>
      )}

      {/* Catalog Table */}
      <div className="rounded-xl border border-white/10 bg-[#08080A] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-white/10 bg-black/50 text-[10px] font-mono uppercase tracking-wider text-zinc-400">
              <tr>
                <th className="py-2.5 px-3">Festival</th>
                <th className="py-2.5 px-3">Scope</th>
                <th className="py-2.5 px-3">Calendar</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3">Priority</th>
                <th className="py-2.5 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-zinc-400">
                    Loading festival catalog...
                  </td>
                </tr>
              ) : festivals.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-zinc-400">
                    No festivals match the current filters.
                  </td>
                </tr>
              ) : (
                festivals.slice(0, 60).map((f) => (
                  <tr key={f.id} className="hover:bg-white/[0.02]">
                    <td className="py-2.5 px-3">
                      <p className="font-medium text-white">{f.name}</p>
                      <p className="text-[11px] text-zinc-500 font-mono">{f.id} · {f.themeId}</p>
                    </td>
                    <td className="py-2.5 px-3 text-zinc-300">
                      {f.isGlobal ? 'Global' : [...f.regionCodes, ...f.countryCodes].slice(0, 3).join(', ')}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[11px] text-zinc-400">
                      {f.calendarSystem}
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`inline-block px-2 py-0.5 rounded border text-[10px] font-mono ${STATUS_BADGE_CLASSES[f.verificationStatus]}`}
                      >
                        {f.verificationStatus}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-zinc-300">
                      {f.priority}
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          title="Preview theme"
                          onClick={() => {
                            setStageFestivalId(f.id);
                            setPreviewFestivalId(f.id);
                          }}
                          className="p-1.5 rounded text-zinc-400 hover:text-white cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Verify"
                          disabled={busy}
                          onClick={() =>
                            void handlePatchFestival(
                              f.id,
                              { verificationStatus: 'verified', enabled: true },
                              `Verified "${f.name}".`
                            )
                          }
                          className="p-1.5 rounded text-zinc-400 hover:text-emerald-300 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Reject / disable"
                          disabled={busy}
                          onClick={() =>
                            void handlePatchFestival(
                              f.id,
                              { verificationStatus: 'rejected', enabled: false },
                              `Rejected and disabled "${f.name}".`
                            )
                          }
                          className="p-1.5 rounded text-zinc-400 hover:text-amber-300 cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Remove"
                          disabled={busy}
                          onClick={() => void handleDeleteFestival(f.id, f.name)}
                          className="p-1.5 rounded text-zinc-400 hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {festivals.length > 60 && (
          <p className="px-3 py-2 border-t border-white/10 text-[11px] text-zinc-500">
            Showing first 60 of {festivals.length} matching festivals. Use filters to narrow down.
          </p>
        )}
      </div>

      {/* Sync & Audit Logs */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl border border-white/10 bg-[#08080A] p-4 space-y-2.5">
          <h3 className="text-xs font-semibold text-white">Recent Calendar Sync Runs</h3>
          {syncLogs.length === 0 ? (
            <p className="text-xs text-zinc-500">No sync runs recorded yet.</p>
          ) : (
            <div className="space-y-2 max-h-48 overflow-y-auto">
              {syncLogs.map((log) => (
                <div key={log.id} className="rounded-lg border border-white/8 bg-black p-2.5 text-[11px]">
                  <p className="text-zinc-200">{log.summary}</p>
                  <p className="text-zinc-500 font-mono mt-0.5">
                    {log.targetYear} · {log.status} · {log.triggeredBy}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-white/10 bg-[#08080A] p-4 space-y-2.5">
          <h3 className="text-xs font-semibold text-white">Festival Admin Audit Log</h3>
          {auditLogs.length === 0 ? (
            <p className="text-xs text-zinc-500">No admin changes recorded yet.</p>
          ) : (
            <div className="space-y-2 max-h-48 overflow-y-auto">
              {auditLogs.map((log) => (
                <div key={log.id} className="rounded-lg border border-white/8 bg-black p-2.5 text-[11px]">
                  <p className="text-zinc-200">
                    <span className="font-mono text-zinc-400">{log.action}</span> · {log.detail}
                  </p>
                  <p className="text-zinc-500 font-mono mt-0.5">{log.actorEmail}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
