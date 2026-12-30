import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import {
  createBackupSnapshot,
  restoreBackupSafely,
  verifyBackupSnapshot,
} from '../server/services/backupService.ts';
import {
  dispatchEmailThroughAdapter,
  resolveConfiguredEmailProvider,
} from '../server/providers/emailAdapter.ts';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'varkyro-backup-test-'));

after(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe('Non-destructive Backup & Restore Service', () => {
  it('creates a SHA-256 checksummed snapshot and verifies integrity', () => {
    const storePath = path.join(tempDir, 'store-a.json');
    const backupDir = path.join(tempDir, 'backups-a');
    fs.writeFileSync(
      storePath,
      JSON.stringify({
        version: 3,
        domains: [{ id: 'dom_1', ownerId: 'u1', domainName: 'a.example' }],
        webhooks: [{ id: 'wh_1', ownerId: 'u1', signingSecret: 'secret_abc' }],
        otpChallenges: [{ id: 'otp_1', codeHash: 'hash1', salt: 'salt1' }],
        processedRazorpayWebhooks: ['evt_1'],
        workspaceSettings: { u1: { workspaceName: 'Alpha' } },
      }),
      'utf8'
    );

    const created = createBackupSnapshot({ storePath, backupDir });
    assert.ok(fs.existsSync(created.backupPath));
    assert.equal(created.redacted, false);
    assert.equal(created.recordCounts.domains, 1);

    const verified = verifyBackupSnapshot(created.backupPath);
    assert.equal(verified.ok, true);
    assert.equal(verified.sha256, created.sha256);
    assert.equal(verified.recordCounts?.domains, 1);
  });

  it('rejects a tampered backup file whose SHA-256 checksum no longer matches', () => {
    const storePath = path.join(tempDir, 'store-tamper.json');
    const backupDir = path.join(tempDir, 'backups-tamper');
    fs.writeFileSync(
      storePath,
      JSON.stringify({ version: 3, domains: [{ id: 'dom_ok', domainName: 'ok.example' }] }),
      'utf8'
    );

    const created = createBackupSnapshot({ storePath, backupDir });
    const parsed = JSON.parse(fs.readFileSync(created.backupPath, 'utf8'));
    parsed.data.domains.push({ id: 'dom_evil', domainName: 'evil.example' });
    fs.writeFileSync(created.backupPath, JSON.stringify(parsed, null, 2), 'utf8');

    const verified = verifyBackupSnapshot(created.backupPath);
    assert.equal(verified.ok, false);
    assert.match(verified.error || '', /checksum mismatch/i);

    const restore = restoreBackupSafely(created.backupPath, {
      targetStorePath: storePath,
      backupDir,
    });
    assert.equal(restore.ok, false);
  });

  it('performs non-destructive merge restore preserving existing records and creating safety backup', () => {
    const oldStore = path.join(tempDir, 'store-old.json');
    const liveStore = path.join(tempDir, 'store-live.json');
    const backupDir = path.join(tempDir, 'backups-merge');

    fs.writeFileSync(
      oldStore,
      JSON.stringify({
        version: 3,
        domains: [
          { id: 'dom_1', domainName: 'old-kept.example' },
          { id: 'dom_2', domainName: 'missing-from-live.example' },
        ],
        processedRazorpayWebhooks: ['evt_1', 'evt_2'],
        workspaceSettings: {
          u1: { workspaceName: 'Old Name' },
          u2: { workspaceName: 'Restored Workspace' },
        },
      }),
      'utf8'
    );

    fs.writeFileSync(
      liveStore,
      JSON.stringify({
        version: 3,
        domains: [
          { id: 'dom_1', domainName: 'live-updated.example' },
          { id: 'dom_3', domainName: 'new-live.example' },
        ],
        processedRazorpayWebhooks: ['evt_1', 'evt_3'],
        workspaceSettings: { u1: { workspaceName: 'Live Name' } },
      }),
      'utf8'
    );

    const backup = createBackupSnapshot({ storePath: oldStore, backupDir });
    const restored = restoreBackupSafely(backup.backupPath, {
      targetStorePath: liveStore,
      backupDir,
      mode: 'merge',
    });

    assert.equal(restored.ok, true);
    assert.ok(restored.safetyBackupPath && fs.existsSync(restored.safetyBackupPath));
    assert.equal(restored.addedCounts.domains, 1);
    assert.equal(restored.preservedExistingCounts.domains, 2);

    const merged = JSON.parse(fs.readFileSync(liveStore, 'utf8'));
    assert.equal(merged.domains.length, 3);
    assert.equal(
      merged.domains.find((d: { id: string }) => d.id === 'dom_1').domainName,
      'live-updated.example'
    );
    assert.equal(merged.processedRazorpayWebhooks.length, 3);
    assert.equal(merged.workspaceSettings.u1.workspaceName, 'Live Name');
    assert.equal(merged.workspaceSettings.u2.workspaceName, 'Restored Workspace');
  });

  it('redacts secrets when requested and blocks accidental restore of redacted backups', () => {
    const storePath = path.join(tempDir, 'store-redact.json');
    const backupDir = path.join(tempDir, 'backups-redact');
    fs.writeFileSync(
      storePath,
      JSON.stringify({
        version: 3,
        webhooks: [{ id: 'wh_9', signingSecret: 'whsec_top_secret' }],
        otpChallenges: [{ id: 'otp_9', codeHash: 'abc', salt: 'xyz' }],
      }),
      'utf8'
    );

    const created = createBackupSnapshot({ storePath, backupDir, redactSecrets: true });
    const raw = fs.readFileSync(created.backupPath, 'utf8');
    assert.ok(!raw.includes('whsec_top_secret'));
    assert.ok(raw.includes('[REDACTED]'));

    const refused = restoreBackupSafely(created.backupPath, {
      targetStorePath: storePath,
      backupDir,
    });
    assert.equal(refused.ok, false);
    assert.match(refused.error || '', /redacted/i);
  });
});

describe('Email Adapter Provider Precedence & Honest Production Status', () => {
  const savedEnv = { ...process.env };

  after(() => {
    process.env = savedEnv;
  });

  it('honors EMAIL_PROVIDER=smtp even when third-party API keys are present', () => {
    process.env.EMAIL_PROVIDER = 'smtp';
    process.env.RESEND_API_KEY = 're_test_key';
    process.env.BREVO_API_KEY = 'xkeysib_test';
    process.env.SMTP_HOST = 'mail.varkyro.com';
    process.env.SMTP_USER = 'sender@varkyro.com';
    process.env.SMTP_PASS = 'pass_test';

    assert.equal(resolveConfiguredEmailProvider(), 'SMTP');

    process.env.EMAIL_PROVIDER = 'resend';
    assert.equal(resolveConfiguredEmailProvider(), 'Resend');
  });

  it('returns dispatched=false in production when no email transport is configured and forceSandbox=false', async () => {
    process.env.NODE_ENV = 'production';
    process.env.EMAIL_PROVIDER = 'auto';
    delete process.env.RESEND_API_KEY;
    delete process.env.BREVO_API_KEY;
    delete process.env.SMTP_HOST;
    delete process.env.SMTP_USER;
    delete process.env.SMTP_PASS;

    const prodRes = await dispatchEmailThroughAdapter(
      {
        from: 'auth@varkyro.com',
        to: 'user@example.com',
        subject: 'Prod check',
        text: 'Hello',
      },
      false
    );
    assert.equal(prodRes.dispatched, false);
    assert.equal(prodRes.configured, false);
    assert.equal(prodRes.status, 'Failed');

    const sandboxRes = await dispatchEmailThroughAdapter(
      {
        from: 'sandbox@varkyro.app',
        to: 'user@example.com',
        subject: 'Sandbox check',
        text: 'Hello',
      },
      true
    );
    assert.equal(sandboxRes.dispatched, true);
    assert.equal(sandboxRes.status, 'Queued (Sandbox)');
  });
});

describe('First Page Route & Reference Image Integrity', () => {
  it('keeps FirstPage free of login forms, removes unused AI Studio screenshot, and preserves FirstPage reference image', () => {
    const firstPagePath = path.resolve(process.cwd(), 'src', 'Pages', 'FirstPage.tsx');
    const source = fs.readFileSync(firstPagePath, 'utf8');
    assert.ok(!/<form\b/i.test(source), 'FirstPage should not render a login form');
    assert.ok(!/type=["']password["']/i.test(source), 'FirstPage should not have password inputs');
    assert.ok(source.includes('Sample preview metrics'), 'FirstPage should clearly label sample data');

    const img1 = path.resolve(
      process.cwd(),
      'public',
      'assets',
      'aistudio',
      'Screenshot_20261219-185329_2_654b6cf2.jpg'
    );
    const unusedImg = path.resolve(
      process.cwd(),
      'public',
      'assets',
      'aistudio',
      'Screenshot_20261219-190425_847e7a3f.png'
    );
    assert.ok(fs.existsSync(img1), 'Reference wireframe image must remain intact');
    assert.equal(fs.existsSync(unusedImg), false, 'Unused AI Studio screenshot must be deleted');
  });
});
