import crypto from 'node:crypto';
import {
  ALL_FESTIVAL_REGIONS,
  FESTIVAL_THEMES,
  INITIAL_FESTIVAL_CATALOG,
} from '../../src/lib/festivalCatalogData.ts';
import {
  computeFestivalOccurrence,
  resolveActiveFestival,
} from '../../src/lib/festivalCalendarEngine.ts';
import type {
  ActiveFestivalResolution,
  FestivalAdminAuditEntry,
  FestivalCalendarSystem,
  FestivalCategory,
  FestivalRecord,
  FestivalRecurrenceRule,
  FestivalSyncLogEntry,
  FestivalVerificationStatus,
  UserFestivalPreferences,
} from '../../src/lib/festivalTypes.ts';
import { persistentStore, persistStoreSoon } from '../store.ts';

const VALID_CALENDARS = new Set<FestivalCalendarSystem>([
  'gregorian',
  'hindu_lunisolar',
  'hindu_solar',
  'islamic_hijri',
  'chinese_lunisolar',
  'hebrew',
  'buddhist',
  'regional_tribal',
]);

const VALID_CATEGORIES = new Set<FestivalCategory>([
  'international',
  'national',
  'religious',
  'cultural',
  'traditional',
  'state',
  'regional',
  'tribal',
  'indigenous',
  'harvest',
  'seasonal',
  'observance',
]);

const VALID_STATUSES = new Set<FestivalVerificationStatus>([
  'verified',
  'estimated_lunar',
  'needs_review',
  'rejected',
]);

export function getMergedFestivalCatalog(): FestivalRecord[] {
  const custom = (persistentStore.customFestivals || []) as unknown as FestivalRecord[];
  const overrides = (persistentStore.festivalOverrides || {}) as Record<
    string,
    Partial<FestivalRecord> & { _deleted?: boolean }
  >;

  const merged: FestivalRecord[] = [];
  for (const base of [...INITIAL_FESTIVAL_CATALOG, ...custom]) {
    const ov = overrides[base.id];
    if (ov?._deleted) continue;
    merged.push(ov ? { ...base, ...ov, id: base.id } : base);
  }
  return merged;
}

export function getFestivalCatalogStats(): {
  countriesCount: number;
  indianSubdivisionsCount: number;
  totalFestivals: number;
  enabledFestivals: number;
  verifiedCount: number;
  estimatedLunarCount: number;
  needsReviewCount: number;
  rejectedCount: number;
  themesCount: number;
} {
  const catalog = getMergedFestivalCatalog();
  const countryCodes = new Set(ALL_FESTIVAL_REGIONS.map((r) => r.countryCode));
  const indianSubdivisionsCount = ALL_FESTIVAL_REGIONS.filter(
    (r) =>
      r.countryCode === 'IN' &&
      (r.subdivisionType === 'state' || r.subdivisionType === 'union_territory')
  ).length;

  return {
    countriesCount: countryCodes.size,
    indianSubdivisionsCount,
    totalFestivals: catalog.length,
    enabledFestivals: catalog.filter((f) => f.enabled).length,
    verifiedCount: catalog.filter((f) => f.verificationStatus === 'verified').length,
    estimatedLunarCount: catalog.filter((f) => f.verificationStatus === 'estimated_lunar').length,
    needsReviewCount: catalog.filter((f) => f.verificationStatus === 'needs_review').length,
    rejectedCount: catalog.filter((f) => f.verificationStatus === 'rejected').length,
    themesCount: Object.keys(FESTIVAL_THEMES).length,
  };
}

export function resolveFestivalForRequest(params: {
  countryCode?: string;
  regionCode?: string;
  timezone?: string;
  date?: string;
  scope?: string;
  preview?: string;
  enabled?: boolean;
  ipCountryHeader?: string;
  userPreferences?: UserFestivalPreferences | null;
}): ActiveFestivalResolution {
  const catalog = getMergedFestivalCatalog();
  const mergedPrefs: UserFestivalPreferences | null =
    params.userPreferences ||
    (params.scope === 'global' || params.enabled === false
      ? {
          enabled: params.enabled !== false,
          countryCode: params.countryCode || null,
          stateRegionCode: params.regionCode || null,
          preferredCalendars: [],
          preferredCategories: [],
          scopeMode: params.scope === 'global' ? 'global' : 'local',
          disabledFestivalIds: [],
          updatedAtIso: new Date().toISOString(),
        }
      : null);

  return resolveActiveFestival({
    catalog,
    themes: FESTIVAL_THEMES,
    userPreferences:
      params.enabled === false && mergedPrefs ? { ...mergedPrefs, enabled: false } : mergedPrefs,
    explicitCountryCode: params.countryCode,
    explicitRegionCode: params.regionCode,
    timezone: params.timezone,
    ipCountryHint: params.ipCountryHeader,
    explicitDateIso: params.date,
    previewFestivalId: params.preview,
  });
}

export function filterFestivalCatalog(filters: {
  country?: string;
  region?: string;
  category?: string;
  calendar?: string;
  verificationStatus?: string;
  q?: string;
}): FestivalRecord[] {
  const catalog = getMergedFestivalCatalog();
  const q = (filters.q || '').trim().toLowerCase();
  const country = (filters.country || '').trim().toUpperCase();
  const region = (filters.region || '').trim().toUpperCase();
  const category = (filters.category || '').trim().toLowerCase();
  const calendar = (filters.calendar || '').trim().toLowerCase();
  const status = (filters.verificationStatus || '').trim().toLowerCase();

  return catalog.filter((f) => {
    if (country && !f.isGlobal && !f.countryCodes.includes(country)) return false;
    if (region) {
      const normalized = region.includes('-') ? region : `IN-${region}`;
      const matchRegion =
        f.regionCodes.includes(region) ||
        f.regionCodes.includes(normalized) ||
        (f.regionCodes.length === 0 && (f.isGlobal || (country && f.countryCodes.includes(country))));
      if (!matchRegion) return false;
    }
    if (category && f.category !== category) return false;
    if (calendar && f.calendarSystem !== calendar) return false;
    if (status && f.verificationStatus !== status) return false;
    if (q) {
      const haystack = `${f.name} ${f.id} ${f.shortGreeting} ${f.description} ${f.countryCodes.join(' ')} ${f.regionCodes.join(' ')}`.toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });
}

export function getUserFestivalPreferences(ownerId: string): UserFestivalPreferences {
  const existing = persistentStore.userFestivalPreferences?.[ownerId] as
    | Partial<UserFestivalPreferences>
    | undefined;
  return {
    ownerId,
    enabled: existing?.enabled !== false,
    countryCode: typeof existing?.countryCode === 'string' ? existing.countryCode : null,
    stateRegionCode: typeof existing?.stateRegionCode === 'string' ? existing.stateRegionCode : null,
    preferredCalendars: Array.isArray(existing?.preferredCalendars)
      ? (existing.preferredCalendars.filter((c) =>
          VALID_CALENDARS.has(c as FestivalCalendarSystem)
        ) as FestivalCalendarSystem[])
      : [],
    preferredCategories: Array.isArray(existing?.preferredCategories)
      ? (existing.preferredCategories.filter((c) =>
          VALID_CATEGORIES.has(c as FestivalCategory)
        ) as FestivalCategory[])
      : [],
    scopeMode: existing?.scopeMode === 'global' ? 'global' : 'local',
    disabledFestivalIds: Array.isArray(existing?.disabledFestivalIds)
      ? existing.disabledFestivalIds.filter((id): id is string => typeof id === 'string').slice(0, 100)
      : [],
    updatedAtIso:
      typeof existing?.updatedAtIso === 'string' ? existing.updatedAtIso : new Date().toISOString(),
  };
}

export function saveUserFestivalPreferences(
  ownerId: string,
  input: Record<string, unknown>
): UserFestivalPreferences {
  const current = getUserFestivalPreferences(ownerId);
  const countryRaw =
    typeof input.countryCode === 'string' ? input.countryCode.trim().toUpperCase() : undefined;
  const regionRaw =
    typeof input.stateRegionCode === 'string'
      ? input.stateRegionCode.trim().toUpperCase()
      : undefined;

  const updated: UserFestivalPreferences = {
    ownerId,
    enabled: typeof input.enabled === 'boolean' ? input.enabled : current.enabled,
    countryCode:
      input.countryCode === null
        ? null
        : countryRaw && /^[A-Z]{2}$/.test(countryRaw)
          ? countryRaw
          : current.countryCode,
    stateRegionCode:
      input.stateRegionCode === null
        ? null
        : regionRaw && /^[A-Z]{2}-[A-Z0-9]{2,4}$/.test(regionRaw)
          ? regionRaw
          : current.stateRegionCode,
    preferredCalendars: Array.isArray(input.preferredCalendars)
      ? input.preferredCalendars.filter((c): c is FestivalCalendarSystem =>
          VALID_CALENDARS.has(c as FestivalCalendarSystem)
        )
      : current.preferredCalendars,
    preferredCategories: Array.isArray(input.preferredCategories)
      ? input.preferredCategories.filter((c): c is FestivalCategory =>
          VALID_CATEGORIES.has(c as FestivalCategory)
        )
      : current.preferredCategories,
    scopeMode:
      input.scopeMode === 'global'
        ? 'global'
        : input.scopeMode === 'local'
          ? 'local'
          : current.scopeMode,
    disabledFestivalIds: Array.isArray(input.disabledFestivalIds)
      ? input.disabledFestivalIds
          .filter((id): id is string => typeof id === 'string' && /^[a-z0-9-]+$/.test(id))
          .slice(0, 100)
      : current.disabledFestivalIds,
    updatedAtIso: new Date().toISOString(),
  };

  if (!persistentStore.userFestivalPreferences) {
    persistentStore.userFestivalPreferences = {};
  }
  persistentStore.userFestivalPreferences[ownerId] = updated as unknown as Record<string, unknown>;
  persistStoreSoon();
  return updated;
}

function recordFestivalAudit(
  actorEmail: string,
  action: string,
  targetType: string,
  targetId: string,
  detail: string
): FestivalAdminAuditEntry {
  const entry: FestivalAdminAuditEntry = {
    id: `faud_${crypto.randomBytes(6).toString('hex')}`,
    actorEmail,
    action,
    targetType,
    targetId,
    detail: detail.slice(0, 300),
    createdAtIso: new Date().toISOString(),
  };
  if (!Array.isArray(persistentStore.festivalAdminAuditLogs)) {
    persistentStore.festivalAdminAuditLogs = [];
  }
  persistentStore.festivalAdminAuditLogs.unshift(entry as unknown as Record<string, unknown>);
  if (persistentStore.festivalAdminAuditLogs.length > 250) {
    persistentStore.festivalAdminAuditLogs.length = 250;
  }
  persistStoreSoon();
  return entry;
}

function sanitizeSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

function validateRecurrenceRule(rule: unknown): FestivalRecurrenceRule | null {
  if (!rule || typeof rule !== 'object') return null;
  const r = rule as Record<string, unknown>;
  if (r.type === 'fixed_mmdd') {
    const month = Number(r.month);
    const day = Number(r.day);
    if (!Number.isInteger(month) || month < 1 || month > 12) return null;
    if (!Number.isInteger(day) || day < 1 || day > 31) return null;
    return {
      type: 'fixed_mmdd',
      month,
      day,
      durationDays: Number.isInteger(Number(r.durationDays)) ? Math.max(1, Math.min(30, Number(r.durationDays))) : 1,
      leadDays: Number.isInteger(Number(r.leadDays)) ? Math.max(0, Math.min(14, Number(r.leadDays))) : 0,
      trailDays: Number.isInteger(Number(r.trailDays)) ? Math.max(0, Math.min(14, Number(r.trailDays))) : 0,
    };
  }
  if (r.type === 'known_dates' && r.datesByYear && typeof r.datesByYear === 'object') {
    const clean: Record<string, { start: string; end: string }> = {};
    for (const [yr, val] of Object.entries(r.datesByYear as Record<string, unknown>)) {
      if (!/^\d{4}$/.test(yr) || !val || typeof val !== 'object') continue;
      const v = val as Record<string, unknown>;
      if (
        typeof v.start === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(v.start) &&
        typeof v.end === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(v.end)
      ) {
        clean[yr] = { start: v.start, end: v.end };
      }
    }
    if (Object.keys(clean).length === 0) return null;
    return {
      type: 'known_dates',
      datesByYear: clean,
      leadDays: Number.isInteger(Number(r.leadDays)) ? Math.max(0, Math.min(14, Number(r.leadDays))) : 0,
      trailDays: Number.isInteger(Number(r.trailDays)) ? Math.max(0, Math.min(14, Number(r.trailDays))) : 0,
    };
  }
  return null;
}

export function createAdminFestival(
  actorEmail: string,
  payload: Record<string, unknown>
): { festival?: FestivalRecord; error?: string } {
  const name = typeof payload.name === 'string' ? payload.name.trim() : '';
  if (!name || name.length > 100) {
    return { error: 'Festival name is required (max 100 characters).' };
  }
  const slug = sanitizeSlug(typeof payload.slug === 'string' && payload.slug ? payload.slug : name);
  if (!slug) {
    return { error: 'Valid festival slug is required.' };
  }

  const existing = getMergedFestivalCatalog().find((f) => f.id === slug || f.slug === slug);
  if (existing) {
    return { error: `Festival with id "${slug}" already exists.` };
  }

  const category = VALID_CATEGORIES.has(payload.category as FestivalCategory)
    ? (payload.category as FestivalCategory)
    : 'cultural';
  const calendarSystem = VALID_CALENDARS.has(payload.calendarSystem as FestivalCalendarSystem)
    ? (payload.calendarSystem as FestivalCalendarSystem)
    : 'gregorian';
  const verificationStatus = VALID_STATUSES.has(
    payload.verificationStatus as FestivalVerificationStatus
  )
    ? (payload.verificationStatus as FestivalVerificationStatus)
    : 'needs_review';
  const themeId =
    typeof payload.themeId === 'string' && FESTIVAL_THEMES[payload.themeId]
      ? payload.themeId
      : 'default_festive';

  const recurrenceRule = validateRecurrenceRule(payload.recurrenceRule);
  if (!recurrenceRule) {
    return { error: 'Valid recurrenceRule (fixed_mmdd or known_dates) is required.' };
  }

  const countryCodes = Array.isArray(payload.countryCodes)
    ? payload.countryCodes
        .filter((c): c is string => typeof c === 'string' && /^[A-Z]{2}$/.test(c.trim().toUpperCase()))
        .map((c) => c.trim().toUpperCase())
    : [];
  const regionCodes = Array.isArray(payload.regionCodes)
    ? payload.regionCodes
        .filter(
          (r): r is string =>
            typeof r === 'string' && /^[A-Z]{2}-[A-Z0-9]{2,4}$/.test(r.trim().toUpperCase())
        )
        .map((r) => r.trim().toUpperCase())
    : [];

  const priority = Number.isFinite(Number(payload.priority))
    ? Math.max(1, Math.min(100, Math.round(Number(payload.priority))))
    : 50;

  const festival: FestivalRecord = {
    id: slug,
    slug,
    name,
    shortGreeting:
      typeof payload.shortGreeting === 'string' && payload.shortGreeting.trim()
        ? payload.shortGreeting.trim().slice(0, 120)
        : `Happy ${name}`,
    description:
      typeof payload.description === 'string' ? payload.description.trim().slice(0, 400) : '',
    category,
    calendarSystem,
    countryCodes,
    regionCodes,
    isGlobal: Boolean(payload.isGlobal),
    priority,
    themeId,
    recurrenceRule,
    sourceName:
      typeof payload.sourceName === 'string' && payload.sourceName.trim()
        ? payload.sourceName.trim().slice(0, 120)
        : 'Admin entry',
    verificationStatus,
    enabled: payload.enabled !== false,
    updatedAtIso: new Date().toISOString(),
  };

  if (!Array.isArray(persistentStore.customFestivals)) {
    persistentStore.customFestivals = [];
  }
  persistentStore.customFestivals.push(festival as unknown as Record<string, unknown>);
  persistStoreSoon();
  recordFestivalAudit(
    actorEmail,
    'festival.create',
    'festival',
    festival.id,
    `Created festival "${festival.name}" (${festival.verificationStatus})`
  );
  return { festival };
}

export function updateAdminFestival(
  actorEmail: string,
  festivalId: string,
  patch: Record<string, unknown>
): { festival?: FestivalRecord; error?: string } {
  const safeId = sanitizeSlug(festivalId);
  const existing = getMergedFestivalCatalog().find((f) => f.id === safeId);
  if (!existing) {
    return { error: `Festival "${safeId}" not found.` };
  }

  const update: Partial<FestivalRecord> = {
    updatedAtIso: new Date().toISOString(),
  };
  if (typeof patch.name === 'string' && patch.name.trim()) {
    update.name = patch.name.trim().slice(0, 100);
  }
  if (typeof patch.shortGreeting === 'string' && patch.shortGreeting.trim()) {
    update.shortGreeting = patch.shortGreeting.trim().slice(0, 120);
  }
  if (typeof patch.enabled === 'boolean') {
    update.enabled = patch.enabled;
  }
  if (VALID_STATUSES.has(patch.verificationStatus as FestivalVerificationStatus)) {
    update.verificationStatus = patch.verificationStatus as FestivalVerificationStatus;
  }
  if (Number.isFinite(Number(patch.priority))) {
    update.priority = Math.max(1, Math.min(100, Math.round(Number(patch.priority))));
  }
  if (typeof patch.themeId === 'string' && FESTIVAL_THEMES[patch.themeId]) {
    update.themeId = patch.themeId;
  }
  if (patch.recurrenceRule !== undefined) {
    const validatedRule = validateRecurrenceRule(patch.recurrenceRule);
    if (!validatedRule) {
      return { error: 'Invalid recurrenceRule format.' };
    }
    update.recurrenceRule = validatedRule;
  }

  if (!persistentStore.festivalOverrides) {
    persistentStore.festivalOverrides = {};
  }
  const prevOv = persistentStore.festivalOverrides[safeId] || {};
  persistentStore.festivalOverrides[safeId] = {
    ...prevOv,
    ...(update as Record<string, unknown>),
  };
  persistStoreSoon();

  const merged = getMergedFestivalCatalog().find((f) => f.id === safeId)!;
  recordFestivalAudit(
    actorEmail,
    'festival.update',
    'festival',
    safeId,
    `Updated fields: ${Object.keys(update).join(', ')}`
  );
  return { festival: merged };
}

export function deleteAdminFestival(
  actorEmail: string,
  festivalId: string
): { deleted: boolean; error?: string } {
  const safeId = sanitizeSlug(festivalId);
  const existing = getMergedFestivalCatalog().find((f) => f.id === safeId);
  if (!existing) {
    return { deleted: false, error: `Festival "${safeId}" not found.` };
  }

  if (!persistentStore.festivalOverrides) {
    persistentStore.festivalOverrides = {};
  }
  persistentStore.festivalOverrides[safeId] = { _deleted: true, updatedAtIso: new Date().toISOString() };
  persistStoreSoon();
  recordFestivalAudit(
    actorEmail,
    'festival.delete',
    'festival',
    safeId,
    `Disabled/removed festival "${existing.name}"`
  );
  return { deleted: true };
}

export function runFestivalCalendarSync(
  actorEmail: string,
  targetYearInput?: number
): FestivalSyncLogEntry {
  const targetYear =
    Number.isInteger(targetYearInput) && targetYearInput! >= 2024 && targetYearInput! <= 2035
      ? targetYearInput!
      : new Date().getUTCFullYear();

  const catalog = getMergedFestivalCatalog();
  let occurrencesUpdated = 0;
  let conflictsFlagged = 0;

  for (const festival of catalog) {
    const occ = computeFestivalOccurrence(festival, targetYear);
    if (occ) {
      occurrencesUpdated += 1;
      if (festival.verificationStatus === 'needs_review') {
        conflictsFlagged += 1;
      }
    } else {
      conflictsFlagged += 1;
    }
  }

  const log: FestivalSyncLogEntry = {
    id: `fsync_${crypto.randomBytes(6).toString('hex')}`,
    targetYear,
    festivalsProcessed: catalog.length,
    occurrencesUpdated,
    conflictsFlagged,
    status: conflictsFlagged > 0 ? 'partial' : 'completed',
    summary: `Computed ${occurrencesUpdated}/${catalog.length} festival windows for ${targetYear}; ${conflictsFlagged} flagged for review or missing date tables.`,
    triggeredBy: actorEmail,
    createdAtIso: new Date().toISOString(),
  };

  if (!Array.isArray(persistentStore.festivalSyncLogs)) {
    persistentStore.festivalSyncLogs = [];
  }
  persistentStore.festivalSyncLogs.unshift(log as unknown as Record<string, unknown>);
  if (persistentStore.festivalSyncLogs.length > 50) {
    persistentStore.festivalSyncLogs.length = 50;
  }
  persistStoreSoon();
  recordFestivalAudit(actorEmail, 'festival.sync', 'calendar_sync', String(targetYear), log.summary);
  return log;
}

export function getFestivalAuditAndSyncLogs(): {
  syncLogs: FestivalSyncLogEntry[];
  auditLogs: FestivalAdminAuditEntry[];
} {
  return {
    syncLogs: (persistentStore.festivalSyncLogs || []) as unknown as FestivalSyncLogEntry[],
    auditLogs: (persistentStore.festivalAdminAuditLogs || []) as unknown as FestivalAdminAuditEntry[],
  };
}
