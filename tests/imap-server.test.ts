import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'varkyro-imap-test-'));
process.env.VARKYRO_SKIP_AUTOSTART = 'true';
process.env.VARKYRO_STORE_FILE = path.join(tempDir, 'store.json');
process.env.VARKYRO_ATTACHMENTS_DIR = path.join(tempDir, 'attachments');

const { persistentStore, resetStoreForTest } = await import('../server/store.ts');
const { hashPasswordScrypt } = await import('../server/services/authService.ts');
const { startImapServer, stopImapServer, getImapServerStatus } = await import(
  '../server/inbound/imapServer.ts'
);

class SimpleImapClient {
  private socket: net.Socket;
  private buffer = '';
  private waiters: Array<{
    tag: string;
    lines: string[];
    resolve: (res: { lines: string[]; statusLine: string }) => void;
    reject: (err: Error) => void;
  }> = [];
  private greetingResolve: ((line: string) => void) | null = null;

  constructor(port: number) {
    this.socket = net.createConnection({ host: '127.0.0.1', port });
    this.socket.on('data', (chunk) => {
      this.buffer += chunk.toString('utf8');
      this.flush();
    });
    this.socket.on('error', (err) => {
      for (const w of this.waiters) w.reject(err);
      this.waiters = [];
    });
  }

  private flush() {
    while (true) {
      const idx = this.buffer.indexOf('\r\n');
      if (idx < 0) break;
      const line = this.buffer.slice(0, idx);
      this.buffer = this.buffer.slice(idx + 2);

      if (this.greetingResolve) {
        const res = this.greetingResolve;
        this.greetingResolve = null;
        res(line);
        continue;
      }

      const waiter = this.waiters[0];
      if (!waiter) continue;
      if (line.startsWith(`${waiter.tag} `)) {
        this.waiters.shift();
        waiter.resolve({ lines: waiter.lines, statusLine: line });
      } else {
        waiter.lines.push(line);
      }
    }
  }

  waitForGreeting(): Promise<string> {
    return new Promise((resolve) => {
      this.greetingResolve = resolve;
    });
  }

  command(tag: string, cmd: string): Promise<{ lines: string[]; statusLine: string }> {
    return new Promise((resolve, reject) => {
      this.waiters.push({ tag, lines: [], resolve, reject });
      this.socket.write(`${tag} ${cmd}\r\n`);
    });
  }

  close() {
    this.socket.end();
    this.socket.destroy();
  }
}

let imapPort = 0;

before(async () => {
  resetStoreForTest();
  const now = new Date().toISOString();

  persistentStore.authUsers['uid_alice'] = {
    uid: 'uid_alice',
    email: 'alice@imap-test.example',
    displayName: 'Alice',
    workspaceName: 'alice.app',
    authProvider: 'email',
    passwordHash: hashPasswordScrypt('AliceSecretPass1!'),
    emailVerified: true,
    totpEnabled: false,
    backupCodeHashes: [],
    failedLoginAttempts: 0,
    identities: [],
    createdAtIso: now,
    updatedAtIso: now,
  };

  persistentStore.authUsers['uid_bob'] = {
    uid: 'uid_bob',
    email: 'bob@imap-test.example',
    displayName: 'Bob',
    workspaceName: 'bob.app',
    authProvider: 'email',
    passwordHash: hashPasswordScrypt('BobSecretPass1!'),
    emailVerified: true,
    totpEnabled: false,
    backupCodeHashes: [],
    failedLoginAttempts: 0,
    identities: [],
    createdAtIso: now,
    updatedAtIso: now,
  };

  persistentStore.mailboxMessages.push(
    {
      id: 'msg_alice_1',
      ownerId: 'uid_alice',
      threadId: 'thr_1',
      mailboxAddress: 'alice@imap-test.example',
      folder: 'inbox',
      direction: 'inbound',
      fromAddress: 'sender@partner.example',
      toAddresses: ['alice@imap-test.example'],
      ccAddresses: [],
      bccAddresses: [],
      subject: 'Quarterly Invoice Ready',
      textBody: 'Hello Alice, your invoice INV-2026-01 is attached.',
      htmlBodySanitized: '<p>Hello Alice</p>',
      snippet: 'Hello Alice, your invoice INV-2026-01 is attached.',
      messageIdHeader: '<msg_alice_1@partner.example>',
      references: [],
      read: false,
      starred: false,
      attachments: [],
      spamScore: 0,
      spamReasons: [],
      isBounce: false,
      authResults: { spf: 'pass', dkim: 'pass', dmarc: 'pass' },
      source: 'inbound_smtp',
      rawSizeBytes: 120,
      createdAtIso: now,
      updatedAtIso: now,
    },
    {
      id: 'msg_bob_1',
      ownerId: 'uid_bob',
      threadId: 'thr_bob_1',
      mailboxAddress: 'bob@imap-test.example',
      folder: 'inbox',
      direction: 'inbound',
      fromAddress: 'ops@vendor.example',
      toAddresses: ['bob@imap-test.example'],
      ccAddresses: [],
      bccAddresses: [],
      subject: 'Bob Private Secret',
      textBody: 'Only Bob should ever read this message.',
      htmlBodySanitized: '<p>Only Bob</p>',
      snippet: 'Only Bob should ever read this message.',
      messageIdHeader: '<msg_bob_1@vendor.example>',
      references: [],
      read: false,
      starred: false,
      attachments: [],
      spamScore: 0,
      spamReasons: [],
      isBounce: false,
      authResults: { spf: 'pass', dkim: 'pass', dmarc: 'pass' },
      source: 'inbound_smtp',
      rawSizeBytes: 98,
      createdAtIso: now,
      updatedAtIso: now,
    }
  );

  const status = await startImapServer({ host: '127.0.0.1', port: 0, allowInsecureLocal: true });
  imapPort = status.port;
  assert.equal(status.running, true);
  assert.ok(imapPort > 0);
});

after(async () => {
  await stopImapServer();
  assert.equal(getImapServerStatus().running, false);
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe('Native IMAP4rev1 Server (RFC 3501 + RFC 6851 MOVE)', () => {
  it('enforces authentication, supports full mailbox operations, custom folders, flags, search, copy/move, expunge, and strict cross-user isolation', async () => {
    const alice = new SimpleImapClient(imapPort);
    const bob = new SimpleImapClient(imapPort);

    try {
      const greeting = await alice.waitForGreeting();
      assert.ok(greeting.includes('IMAP4rev1'));
      await bob.waitForGreeting();

      // Unauthenticated LIST must be denied
      const unauth = await alice.command('A1', 'LIST "" "*"');
      assert.ok(unauth.statusLine.startsWith('A1 NO'));

      // Wrong password must fail
      const badLogin = await alice.command('A2', 'LOGIN "alice@imap-test.example" "WrongPass!"');
      assert.ok(badLogin.statusLine.startsWith('A2 NO'));

      // Valid login for Alice & Bob
      const okAlice = await alice.command('A3', 'LOGIN "alice@imap-test.example" "AliceSecretPass1!"');
      assert.ok(okAlice.statusLine.startsWith('A3 OK'));
      const okBob = await bob.command('B1', 'LOGIN "bob@imap-test.example" "BobSecretPass1!"');
      assert.ok(okBob.statusLine.startsWith('B1 OK'));

      // LIST standard folders
      const listRes = await alice.command('A4', 'LIST "" "*"');
      assert.ok(listRes.statusLine.startsWith('A4 OK'));
      assert.ok(listRes.lines.some((l) => l.includes('"INBOX"')));
      assert.ok(listRes.lines.some((l) => l.includes('"Sent"')));
      assert.ok(listRes.lines.some((l) => l.includes('"Trash"')));

      // Strict cross-user isolation: Alice sees ONLY her 1 message, never Bob's
      const selAlice = await alice.command('A5', 'SELECT INBOX');
      assert.ok(selAlice.statusLine.startsWith('A5 OK [READ-WRITE]'));
      assert.ok(selAlice.lines.some((l) => l === '* 1 EXISTS'));

      const searchAllAlice = await alice.command('A6', 'UID SEARCH ALL');
      assert.ok(searchAllAlice.statusLine.startsWith('A6 OK'));
      const uidLine = searchAllAlice.lines.find((l) => l.startsWith('* SEARCH '));
      assert.ok(uidLine);
      const aliceUid = uidLine!.replace('* SEARCH ', '').trim();
      assert.match(aliceUid, /^\d+$/);

      const fetchAlice = await alice.command('A7', `UID FETCH ${aliceUid} (FLAGS ENVELOPE BODY.PEEK[])`);
      assert.ok(fetchAlice.statusLine.startsWith('A7 OK'));
      const fetchJoined = fetchAlice.lines.join('\n');
      assert.ok(fetchJoined.includes('Quarterly Invoice Ready'));
      assert.ok(!fetchJoined.includes('Bob Private Secret'));
      // BODY.PEEK[] must NOT mark message as \Seen
      assert.ok(!fetchJoined.includes('\\Seen'));

      // Bob sees ONLY Bob's message
      const selBob = await bob.command('B2', 'SELECT INBOX');
      assert.ok(selBob.lines.some((l) => l === '* 1 EXISTS'));
      const bobFetch = await bob.command('B3', 'FETCH 1 (ENVELOPE BODY.PEEK[])');
      assert.ok(bobFetch.lines.join('\n').includes('Bob Private Secret'));
      assert.ok(!bobFetch.lines.join('\n').includes('Quarterly Invoice Ready'));

      // STORE flags (+FLAGS \Seen \Flagged) & verify SEARCH
      const storeRes = await alice.command('A8', `UID STORE ${aliceUid} +FLAGS (\\Seen \\Flagged)`);
      assert.ok(storeRes.statusLine.startsWith('A8 OK'));
      assert.ok(storeRes.lines.join('\n').includes('\\Seen'));
      assert.ok(storeRes.lines.join('\n').includes('\\Flagged'));

      const searchFlagged = await alice.command('A9', 'SEARCH FLAGGED SUBJECT "Invoice"');
      assert.ok(searchFlagged.lines.includes('* SEARCH 1'));

      // CREATE / RENAME custom folder
      const createRes = await alice.command('A10', 'CREATE "Invoices"');
      assert.ok(createRes.statusLine.startsWith('A10 OK'));
      const renameRes = await alice.command('A11', 'RENAME "Invoices" "Billing"');
      assert.ok(renameRes.statusLine.startsWith('A11 OK'));

      // COPY into Billing, then select Billing and verify message exists
      const copyRes = await alice.command('A12', `UID COPY ${aliceUid} "Billing"`);
      assert.ok(copyRes.statusLine.startsWith('A12 OK'));
      const selBilling = await alice.command('A13', 'SELECT "Billing"');
      assert.ok(selBilling.lines.some((l) => l === '* 1 EXISTS'));

      // MOVE from Billing to Archive
      const moveRes = await alice.command('A14', 'MOVE 1 "Archive"');
      assert.ok(moveRes.statusLine.startsWith('A14 OK'));
      assert.ok(moveRes.lines.includes('* 1 EXPUNGE'));

      // Mark Archive message \Deleted & EXPUNGE
      await alice.command('A15', 'SELECT "Archive"');
      await alice.command('A16', 'STORE 1 +FLAGS (\\Deleted)');
      const expRes = await alice.command('A17', 'EXPUNGE');
      assert.ok(expRes.statusLine.startsWith('A17 OK'));
      assert.ok(expRes.lines.includes('* 1 EXPUNGE'));
      const selArchiveAfter = await alice.command('A18', 'SELECT "Archive"');
      assert.ok(selArchiveAfter.lines.some((l) => l === '* 0 EXISTS'));

      // DELETE custom folder
      const delRes = await alice.command('A19', 'DELETE "Billing"');
      assert.ok(delRes.statusLine.startsWith('A19 OK'));

      // Cannot DELETE standard folder
      const delStd = await alice.command('A20', 'DELETE "INBOX"');
      assert.ok(delStd.statusLine.startsWith('A20 NO'));

      // Clean LOGOUT
      const logoutRes = await alice.command('A21', 'LOGOUT');
      assert.ok(logoutRes.statusLine.startsWith('A21 OK'));
      await bob.command('B4', 'LOGOUT');
    } finally {
      alice.close();
      bob.close();
    }
  });
});
