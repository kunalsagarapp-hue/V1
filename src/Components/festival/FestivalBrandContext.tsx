import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ActiveFestivalResolution, UserFestivalPreferences } from '../../lib/festivalTypes';
import { resolveActiveFestival } from '../../lib/festivalCalendarEngine';
import { FESTIVAL_THEMES, INITIAL_FESTIVAL_CATALOG } from '../../lib/festivalCatalogData';
import { fetchActiveFestivalApi } from '../../lib/apiClient';

const CACHE_KEY = 'varkyro_festival_active_cache_v1';
const CACHE_TTL_MS = 1000 * 60 * 15; // 15 minutes
const LOCAL_PREF_KEY = 'varkyro_festival_user_prefs_v1';

const DEFAULT_PREFS: UserFestivalPreferences = {
  enabled: true,
  countryCode: null,
  stateRegionCode: null,
  preferredCalendars: [],
  preferredCategories: [],
  scopeMode: 'local',
  disabledFestivalIds: [],
  updatedAtIso: new Date().toISOString(),
};

interface FestivalBrandContextValue {
  resolution: ActiveFestivalResolution;
  preferences: UserFestivalPreferences;
  previewFestivalId: string | null;
  setPreviewFestivalId: (id: string | null) => void;
  updatePreferences: (next: Partial<UserFestivalPreferences>) => void;
  resetDefaultBranding: () => void;
  refreshActiveFestival: () => Promise<void>;
}

const FestivalBrandContext = createContext<FestivalBrandContextValue | null>(null);

function readInitialPrefs(): UserFestivalPreferences {
  try {
    const raw = typeof window !== 'undefined' ? window.localStorage.getItem(LOCAL_PREF_KEY) : null;
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<UserFestivalPreferences>;
    return { ...DEFAULT_PREFS, ...parsed };
  } catch {
    return DEFAULT_PREFS;
  }
}

function detectBrowserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata';
  } catch {
    return 'Asia/Kolkata';
  }
}

function detectPreviewFromUrl(): string | null {
  try {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    const preview = params.get('festival')?.trim().toLowerCase();
    return preview && /^[a-z0-9-]+$/.test(preview) ? preview : null;
  } catch {
    return null;
  }
}

export function getLocalDayStamp(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getMillisecondsUntilNextLocalMidnight(now: Date = new Date()): number {
  const nextMidnight = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1,
    0,
    0,
    0,
    250
  );
  return Math.max(1000, nextMidnight.getTime() - now.getTime());
}

export const FestivalBrandProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [preferences, setPreferences] = useState<UserFestivalPreferences>(() => readInitialPrefs());
  const [previewFestivalId, setPreviewFestivalId] = useState<string | null>(() => detectPreviewFromUrl());
  const [remoteResolution, setRemoteResolution] = useState<ActiveFestivalResolution | null>(null);
  const [nowDate, setNowDate] = useState<Date>(() => new Date());

  const timezone = useMemo(() => detectBrowserTimezone(), []);
  const localDayStamp = useMemo(() => getLocalDayStamp(nowDate), [nowDate]);

  // Synchronous local resolution for instant frame-1 rendering (zero FOUC/flash)
  const localResolution = useMemo<ActiveFestivalResolution>(
    () =>
      resolveActiveFestival({
        catalog: INITIAL_FESTIVAL_CATALOG,
        themes: FESTIVAL_THEMES,
        userPreferences: preferences,
        timezone,
        previewFestivalId,
        nowDate,
      }),
    [preferences, timezone, previewFestivalId, nowDate]
  );

  const refreshActiveFestival = useCallback(
    async (options?: { bypassCache?: boolean }) => {
      try {
        const currentNow = new Date();
        const dayStamp = getLocalDayStamp(currentNow);
        const qs = new URLSearchParams({ tz: timezone });
        if (preferences.countryCode) qs.set('country', preferences.countryCode);
        if (preferences.stateRegionCode) qs.set('region', preferences.stateRegionCode);
        if (preferences.scopeMode === 'global') qs.set('scope', 'global');
        if (previewFestivalId) qs.set('preview', previewFestivalId);
        if (!preferences.enabled) qs.set('enabled', 'false');

        const cacheKey = `${CACHE_KEY}:${dayStamp}:${qs.toString()}`;
        if (!options?.bypassCache && !previewFestivalId && typeof window !== 'undefined') {
          const cachedRaw = window.sessionStorage.getItem(cacheKey);
          if (cachedRaw) {
            const cached = JSON.parse(cachedRaw) as { at: number; data: ActiveFestivalResolution };
            if (Date.now() - cached.at < CACHE_TTL_MS && cached.data?.localDate === dayStamp) {
              setRemoteResolution(cached.data);
              return;
            }
          }
        }

        const res = await fetchActiveFestivalApi(qs.toString());
        if (!res.ok) return;
        const data = (await res.json()) as ActiveFestivalResolution;
        setRemoteResolution(data);
        if (!previewFestivalId && typeof window !== 'undefined') {
          window.sessionStorage.setItem(cacheKey, JSON.stringify({ at: Date.now(), data }));
        }
      } catch {
        // Graceful fallback to local synchronous resolution
      }
    },
    [preferences, timezone, previewFestivalId]
  );

  useEffect(() => {
    void refreshActiveFestival();
  }, [refreshActiveFestival, localDayStamp]);

  // Re-check at local midnight so long-lived tabs transition cleanly to the next day's festival
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let timerId: number | undefined;

    const scheduleNextMidnightCheck = () => {
      const waitMs = getMillisecondsUntilNextLocalMidnight(new Date());
      timerId = window.setTimeout(() => {
        const freshNow = new Date();
        setNowDate(freshNow);
        try {
          Object.keys(window.sessionStorage)
            .filter((k) => k.startsWith(CACHE_KEY))
            .forEach((k) => window.sessionStorage.removeItem(k));
        } catch {
          // Ignore storage access errors
        }
        void refreshActiveFestival({ bypassCache: true });
        scheduleNextMidnightCheck();
      }, waitMs);
    };

    scheduleNextMidnightCheck();
    return () => {
      if (timerId !== undefined) {
        window.clearTimeout(timerId);
      }
    };
  }, [refreshActiveFestival]);

  // Re-check when the browser tab becomes visible again
  useEffect(() => {
    if (typeof document === 'undefined') return;

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        setNowDate(new Date());
        void refreshActiveFestival({ bypassCache: true });
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [refreshActiveFestival]);

  const updatePreferences = useCallback((next: Partial<UserFestivalPreferences>) => {
    setPreferences((prev) => {
      const merged: UserFestivalPreferences = {
        ...prev,
        ...next,
        updatedAtIso: new Date().toISOString(),
      };
      try {
        if (typeof window !== 'undefined') {
          window.localStorage.setItem(LOCAL_PREF_KEY, JSON.stringify(merged));
          // Clear cached resolutions so updated region/enabled takes effect immediately
          Object.keys(window.sessionStorage)
            .filter((k) => k.startsWith(CACHE_KEY))
            .forEach((k) => window.sessionStorage.removeItem(k));
        }
      } catch {
        // Ignore storage quota errors
      }
      return merged;
    });
    setRemoteResolution(null);
  }, []);

  const resetDefaultBranding = useCallback(() => {
    setPreviewFestivalId(null);
    updatePreferences({ enabled: false });
  }, [updatePreferences]);

  // Prefer preview/local instant result when previewing or toggled off; otherwise remote when hydrated
  const activeResolution = useMemo<ActiveFestivalResolution>(() => {
    if (previewFestivalId) return localResolution;
    if (!preferences.enabled) return localResolution;
    if (remoteResolution) return remoteResolution;
    return localResolution;
  }, [previewFestivalId, preferences.enabled, remoteResolution, localResolution]);

  const value = useMemo<FestivalBrandContextValue>(
    () => ({
      resolution: activeResolution,
      preferences,
      previewFestivalId,
      setPreviewFestivalId,
      updatePreferences,
      resetDefaultBranding,
      refreshActiveFestival,
    }),
    [
      activeResolution,
      preferences,
      previewFestivalId,
      updatePreferences,
      resetDefaultBranding,
      refreshActiveFestival,
    ]
  );

  return <FestivalBrandContext.Provider value={value}>{children}</FestivalBrandContext.Provider>;
};

export function useFestivalBrand(): FestivalBrandContextValue {
  const ctx = useContext(FestivalBrandContext);
  if (!ctx) {
    return {
      resolution: resolveActiveFestival({ catalog: INITIAL_FESTIVAL_CATALOG, themes: FESTIVAL_THEMES }),
      preferences: DEFAULT_PREFS,
      previewFestivalId: null,
      setPreviewFestivalId: () => undefined,
      updatePreferences: () => undefined,
      resetDefaultBranding: () => undefined,
      refreshActiveFestival: async () => undefined,
    };
  }
  return ctx;
}

/**
 * Safe hook for shared brand components rendered anywhere (returns null gracefully if outside provider).
 */
export function useFestivalBrandSafe(): FestivalBrandContextValue | null {
  return useContext(FestivalBrandContext);
}
