import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

function read(rel: string): string {
  return fs.readFileSync(path.resolve(rel), 'utf8');
}

describe('Final Release — Public Pages, Routing, Three-Dot Menu & Trust Center Integrity', () => {
  it('routes every mandatory public page, legal page, help page, and unknown 404 in App.tsx', () => {
    const app = read('src/App.tsx');
    const requiredRoutes = [
      '/features',
      '/integrations',
      '/trust-scale',
      '/pricing',
      '/services',
      '/about',
      '/founder',
      '/security',
      '/trust',
      '/privacy',
      '/terms',
      '/cookies',
      '/acceptable-use',
      '/contact',
      '/help',
      '/unsubscribe',
    ];
    for (const r of requiredRoutes) {
      assert.ok(app.includes(`'${r}'`), `Missing route ${r} in src/App.tsx`);
    }
    assert.ok(app.includes("return { view: 'not-found' };"), 'Unknown routes must render 404 view');
    assert.ok(app.includes('<PublicInfoPages'), 'PublicInfoPages must be rendered in App.tsx');
  });

  it('implements complete Navbar with accessible Three-Dot / More overflow menu and all required links', () => {
    const nav = read('src/Components/Navbar.tsx');
    assert.ok(nav.includes('MoreVertical'), 'Navbar must include Three-Dot / More icon');
    assert.ok(nav.includes('aria-haspopup="menu"'));
    assert.ok(nav.includes('aria-expanded={moreOpen}'));
    assert.ok(nav.includes('role="menu"'));
    assert.ok(nav.includes('role="menuitem"'));
    assert.ok(nav.includes("event.key === 'Escape'"), 'Overflow menu must close on Escape');
    assert.ok(nav.includes("event.key === 'ArrowDown'"), 'Overflow menu must support keyboard arrows');
    assert.ok(nav.includes("document.addEventListener('mousedown'"), 'Overflow menu must close on click outside');

    const menuItems = [
      'Features',
      'Integrations',
      'Trust & Scale',
      'Security',
      'Trust Center',
      'Pricing',
      'Services',
      'About',
      'Founder',
      'Privacy Policy',
      'Terms of Service',
      'Acceptable Use Policy',
      'Contact',
      'Help / Documentation',
    ];
    for (const label of menuItems) {
      assert.ok(nav.includes(`label: '${label}'`), `Missing overflow menu item: ${label}`);
    }
  });

  it('removes all public localStorage editors from TrustCenterPage and keeps exact official social links', () => {
    const trust = read('src/Pages/TrustCenterPage.tsx');
    assert.equal(trust.includes('localStorage'), false, 'TrustCenterPage must not allow localStorage edits');
    assert.equal(trust.includes('founder-bio-editor'), false);
    assert.equal(trust.includes('partner-desc-editor'), false);
    assert.ok(
      trust.includes('https://www.instagram.com/varkyro.c?utm_source=qr&hvrq=Nnpza2l5bnNrdHdp')
    );
    assert.ok(trust.includes('https://x.com/varkyroT'));
    assert.ok(
      trust.includes(
        'https://www.linkedin.com/in/kunal-sagar-428358457?utm_source=share_via&utm_content=profile&utm_medium=member_android'
      )
    );
  });

  it('removes unverified Post-Quantum Ready marketing claim and includes dedicated PublicInfoPages content', () => {
    const landing = read('src/Pages/LandingPage.tsx');
    assert.equal(landing.includes('Post-Quantum Ready'), false);
    assert.ok(landing.includes('Argon2id Auth'));

    const info = read('src/Pages/PublicInfoPages.tsx');
    for (const section of [
      "view === 'features'",
      "view === 'integrations'",
      "view === 'trust-scale'",
      "view === 'pricing'",
      "view === 'services'",
      "view === 'about'",
      "view === 'founder'",
      "view === 'privacy'",
      "view === 'terms'",
      "view === 'cookies'",
      "view === 'acceptable-use'",
      "view === 'security'",
      "view === 'contact'",
      "view === 'help'",
      "view === 'unsubscribe'",
      "view === 'not-found'",
    ]) {
      assert.ok(info.includes(section), `Missing PublicInfoPages view: ${section}`);
    }
    assert.ok(info.includes('varkyro_csrf'));
    assert.ok(info.includes('varkyro_refresh'));
  });

  it('keeps production Railway deployment, CI/CD workflow, and verify.sh strictly configured', () => {
    const railwayToml = read('railway.toml');
    assert.ok(railwayToml.includes('builder = "DOCKERFILE"'));
    assert.ok(railwayToml.includes('healthcheckPath = "/api/health"'));
    assert.ok(railwayToml.includes('API_ONLY = "false"'));
    assert.ok(railwayToml.includes('REQUIRE_SUPABASE = "true"'));
    assert.ok(fs.existsSync(path.resolve('Dockerfile')));
    assert.ok(fs.existsSync(path.resolve('.dockerignore')));
    assert.ok(fs.existsSync(path.resolve('scripts/verify.sh')));
    const ci = read('.github/workflows/ci.yml');
    assert.equal(ci.includes('continue-on-error: true'), false, 'CI must not hide failures');
    assert.ok(ci.includes('test -f Dockerfile'));
    assert.ok(ci.includes('test -f railway.toml'));
    assert.ok(ci.includes('bun audit'));
    assert.ok(ci.includes('npm run typecheck'));
    assert.ok(ci.includes('npm run lint'));
    assert.ok(ci.includes('sdks/python/tests'));
  });
});
