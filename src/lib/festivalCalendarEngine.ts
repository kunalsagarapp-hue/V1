import type {
  ActiveFestivalResolution,
  FestivalOccurrenceWindow,
  FestivalRecord,
  FestivalThemeDefinition,
  UserFestivalPreferences,
} from './festivalTypes.ts';
import { FESTIVAL_THEMES, INITIAL_FESTIVAL_CATALOG } from './festivalCatalogData.ts';

const TIMEZONE_TO_COUNTRY: Record<string, string> = {
  'Asia/Kolkata': 'IN',
  'Asia/Calcutta': 'IN',
  'America/New_York': 'US',
  'America/Chicago': 'US',
  'America/Denver': 'US',
  'America/Los_Angeles': 'US',
  'America/Phoenix': 'US',
  'America/Toronto': 'CA',
  'America/Vancouver': 'CA',
  'America/Mexico_City': 'MX',
  'Europe/London': 'GB',
  'Europe/Dublin': 'IE',
  'Europe/Paris': 'FR',
  'Europe/Berlin': 'DE',
  'Europe/Amsterdam': 'NL',
  'Europe/Madrid': 'ES',
  'Europe/Rome': 'IT',
  'Europe/Stockholm': 'SE',
  'Europe/Oslo': 'NO',
  'Europe/Warsaw': 'PL',
  'Asia/Shanghai': 'CN',
  'Asia/Tokyo': 'JP',
  'Asia/Seoul': 'KR',
  'Asia/Taipei': 'TW',
  'Asia/Hong_Kong': 'HK',
  'Asia/Singapore': 'SG',
  'Asia/Kuala_Lumpur': 'MY',
  'Asia/Jakarta': 'ID',
  'Asia/Bangkok': 'TH',
  'Asia/Manila': 'PH',
  'Asia/Ho_Chi_Minh': 'VN',
  'Asia/Kathmandu': 'NP',
  'Asia/Dhaka': 'BD',
  'Asia/Colombo': 'LK',
  'Asia/Dubai': 'AE',
  'Asia/Riyadh': 'SA',
  'Asia/Tehran': 'IR',
  'Europe/Istanbul': 'TR',
  'Asia/Jerusalem': 'IL',
  'Africa/Addis_Ababa': 'ET',
  'Africa/Lagos': 'NG',
  'Africa/Accra': 'GH',
  'Africa/Johannesburg': 'ZA',
  'Africa/Cairo': 'EG',
  'America/Sao_Paulo': 'BR',
  'America/Lima': 'PE',
  'America/Argentina/Buenos_Aires': 'AR',
  'Australia/Sydney': 'AU',
  'Australia/Melbourne': 'AU',
  'Pacific/Auckland': 'NZ',
};

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatIsoDate(date: Date): string {
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

export function addDaysUtc(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return formatIsoDate(dt);
}

/**
 * Resolve YYYY-MM-DD in the user's applicable IANA timezone.
 */
export function getLocalDateInTimezone(date: Date, timeZone: string): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // Fallback to UTC if timezone is invalid
  }
  return formatIsoDate(date);
}

/**
 * Anonymous Gregorian Computus (Meeus/Jones/Butcher) for Easter Sunday.
 */
export function computeEasterSunday(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

const HEBREW_MONTH_NUMBERS: Record<string, number> = {
  nisan: 1,
  iyar: 2,
  sivan: 3,
  tamuz: 4,
  tammuz: 4,
  av: 5,
  elul: 6,
  tishri: 7,
  tishrei: 7,
  heshvan: 8,
  cheshvan: 8,
  kislev: 9,
  tevet: 10,
  shevat: 11,
  adar: 12,
  'adar i': 12,
  'adar ii': 13,
};

function findDateByIntlCalendar(
  year: number,
  calendarLocale: string,
  targetMonth: number,
  targetDay: number
): string | null {
  try {
    const formatter = new Intl.DateTimeFormat(calendarLocale, {
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      timeZone: 'UTC',
    });
    const start = Date.UTC(year, 0, 1);
    for (let offset = 0; offset < 366; offset++) {
      const dt = new Date(start + offset * 86_400_000);
      const parts = formatter.formatToParts(dt);
      const monthRaw = (parts.find((p) => p.type === 'month')?.value || '').trim();
      const dayRaw = (parts.find((p) => p.type === 'day')?.value || '').trim();
      let mNum = parseInt(monthRaw, 10);
      if (Number.isNaN(mNum) && calendarLocale.includes('hebrew')) {
        mNum = HEBREW_MONTH_NUMBERS[monthRaw.toLowerCase()] ?? NaN;
      }
      const dNum = parseInt(dayRaw, 10);
      if (mNum === targetMonth && dNum === targetDay) {
        return formatIsoDate(dt);
      }
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Compute concrete Gregorian start/end/active window for any festival rule & year.
 */
export function computeFestivalOccurrence(
  festival: FestivalRecord,
  year: number
): FestivalOccurrenceWindow | null {
  const rule = festival.recurrenceRule;
  const leadDays = Math.max(0, (rule.leadDays ?? festival.leadDays ?? 0));
  const trailDays = Math.max(0, (('trailDays' in rule ? rule.trailDays : undefined) ?? festival.trailDays ?? 0));

  let startDate: string | null = null;
  let endDate: string | null = null;
  let computationNote = 'Gregorian rule';

  if (rule.type === 'fixed_mmdd') {
    const duration = Math.max(1, rule.durationDays ?? 1);
    startDate = `${year}-${pad2(rule.month)}-${pad2(rule.day)}`;
    endDate = addDaysUtc(startDate, duration - 1);
    computationNote = 'Fixed Gregorian date';
  } else if (rule.type === 'nth_weekday') {
    const first = new Date(Date.UTC(year, rule.month - 1, 1));
    const diff = (rule.weekday - first.getUTCDay() + 7) % 7;
    const targetDay = 1 + diff + (rule.nth - 1) * 7;
    startDate = `${year}-${pad2(rule.month)}-${pad2(targetDay)}`;
    endDate = addDaysUtc(startDate, Math.max(1, rule.durationDays ?? 1) - 1);
    computationNote = `Computed ${rule.nth}th weekday of month`;
  } else if (rule.type === 'easter_offset') {
    const easter = computeEasterSunday(year);
    startDate = addDaysUtc(easter, rule.offsetDays);
    endDate = addDaysUtc(startDate, Math.max(1, rule.durationDays ?? 1) - 1);
    computationNote = 'Gregorian Computus Easter offset';
  } else if (rule.type === 'islamic_hijri') {
    const found = findDateByIntlCalendar(year, 'en-u-ca-islamic-umalqura', rule.hijriMonth, rule.hijriDay);
    if (found) {
      startDate = found;
      endDate = addDaysUtc(found, Math.max(1, rule.durationDays ?? 1) - 1);
      computationNote = 'Umm al-Qura Hijri conversion (moon sighting may vary ±1d)';
    }
  } else if (rule.type === 'hebrew') {
    const found = findDateByIntlCalendar(year, 'en-u-ca-hebrew', rule.hebrewMonth, rule.hebrewDay);
    if (found) {
      startDate = found;
      endDate = addDaysUtc(found, Math.max(1, rule.durationDays ?? 1) - 1);
      computationNote = 'Hebrew calendar conversion';
    }
  } else if (rule.type === 'chinese_lunar') {
    const found = findDateByIntlCalendar(year, 'en-u-ca-chinese', rule.lunarMonth, rule.lunarDay);
    if (found) {
      startDate = found;
      endDate = addDaysUtc(found, Math.max(1, rule.durationDays ?? 1) - 1);
      computationNote = 'Chinese lunisolar calendar conversion';
    }
  } else if (rule.type === 'known_dates') {
    const entry = rule.datesByYear[String(year)];
    if (entry) {
      startDate = entry.start;
      endDate = entry.end || entry.start;
      computationNote = 'Verified multi-year lunisolar schedule';
    }
  }

  if (!startDate || !endDate) return null;

  return {
    festivalId: festival.id,
    year,
    startDate,
    endDate,
    activeStartDate: addDaysUtc(startDate, -leadDays),
    activeEndDate: addDaysUtc(endDate, trailDays),
    computationNote,
  };
}

export function inferCountryFromTimezone(timeZone: string | null | undefined): string {
  if (!timeZone) return 'IN';
  if (TIMEZONE_TO_COUNTRY[timeZone]) return TIMEZONE_TO_COUNTRY[timeZone];
  if (timeZone.startsWith('America/')) return 'US';
  if (timeZone.startsWith('Europe/')) return 'GB';
  if (timeZone.startsWith('Australia/')) return 'AU';
  if (timeZone.startsWith('Pacific/')) return 'NZ';
  if (timeZone.startsWith('Asia/')) return 'IN';
  return 'IN';
}

export interface ResolveFestivalOptions {
  catalog?: FestivalRecord[];
  themes?: Record<string, FestivalThemeDefinition>;
  nowDate?: Date;
  explicitDateIso?: string | null;
  explicitCountryCode?: string | null;
  explicitRegionCode?: string | null;
  userPreferences?: Partial<UserFestivalPreferences> | null;
  timezone?: string | null;
  ipCountryHint?: string | null;
  previewFestivalId?: string | null;
}

export function resolveActiveFestival(options: ResolveFestivalOptions = {}): ActiveFestivalResolution {
  const catalog = options.catalog ?? INITIAL_FESTIVAL_CATALOG;
  const themes = options.themes ?? FESTIVAL_THEMES;
  const nowDate = options.nowDate ?? new Date();
  const tz = options.timezone?.trim() || 'Asia/Kolkata';
  const localDate =
    options.explicitDateIso && /^\d{4}-\d{2}-\d{2}$/.test(options.explicitDateIso)
      ? options.explicitDateIso
      : getLocalDateInTimezone(nowDate, tz);
  const year = Number(localDate.slice(0, 4)) || nowDate.getUTCFullYear();

  // Priority-ordered location inference
  let resolvedCountryCode = 'IN';
  let resolvedRegionCode: string | null = null;
  let matchedBy: ActiveFestivalResolution['matchedBy'] = 'global';

  if (options.explicitCountryCode) {
    resolvedCountryCode = options.explicitCountryCode.toUpperCase().slice(0, 2);
    resolvedRegionCode = options.explicitRegionCode ? options.explicitRegionCode.toUpperCase() : null;
    matchedBy = 'explicit_region';
  } else if (options.userPreferences?.countryCode) {
    resolvedCountryCode = options.userPreferences.countryCode.toUpperCase().slice(0, 2);
    resolvedRegionCode = options.userPreferences.stateRegionCode
      ? options.userPreferences.stateRegionCode.toUpperCase()
      : null;
    matchedBy = 'user_preference';
  } else if (options.timezone) {
    resolvedCountryCode = inferCountryFromTimezone(options.timezone);
    matchedBy = 'timezone';
  } else if (options.ipCountryHint) {
    resolvedCountryCode = options.ipCountryHint.toUpperCase().slice(0, 2);
    matchedBy = 'ip_header';
  }

  // Instant admin/developer preview override
  if (options.previewFestivalId) {
    const previewFest = catalog.find(
      (item) => item.id === options.previewFestivalId || item.slug === options.previewFestivalId
    );
    if (previewFest) {
      const theme = themes[previewFest.themeId] ?? themes.default_festive;
      const occurrence = computeFestivalOccurrence(previewFest, year);
      return {
        active: true,
        isPreview: true,
        festival: previewFest,
        theme,
        occurrence,
        overlappingFestivals: [],
        matchedBy: 'preview',
        resolvedCountryCode,
        resolvedRegionCode,
        resolvedTimezone: tz,
        localDate,
      };
    }
  }

  // Respect user opt-out
  if (options.userPreferences?.enabled === false) {
    return {
      active: false,
      isPreview: false,
      festival: null,
      theme: null,
      occurrence: null,
      overlappingFestivals: [],
      matchedBy: 'none',
      resolvedCountryCode,
      resolvedRegionCode,
      resolvedTimezone: tz,
      localDate,
    };
  }

  const disabledSet = new Set(options.userPreferences?.disabledFestivalIds ?? []);
  const prefCalendars = options.userPreferences?.preferredCalendars ?? [];
  const prefCategories = options.userPreferences?.preferredCategories ?? [];
  const scopeGlobal = options.userPreferences?.scopeMode === 'global';

  const matches: Array<{ festival: FestivalRecord; occurrence: FestivalOccurrenceWindow; score: number }> = [];

  for (const fest of catalog) {
    if (!fest.enabled) continue;
    if (disabledSet.has(fest.id)) continue;
    if (fest.verificationStatus === 'rejected') continue;
    if (prefCalendars.length > 0 && !prefCalendars.includes(fest.calendarSystem)) continue;
    if (prefCategories.length > 0 && !prefCategories.includes(fest.category)) continue;

    // Regional eligibility check
    const regionMatch =
      resolvedRegionCode !== null && fest.regionCodes.includes(resolvedRegionCode);
    const countryMatch =
      fest.countryCodes.includes(resolvedCountryCode) &&
      (fest.regionCodes.length === 0 || regionMatch || resolvedRegionCode === null);
    const eligible = scopeGlobal ? fest.isGlobal : fest.isGlobal || regionMatch || countryMatch;
    if (!eligible) continue;

    // Check current year + adjacent years for Dec/Jan cross-year windows
    for (const candidateYear of [year - 1, year, year + 1]) {
      const occ = computeFestivalOccurrence(fest, candidateYear);
      if (!occ) continue;
      if (localDate >= occ.activeStartDate && localDate <= occ.activeEndDate) {
        const specificityBonus = regionMatch
          ? 25
          : countryMatch
            ? fest.regionCodes.length === 0
              ? 15
              : 6
            : fest.isGlobal
              ? 5
              : 0;
        const verifiedBonus = fest.verificationStatus === 'verified' ? 4 : 0;
        matches.push({
          festival: fest,
          occurrence: occ,
          score: fest.priority + specificityBonus + verifiedBonus,
        });
        break;
      }
    }
  }

  if (matches.length === 0) {
    return {
      active: false,
      isPreview: false,
      festival: null,
      theme: null,
      occurrence: null,
      overlappingFestivals: [],
      matchedBy: 'none',
      resolvedCountryCode,
      resolvedRegionCode,
      resolvedTimezone: tz,
      localDate,
    };
  }

  matches.sort((a, b) => b.score - a.score || b.festival.priority - a.festival.priority);
  const winner = matches[0];
  const theme = themes[winner.festival.themeId] ?? themes.default_festive;

  return {
    active: true,
    isPreview: false,
    festival: winner.festival,
    theme,
    occurrence: winner.occurrence,
    overlappingFestivals: matches.slice(1).map((m) => ({
      id: m.festival.id,
      name: m.festival.name,
      priority: m.festival.priority,
      category: m.festival.category,
    })),
    matchedBy,
    resolvedCountryCode,
    resolvedRegionCode,
    resolvedTimezone: tz,
    localDate,
  };
}
