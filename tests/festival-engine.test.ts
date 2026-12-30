import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, it } from 'node:test';
import {
  ALL_FESTIVAL_REGIONS,
  FESTIVAL_THEMES,
  GLOBAL_COUNTRIES,
  INDIA_SUBDIVISIONS,
  INITIAL_FESTIVAL_CATALOG,
} from '../src/lib/festivalCatalogData.ts';
import {
  computeEasterSunday,
  computeFestivalOccurrence,
  resolveActiveFestival,
} from '../src/lib/festivalCalendarEngine.ts';
import {
  createAdminFestival,
  deleteAdminFestival,
  filterFestivalCatalog,
  getFestivalAuditAndSyncLogs,
  getFestivalCatalogStats,
  getUserFestivalPreferences,
  resolveFestivalForRequest,
  runFestivalCalendarSync,
  saveUserFestivalPreferences,
  updateAdminFestival,
} from '../server/services/festivalService.ts';
import { persistentStore, resetStoreForTest } from '../server/store.ts';

describe('Varkyro Universal Global Festival Intelligence & Brand Transformation Engine', () => {
  beforeEach(() => {
    resetStoreForTest();
  });

  it('contains all 36 Indian states & UTs, 43 countries, and 110 curated festivals across 19 themes', () => {
    assert.equal(INDIA_SUBDIVISIONS.length, 36);
    assert.equal(GLOBAL_COUNTRIES.length, 43);
    assert.equal(ALL_FESTIVAL_REGIONS.length, 79);
    assert.equal(INITIAL_FESTIVAL_CATALOG.length, 110);
    assert.equal(Object.keys(FESTIVAL_THEMES).length, 19);

    const stats = getFestivalCatalogStats();
    assert.equal(stats.indianSubdivisionsCount, 36);
    assert.equal(stats.countriesCount, 43);
    assert.equal(stats.totalFestivals, 110);
    assert.equal(stats.verifiedCount + stats.estimatedLunarCount + stats.needsReviewCount + stats.rejectedCount, 110);
  });

  it('activates Christmas LIVE automatically on 2026-12-22 in both India and US timezones', () => {
    const inRes = resolveActiveFestival({
      catalog: INITIAL_FESTIVAL_CATALOG,
      themes: FESTIVAL_THEMES,
      timezone: 'Asia/Kolkata',
      explicitCountryCode: 'IN',
      explicitDateIso: '2026-12-22',
    });
    assert.equal(inRes.active, true);
    assert.equal(inRes.festival?.id, 'christmas');
    assert.equal(inRes.theme?.artworkKey, 'christmas');
    assert.equal(inRes.theme?.varkyroBrand.showSnowfall, true);
    assert.ok(inRes.theme?.varkyroEmailBrand.heroKickerText.length);

    const usRes = resolveActiveFestival({
      catalog: INITIAL_FESTIVAL_CATALOG,
      themes: FESTIVAL_THEMES,
      timezone: 'America/New_York',
      explicitCountryCode: 'US',
      explicitDateIso: '2026-12-22',
    });
    assert.equal(usRes.active, true);
    assert.equal(usRes.festival?.id, 'christmas');
    assert.equal(usRes.theme?.id, 'christmas');
  });

  it('restores exact untouched default branding on non-festival dates or when user disables festival branding', () => {
    const quietDate = resolveActiveFestival({
      catalog: INITIAL_FESTIVAL_CATALOG,
      themes: FESTIVAL_THEMES,
      explicitCountryCode: 'IN',
      timezone: 'Asia/Kolkata',
      explicitDateIso: '2026-07-08',
    });
    assert.equal(quietDate.active, false);
    assert.equal(quietDate.festival, null);
    assert.equal(quietDate.theme, null);

    const optedOut = resolveActiveFestival({
      catalog: INITIAL_FESTIVAL_CATALOG,
      themes: FESTIVAL_THEMES,
      explicitCountryCode: 'US',
      explicitDateIso: '2026-12-22',
      userPreferences: {
        enabled: false,
        countryCode: 'US',
        stateRegionCode: null,
        preferredCalendars: [],
        preferredCategories: [],
        scopeMode: 'local',
        disabledFestivalIds: [],
        updatedAtIso: new Date().toISOString(),
      },
    });
    assert.equal(optedOut.active, false);
    assert.equal(optedOut.festival, null);
  });

  it('supports Indian state-specific personalization (Bihar, Kerala, West Bengal, Nagaland)', () => {
    const chhath = INITIAL_FESTIVAL_CATALOG.find((f) => f.id === 'chhath-puja')!;
    const chhathOcc = computeFestivalOccurrence(chhath, 2026)!;
    assert.ok(chhathOcc);
    const brRes = resolveActiveFestival({
      catalog: INITIAL_FESTIVAL_CATALOG,
      themes: FESTIVAL_THEMES,
      explicitCountryCode: 'IN',
      explicitRegionCode: 'IN-BR',
      explicitDateIso: chhathOcc.startDate,
    });
    assert.equal(brRes.active, true);
    assert.equal(brRes.festival?.id, 'chhath-puja');

    const onam = INITIAL_FESTIVAL_CATALOG.find((f) => f.id === 'onam')!;
    const onamOcc = computeFestivalOccurrence(onam, 2026)!;
    const klRes = resolveActiveFestival({
      catalog: INITIAL_FESTIVAL_CATALOG,
      themes: FESTIVAL_THEMES,
      explicitCountryCode: 'IN',
      explicitRegionCode: 'IN-KL',
      explicitDateIso: onamOcc.startDate,
    });
    assert.equal(klRes.active, true);
    assert.equal(klRes.festival?.id, 'onam');

    const durga = INITIAL_FESTIVAL_CATALOG.find((f) => f.id === 'durga-puja')!;
    const durgaOcc = computeFestivalOccurrence(durga, 2026)!;
    const wbRes = resolveActiveFestival({
      catalog: INITIAL_FESTIVAL_CATALOG,
      themes: FESTIVAL_THEMES,
      explicitCountryCode: 'IN',
      explicitRegionCode: 'IN-WB',
      explicitDateIso: durgaOcc.startDate,
    });
    assert.equal(wbRes.active, true);
    assert.equal(wbRes.festival?.id, 'durga-puja');

    const hornbill = INITIAL_FESTIVAL_CATALOG.find((f) => f.id === 'hornbill')!;
    const hornbillOcc = computeFestivalOccurrence(hornbill, 2026)!;
    const nlRes = resolveActiveFestival({
      catalog: INITIAL_FESTIVAL_CATALOG,
      themes: FESTIVAL_THEMES,
      explicitCountryCode: 'IN',
      explicitRegionCode: 'IN-NL',
      explicitDateIso: hornbillOcc.startDate,
    });
    assert.equal(nlRes.active, true);
    assert.equal(nlRes.festival?.id, 'hornbill');
  });

  it('supports international country personalization (US, JP, CN, MX)', () => {
    const usThanksgiving = INITIAL_FESTIVAL_CATALOG.find((f) => f.id === 'us-thanksgiving')!;
    const tOcc = computeFestivalOccurrence(usThanksgiving, 2026)!;
    assert.equal(tOcc.startDate, '2026-11-26');
    const usRes = resolveActiveFestival({
      catalog: INITIAL_FESTIVAL_CATALOG,
      themes: FESTIVAL_THEMES,
      explicitCountryCode: 'US',
      explicitDateIso: tOcc.startDate,
    });
    assert.equal(usRes.festival?.id, 'us-thanksgiving');

    const hanamiRes = resolveActiveFestival({
      catalog: INITIAL_FESTIVAL_CATALOG,
      themes: FESTIVAL_THEMES,
      explicitCountryCode: 'JP',
      explicitDateIso: '2026-04-04',
    });
    assert.equal(hanamiRes.active, true);
    assert.equal(hanamiRes.festival?.id, 'hanami');

    const mxRes = resolveActiveFestival({
      catalog: INITIAL_FESTIVAL_CATALOG,
      themes: FESTIVAL_THEMES,
      explicitCountryCode: 'MX',
      explicitDateIso: '2026-11-02',
    });
    assert.equal(mxRes.active, true);
    assert.equal(mxRes.festival?.id, 'dia-de-los-muertos');

    const cny = INITIAL_FESTIVAL_CATALOG.find((f) => f.id === 'chinese-lny')!;
    const cnyOcc = computeFestivalOccurrence(cny, 2026)!;
    assert.ok(cnyOcc);
    const cnRes = resolveActiveFestival({
      catalog: INITIAL_FESTIVAL_CATALOG,
      themes: FESTIVAL_THEMES,
      explicitCountryCode: 'CN',
      explicitDateIso: cnyOcc.startDate,
    });
    assert.equal(cnRes.active, true);
    assert.equal(cnRes.festival?.id, 'chinese-lny');
  });

  it('computes dynamic calendar dates (Computus Easter, Hijri, Chinese, Hebrew)', () => {
    assert.equal(computeEasterSunday(2026), '2026-04-05');
    assert.equal(computeEasterSunday(2027), '2027-03-28');

    for (const id of ['easter', 'eid-al-fitr', 'chinese-lny', 'rosh-hashanah']) {
      const f = INITIAL_FESTIVAL_CATALOG.find((item) => item.id === id);
      assert.ok(f, `Expected festival ${id}`);
      const occ = computeFestivalOccurrence(f, 2026);
      assert.ok(occ, `Expected 2026 occurrence for ${id}`);
      assert.match(occ.startDate, /^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it('handles preview overrides, user preferences isolation, admin CRUD, sync, and audit logs', () => {
    const preview = resolveFestivalForRequest({ preview: 'diwali', countryCode: 'US', date: '2026-07-08' });
    assert.equal(preview.active, true);
    assert.equal(preview.isPreview, true);
    assert.equal(preview.festival?.id, 'diwali');

    // User preferences isolated per ownerId
    saveUserFestivalPreferences('owner-a', {
      enabled: false,
      countryCode: 'IN',
      stateRegionCode: 'IN-BR',
      scopeMode: 'local',
    });
    const prefsA = getUserFestivalPreferences('owner-a');
    const prefsB = getUserFestivalPreferences('owner-b');
    assert.equal(prefsA.enabled, false);
    assert.equal(prefsA.stateRegionCode, 'IN-BR');
    assert.equal(prefsB.enabled, true);
    assert.equal(prefsB.stateRegionCode, null);

    // Admin create / update / delete + audit logs
    const created = createAdminFestival('admin@varkyro.com', {
      name: 'Varkyro Solstice Test',
      shortGreeting: 'Happy Solstice',
      countryCodes: ['IN'],
      category: 'seasonal',
      calendarSystem: 'gregorian',
      themeId: 'default_festive',
      recurrenceRule: { type: 'fixed_mmdd', month: 6, day: 21, durationDays: 1 },
    });
    assert.ok(created.festival);
    assert.equal(filterFestivalCatalog({ q: 'Solstice Test' }).length, 1);

    const updated = updateAdminFestival('admin@varkyro.com', created.festival.id, {
      verificationStatus: 'verified',
      priority: 95,
    });
    assert.equal(updated.festival?.verificationStatus, 'verified');
    assert.equal(updated.festival?.priority, 95);

    const syncLog = runFestivalCalendarSync('admin@varkyro.com', 2026);
    assert.ok(syncLog.festivalsProcessed >= 111);
    assert.ok(syncLog.occurrencesUpdated > 0);

    const deleted = deleteAdminFestival('admin@varkyro.com', created.festival.id);
    assert.equal(deleted.deleted, true);
    assert.equal(filterFestivalCatalog({ q: 'Solstice Test' }).length, 0);

    const logs = getFestivalAuditAndSyncLogs();
    assert.ok(logs.syncLogs.length >= 1);
    assert.ok(logs.auditLogs.length >= 4);
    assert.ok(Array.isArray(persistentStore.festivalSyncLogs));
  });

  it('keeps Supabase migration 013 strictly additive with RLS and zero destructive SQL', () => {
    const sql = fs.readFileSync(
      path.resolve('supabase/migrations/013_festival_intelligence_engine.sql'),
      'utf8'
    );
    assert.ok(!/\bDROP\s+TABLE\b/i.test(sql));
    assert.ok(!/\bTRUNCATE\s+TABLE\b/i.test(sql));
    assert.ok(sql.includes('ENABLE ROW LEVEL SECURITY'));
    assert.ok(sql.includes('user_festival_preferences'));
    assert.ok(sql.includes('festival_admin_audit_logs'));
  });

  it('uses original Varkyro SVG artwork and wires all three branding locations cleanly', () => {
    const logoSrc = fs.readFileSync(path.resolve('src/Logo/VarkyroLogo.tsx'), 'utf8');
    const heroSrc = fs.readFileSync(path.resolve('src/Components/HeroVarkyroShowcase.tsx'), 'utf8');
    const appSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
    const artSrc = fs.readFileSync(
      path.resolve('src/Components/festival/FestivalLogoArtwork.tsx'),
      'utf8'
    );

    assert.ok(logoSrc.includes('useFestivalBrandSafe'));
    assert.ok(logoSrc.includes('FestivalLogoOverlay'));
    assert.ok(logoSrc.includes('EmailPortalWordmark'));
    assert.ok(heroSrc.includes('FestivalHeroAmbientLayer'));
    assert.ok(heroSrc.includes('heroKickerText'));
    assert.ok(appSrc.includes('<FestivalBrandProvider>'));
    assert.ok(!/google\s*doodle|resend/i.test(artSrc));
  });
});
