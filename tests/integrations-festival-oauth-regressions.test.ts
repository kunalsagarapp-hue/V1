import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

process.env.VARKYRO_SKIP_AUTOSTART = 'true';
process.env.NODE_ENV = 'test';
const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'varkyro-regressions-'));
process.env.VARKYRO_STORE_FILE = path.join(TMP_DIR, 'store.json');

const { getIntegrationAdapterStatuses } = await import('../server/providers/emailAdapter.ts');
const { resetStoreForTest } = await import('../server/store.ts');
const { createVarkyroApp } = await import('../server.ts');
const { INITIAL_FESTIVAL_CATALOG, FESTIVAL_THEMES } = await import('../src/lib/festivalCatalogData.ts');
const { computeFestivalOccurrence, resolveActiveFestival } = await import(
  '../src/lib/festivalCalendarEngine.ts'
);

function normalizeIntegrationRecordFallback(item: Record<string, unknown>) {
  const configured = Boolean(item?.configured);
  const status = (item?.status ?? item?.statusLabel ?? (configured ? 'Configured' : 'Not Connected')) as string;
  const detail = typeof item?.detail === 'string' ? item.detail : '';
  const description =
    typeof item?.description === 'string' && item.description.trim().length > 0
      ? item.description
      : detail;
  const rawEnv = Array.isArray(item?.envRequired)
    ? item.envRequired
    : Array.isArray(item?.envHints)
      ? item.envHints
      : [];
  return {
    key: String(item?.key ?? ''),
    name: String(item?.name ?? 'Integration Adapter'),
    category: typeof item?.category === 'string' && item.category ? item.category : 'developer',
    description,
    status,
    configured,
    detail: detail || description,
    envRequired: rawEnv.filter((v): v is string => typeof v === 'string' && v.trim().length > 0),
  };
}

describe('Integrations Crash Fix, Festival 2028-2030 Upgrades, Rakhi Redesign & OAuth UI Cleanup', () => {
  let httpServer: http.Server;
  let baseUrl: string;

  before(async () => {
    resetStoreForTest();
    const app = createVarkyroApp({
      enableBackgroundWorker: false,
      verifySessionFn: async (token: string) => {
        if (token === 'token-reg-test') {
          return { uid: 'uid_reg_test', email: 'regtest@example.com', emailVerified: true };
        }
        throw new Error('Unauthorized');
      },
    });
    httpServer = http.createServer(app);
    await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
    const addr = httpServer.address();
    baseUrl = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
  });

  after(async () => {
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    fs.rmSync(TMP_DIR, { recursive: true, force: true });
  });

  it('returns unified IntegrationStatusRecord objects from /api/v1/integrations so Settings > Integrations never crashes on envRequired.join', async () => {
    const direct = getIntegrationAdapterStatuses();
    assert.ok(direct.length > 0);
    for (const item of direct) {
      assert.equal(typeof item.key, 'string');
      assert.equal(typeof item.name, 'string');
      assert.equal(typeof item.category, 'string');
      assert.equal(typeof item.description, 'string');
      assert.ok(item.description.length > 0, `Expected description on ${item.key}`);
      assert.equal(typeof item.detail, 'string');
      assert.ok(item.detail.length > 0, `Expected detail on ${item.key}`);
      assert.ok(['Configured', 'Not Connected', 'Setup Required'].includes(item.status));
      assert.ok(Array.isArray(item.envRequired), `Expected envRequired array on ${item.key}`);
      assert.equal(typeof item.envRequired.join(', '), 'string');
      assert.equal((item as unknown as Record<string, unknown>).envHints, undefined);
      assert.equal((item as unknown as Record<string, unknown>).statusLabel, undefined);
    }

    const res = await fetch(`${baseUrl}/api/v1/integrations`, {
      headers: { Authorization: 'Bearer token-reg-test' },
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as { integrations: Array<Record<string, unknown>> };
    assert.ok(Array.isArray(body.integrations));
    assert.equal(body.integrations.length, direct.length);
    for (const entry of body.integrations) {
      assert.ok(Array.isArray(entry.envRequired), `API entry ${entry.key} missing envRequired array`);
      assert.equal(typeof entry.description, 'string');
      assert.equal(typeof entry.detail, 'string');
      assert.equal(typeof entry.status, 'string');
    }

    // Defensive client normalization handles partial legacy payloads without crashing on .join()
    const normalizedPartial = normalizeIntegrationRecordFallback({
      key: 'legacy-adapter',
      name: 'Legacy',
      configured: false,
      detail: 'Legacy payload',
      envHints: ['LEGACY_KEY'],
    });
    assert.deepEqual(normalizedPartial.envRequired, ['LEGACY_KEY']);
    assert.equal(normalizedPartial.envRequired.join(', '), 'LEGACY_KEY');
    assert.equal(normalizedPartial.description, 'Legacy payload');

    const settingsSrc = fs.readFileSync(
      path.resolve('src/Components/dashboard/SettingsSection.tsx'),
      'utf8'
    );
    assert.ok(settingsSrc.includes('Array.isArray(item.envRequired)'));
    assert.ok(settingsSrc.includes('Array.isArray(selectedIntegration.envRequired)'));
    assert.ok(settingsSrc.includes('Inspect Adapter'));
  });

  it('gives Raksha Bandhan 2 lead days and covers 2028-2030 verified dates or marks unverified known_dates cleanly', () => {
    const rakhi = INITIAL_FESTIVAL_CATALOG.find((f) => f.id === 'raksha-bandhan');
    assert.ok(rakhi);
    assert.equal(rakhi.leadDays, 2);
    assert.equal(rakhi.verificationStatus, 'verified');

    for (const [year, expectedStart, leadCheckDate] of [
      [2028, '2028-08-05', '2028-08-03'],
      [2029, '2029-08-23', '2029-08-21'],
      [2030, '2030-08-13', '2030-08-11'],
    ] as const) {
      const occ = computeFestivalOccurrence(rakhi, year);
      assert.ok(occ, `Expected Raksha Bandhan occurrence for ${year}`);
      assert.equal(occ.startDate, expectedStart);
      assert.equal(occ.activeStartDate, leadCheckDate);

      const activeOnLeadDay = resolveActiveFestival({
        catalog: INITIAL_FESTIVAL_CATALOG,
        themes: FESTIVAL_THEMES,
        explicitCountryCode: 'IN',
        timezone: 'Asia/Kolkata',
        explicitDateIso: leadCheckDate,
      });
      assert.equal(activeOnLeadDay.active, true);
      assert.equal(activeOnLeadDay.festival?.id, 'raksha-bandhan');
    }

    // Every known_dates festival must either have verified 2028-2030 coverage or be flagged unverified
    const knownDatesFestivals = INITIAL_FESTIVAL_CATALOG.filter(
      (f) => f.recurrenceRule.type === 'known_dates'
    );
    assert.ok(knownDatesFestivals.length >= 25);
    for (const fest of knownDatesFestivals) {
      if (fest.recurrenceRule.type !== 'known_dates') continue;
      const hasAll2028To2030 = ['2028', '2029', '2030'].every((yr) =>
        Boolean(fest.recurrenceRule.type === 'known_dates' && fest.recurrenceRule.datesByYear[yr])
      );
      if (fest.verificationStatus === 'verified') {
        assert.ok(
          hasAll2028To2030,
          `Verified known_dates festival ${fest.id} must include 2028-2030 dates`
        );
      } else {
        assert.ok(
          fest.verificationStatus === 'needs_review' || fest.verificationStatus === 'estimated_lunar',
          `Unverified festival ${fest.id} should be clearly marked`
        );
      }
    }
  });

  it('re-checks active festival at local midnight and on tab visibilitychange in FestivalBrandContext', () => {
    const contextSrc = fs.readFileSync(
      path.resolve('src/Components/festival/FestivalBrandContext.tsx'),
      'utf8'
    );
    assert.ok(contextSrc.includes('getMillisecondsUntilNextLocalMidnight'));
    assert.ok(contextSrc.includes('window.setTimeout'));
    assert.ok(contextSrc.includes("addEventListener('visibilitychange'"));
    assert.ok(contextSrc.includes("document.visibilityState === 'visible'"));
    assert.ok(contextSrc.includes('bypassCache: true'));
  });

  it('keeps official Varkyro V silhouette untouched and renders detailed Rakhi at both 20px and 84px', () => {
    const logoSrc = fs.readFileSync(path.resolve('src/Logo/VarkyroLogo.tsx'), 'utf8');
    const artworkSrc = fs.readFileSync(
      path.resolve('src/Components/festival/FestivalLogoArtwork.tsx'),
      'utf8'
    );
    const heroSrc = fs.readFileSync(
      path.resolve('src/Components/HeroVarkyroShowcase.tsx'),
      'utf8'
    );

    assert.ok(logoSrc.includes('d="M6.5 6H13.4L20.4 23.4L24.4 13.4H27.4L21 27H15L6.5 6Z"'));
    assert.ok(logoSrc.includes('const compact = size < 36;'));
    assert.ok(heroSrc.includes('size={84}'));

    // Rakhi redesign elements: twisted red-gold thread below V (y>=27.8), petal medallion, and silk tassels
    assert.ok(artworkSrc.includes("case 'raksha_bandhan':"));
    assert.ok(artworkSrc.includes('M1.4 27.8Q10.0 31.8 18.0 30.5Q26.0 29.2 30.6 27.8'));
    assert.ok(artworkSrc.includes('translate(18 30.4)'));
    assert.ok(artworkSrc.includes('outer-${deg}'));
    assert.ok(artworkSrc.includes('inner-${deg}'));
    assert.ok(artworkSrc.includes('M30.6 28.3'));
  });

  it('hides unconfigured OAuth buttons/warnings and keeps repo reports in docs/', () => {
    const authSrc = fs.readFileSync(path.resolve('src/Pages/AuthPage.tsx'), 'utf8');
    assert.ok(authSrc.includes('const googleConfigured = Boolean(oauthStatus?.google?.configured);'));
    assert.ok(authSrc.includes('const githubConfigured = Boolean(oauthStatus?.github?.configured);'));
    assert.ok(authSrc.includes('{googleConfigured && ('));
    assert.ok(authSrc.includes('{githubConfigured && ('));
    assert.ok(authSrc.includes('{(googleConfigured || githubConfigured) && ('));
    assert.equal(authSrc.includes('google-oauth-disabled-notice'), false);
    assert.equal(authSrc.includes('github-oauth-disabled-notice'), false);

    const rootEntries = fs.readdirSync(process.cwd());
    const rootReports = rootEntries.filter((f) => /^VARKYRO-.*\.md$/.test(f));
    assert.deepEqual(rootReports, []);

    const docsEntries = fs.readdirSync(path.resolve(process.cwd(), 'docs'));
    const movedReports = docsEntries.filter((f) => /^VARKYRO-.*\.md$/.test(f));
    assert.equal(movedReports.length, 15);
  });
});
