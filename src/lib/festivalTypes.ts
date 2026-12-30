export type FestivalCalendarSystem =
  | 'gregorian'
  | 'hindu_lunisolar'
  | 'hindu_solar'
  | 'islamic_hijri'
  | 'chinese_lunisolar'
  | 'hebrew'
  | 'buddhist'
  | 'regional_tribal';

export type FestivalCategory =
  | 'international'
  | 'national'
  | 'religious'
  | 'cultural'
  | 'traditional'
  | 'state'
  | 'regional'
  | 'tribal'
  | 'indigenous'
  | 'harvest'
  | 'seasonal'
  | 'observance';

export type FestivalVerificationStatus = 'verified' | 'estimated_lunar' | 'needs_review' | 'rejected';

export type FestivalArtworkKey =
  | 'christmas'
  | 'diwali'
  | 'holi'
  | 'chhath'
  | 'raksha_bandhan'
  | 'eid'
  | 'durga_puja'
  | 'navratri'
  | 'ganesh'
  | 'lunar_new_year'
  | 'halloween'
  | 'easter'
  | 'harvest'
  | 'sikh'
  | 'buddhist_jain'
  | 'national'
  | 'spring'
  | 'new_year'
  | 'default_festive';

export interface FestivalBrandConfig {
  accentHex: string;
  secondaryHex: string;
  glowRgba: string;
  tileBgGradient: string;
  tileBorderColor: string;
  markTintHex?: string;
  wordmarkAccentHex?: string;
  showSnowfall?: boolean;
  showSparkles?: boolean;
  showLights?: boolean;
}

export interface FestivalEmailBrandConfig {
  labelPrefix?: string;
  badgeTextColor: string;
  badgeBorderColor: string;
  badgeBgColor: string;
  heroTitleAccentHex: string;
  heroKickerText: string;
  heroGlowRgba: string;
  heroTileBorderColor: string;
  heroTileGradient: string;
}

export interface FestivalThemeDefinition {
  id: string;
  name: string;
  artworkKey: FestivalArtworkKey;
  varkyroBrand: FestivalBrandConfig;
  varkyroEmailBrand: FestivalEmailBrandConfig;
  motionLevel: 'none' | 'subtle';
  reducedMotionSafe: boolean;
}

export interface FestivalRegionEntry {
  id: string;
  countryCode: string;
  countryName: string;
  subdivisionCode?: string;
  subdivisionName?: string;
  subdivisionType: 'country' | 'state' | 'union_territory' | 'region';
  defaultTimezone: string;
}

export type FestivalRecurrenceRule =
  | { type: 'fixed_mmdd'; month: number; day: number; durationDays?: number; leadDays?: number; trailDays?: number }
  | { type: 'nth_weekday'; month: number; weekday: number; nth: number; durationDays?: number; leadDays?: number }
  | { type: 'easter_offset'; offsetDays: number; durationDays?: number; leadDays?: number }
  | { type: 'islamic_hijri'; hijriMonth: number; hijriDay: number; durationDays?: number; leadDays?: number }
  | { type: 'hebrew'; hebrewMonth: number; hebrewDay: number; durationDays?: number; leadDays?: number }
  | { type: 'chinese_lunar'; lunarMonth: number; lunarDay: number; durationDays?: number; leadDays?: number }
  | { type: 'known_dates'; datesByYear: Record<string, { start: string; end: string }>; leadDays?: number; trailDays?: number };

export interface FestivalRecord {
  id: string;
  slug: string;
  name: string;
  shortGreeting: string;
  description: string;
  category: FestivalCategory;
  calendarSystem: FestivalCalendarSystem;
  countryCodes: string[];
  regionCodes: string[];
  isGlobal: boolean;
  priority: number;
  themeId: string;
  recurrenceRule: FestivalRecurrenceRule;
  sourceName: string;
  sourceUrl?: string;
  verificationStatus: FestivalVerificationStatus;
  moonSightingNote?: string;
  enabled: boolean;
  leadDays?: number;
  trailDays?: number;
  updatedAtIso: string;
}

export interface FestivalOccurrenceWindow {
  festivalId: string;
  year: number;
  startDate: string; // YYYY-MM-DD (actual festival start)
  endDate: string; // YYYY-MM-DD (actual festival end)
  activeStartDate: string; // includes leadDays
  activeEndDate: string; // includes trailDays
  computationNote: string;
}

export interface ActiveFestivalResolution {
  active: boolean;
  isPreview: boolean;
  festival: FestivalRecord | null;
  theme: FestivalThemeDefinition | null;
  occurrence: FestivalOccurrenceWindow | null;
  overlappingFestivals: Array<{ id: string; name: string; priority: number; category: FestivalCategory }>;
  matchedBy: 'preview' | 'explicit_region' | 'user_preference' | 'timezone' | 'ip_header' | 'global' | 'none';
  resolvedCountryCode: string;
  resolvedRegionCode: string | null;
  resolvedTimezone: string;
  localDate: string;
}

export interface UserFestivalPreferences {
  ownerId?: string;
  enabled: boolean;
  countryCode: string | null;
  stateRegionCode: string | null;
  preferredCalendars: FestivalCalendarSystem[];
  preferredCategories: FestivalCategory[];
  scopeMode: 'local' | 'global';
  disabledFestivalIds: string[];
  updatedAtIso: string;
}

export interface FestivalSyncLogEntry {
  id: string;
  targetYear: number;
  festivalsProcessed: number;
  occurrencesUpdated: number;
  conflictsFlagged: number;
  status: 'completed' | 'partial' | 'failed';
  summary: string;
  triggeredBy: string;
  createdAtIso: string;
}

export interface FestivalAdminAuditEntry {
  id: string;
  actorEmail: string;
  action: string;
  targetType: string;
  targetId: string;
  detail: string;
  createdAtIso: string;
}
