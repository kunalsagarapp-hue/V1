import React, { useMemo, useState } from 'react';
import { Globe, RotateCcw, Save, Sparkles } from 'lucide-react';
import { ALL_FESTIVAL_REGIONS } from '../../lib/festivalCatalogData';
import { updateUserFestivalPreferencesApi } from '../../lib/apiClient';
import { useFestivalBrand } from './FestivalBrandContext';

interface UserFestivalPreferencesPanelProps {
  ownerUid?: string;
}

export const UserFestivalPreferencesPanel: React.FC<UserFestivalPreferencesPanelProps> = ({
  ownerUid,
}) => {
  const {
    resolution,
    preferences,
    previewFestivalId,
    setPreviewFestivalId,
    updatePreferences,
    resetDefaultBranding,
  } = useFestivalBrand();

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState('');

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

  const persistRemote = async (nextPatch: Record<string, unknown>) => {
    updatePreferences(nextPatch);
    setFeedback('Saved locally.');
    if (!ownerUid) return;
    setSaving(true);
    try {
      const res = await updateUserFestivalPreferencesApi({ ...preferences, ...nextPatch });
      if (res.ok) {
        setFeedback('Festival branding preferences saved.');
      }
    } catch {
      // Local preferences remain active even if backend sync is unavailable
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-xl border border-white/10 bg-[#08080A] p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-amber-300" />
            <span>Global Festival Branding</span>
          </h3>
          <p className="text-xs text-zinc-400 mt-0.5 max-w-xl">
            Automatically adapt the Varkyro logo and Email Portal wordmark for verified regional and international celebrations while keeping the official mark intact.
          </p>
        </div>

        <label className="inline-flex items-center gap-2 text-xs text-zinc-200 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={preferences.enabled}
            onChange={(e) => {
              const checked = e.target.checked;
              if (checked) setPreviewFestivalId(null);
              void persistRemote({ enabled: checked });
            }}
            className="rounded border-white/20 bg-black"
          />
          <span>{preferences.enabled ? 'Enabled' : 'Disabled'}</span>
        </label>
      </div>

      {/* Active Festival Status */}
      <div className="rounded-lg border border-white/10 bg-black/60 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 text-zinc-300">
          <Globe className="w-3.5 h-3.5 text-zinc-400" />
          {resolution.active && resolution.festival ? (
            <span>
              Active: <strong className="text-white">{resolution.festival.name}</strong>{' '}
              <span className="text-zinc-500">
                ({resolution.resolvedCountryCode}
                {resolution.resolvedRegionCode ? ` / ${resolution.resolvedRegionCode}` : ''}
                {resolution.isPreview ? ' · preview' : ''})
              </span>
            </span>
          ) : (
            <span>Default Varkyro branding active ({resolution.resolvedCountryCode}).</span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setPreviewFestivalId(previewFestivalId === 'christmas' ? null : 'christmas');
            }}
            className="px-2.5 py-1 rounded border border-white/15 bg-[#0D0D10] text-[11px] text-zinc-200 hover:bg-white/10 cursor-pointer"
          >
            {previewFestivalId === 'christmas' ? 'Exit Preview' : 'Preview Christmas'}
          </button>
          <button
            type="button"
            onClick={() => {
              resetDefaultBranding();
              void persistRemote({ enabled: false });
              setFeedback('Restored default Varkyro branding.');
            }}
            className="px-2.5 py-1 rounded border border-white/15 bg-[#0D0D10] text-[11px] text-zinc-300 hover:text-white inline-flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Restore Default</span>
          </button>
        </div>
      </div>

      {/* Region & Scope Controls */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
        <label className="space-y-1">
          <span className="text-[11px] font-mono text-zinc-400 uppercase tracking-wider">Country</span>
          <select
            value={preferences.countryCode || ''}
            onChange={(e) => {
              const code = e.target.value || null;
              void persistRemote({
                countryCode: code,
                stateRegionCode: code === 'IN' ? preferences.stateRegionCode : null,
              });
            }}
            className="h-9 w-full rounded-lg border border-white/15 bg-black px-2.5 text-zinc-200"
          >
            <option value="">Auto-detect (Timezone / Geo)</option>
            {countries.map((c) => (
              <option key={c.countryCode} value={c.countryCode}>
                {c.countryName} ({c.countryCode})
              </option>
            ))}
          </select>
        </label>

        <label className="space-y-1">
          <span className="text-[11px] font-mono text-zinc-400 uppercase tracking-wider">
            Indian State / UT
          </span>
          <select
            disabled={preferences.countryCode !== 'IN' && preferences.countryCode !== null}
            value={preferences.stateRegionCode || ''}
            onChange={(e) => {
              const region = e.target.value || null;
              void persistRemote({
                countryCode: region ? 'IN' : preferences.countryCode,
                stateRegionCode: region,
              });
            }}
            className="h-9 w-full rounded-lg border border-white/15 bg-black px-2.5 text-zinc-200 disabled:opacity-40"
          >
            <option value="">None (National default)</option>
            {indianSubdivisions.map((s) => (
              <option key={s.id} value={`IN-${s.subdivisionCode}`}>
                {s.subdivisionName}
              </option>
            ))}
          </select>
        </label>

        <label className="space-y-1">
          <span className="text-[11px] font-mono text-zinc-400 uppercase tracking-wider">
            Scope Mode
          </span>
          <select
            value={preferences.scopeMode}
            onChange={(e) => {
              void persistRemote({ scopeMode: e.target.value === 'global' ? 'global' : 'local' });
            }}
            className="h-9 w-full rounded-lg border border-white/15 bg-black px-2.5 text-zinc-200"
          >
            <option value="local">Local &amp; Regional</option>
            <option value="global">Global Celebrations Only</option>
          </select>
        </label>
      </div>

      {feedback && (
        <p className="text-[11px] text-emerald-300 inline-flex items-center gap-1.5">
          <Save className="w-3 h-3" />
          <span>{saving ? 'Syncing...' : feedback}</span>
        </p>
      )}
    </div>
  );
};
