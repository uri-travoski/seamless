import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import JSZip from 'jszip';
import { LABEL_COLORS } from '@seamless/shared';
import { Readable } from 'node:stream';
import { blobStore, makeUser, resetDb, TEST_USER } from './helpers.ts';
import { login, makeApp } from './app.ts';
import { one, pool, q, run } from '../src/db.ts';
import { categoryOverview } from '../src/mail/categories.ts';
import { listMailboxes, moveEmail, queryEmails } from '../src/mail/store.ts';
import { readMbox, takeoutMetadata } from '../src/import/gmailTakeout.ts';
import { sweepRetention } from '../src/classify/retention.ts';
import { setUserSetting } from '../src/classify/settings.ts';
import { setStoredMode } from '../src/mode.ts';
import { dumpDatabase, replayDump } from '../src/backup/engine.ts';
import * as s3 from '../src/s3.ts';

const endpoint = '/api/accounts/gmail-takeout';
const name = 'OCRU-Gmail 2026 Backup';
const email = 'workspace@example.test';
const envelope = 'From sender@example.test Wed Jan 1 00:00:00 +0000 2025\r\n';

function message(subject: string, labels: string, extra = '', body = 'A searchable mail body') {
  return [envelope.trimEnd(), 'From: Sender <sender@example.test>', `To: ${email}`,
    `Message-ID: <${subject}@example.test>`, `Subject: ${subject}`,
    `X-Gmail-Labels: ${labels}`, extra, body].filter((v) => v !== '').join('\r\n')
    .replace(`\r\n${body}`, `\r\n\r\n${body}`) + '\r\n\r\n';
}

let app: FastifyInstance;
let cookie: string;

beforeAll(async () => { app = await makeApp(); });
beforeEach(async () => { await resetDb(); cookie = await login(app); });
afterAll(async () => { await app.close(); });

async function upload(filename: string, data: Buffer | string) {
  const boundary = 'seamless-takeout-test';
  const field = (key: string, value: string) =>
    `--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`;
  const header = field('name', name) + field('email', email)
    + `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: application/octet-stream\r\n\r\n`;
  const start = await app.inject({
    method: 'POST', url: endpoint,
    headers: { cookie, 'content-type': `multipart/form-data; boundary=${boundary}` },
    payload: Buffer.concat([Buffer.from(header), Buffer.from(data), Buffer.from(`\r\n--${boundary}--\r\n`)]),
  });
  expect(start.statusCode, start.body).toBe(202);
  return vi.waitFor(async () => {
    const state = (await app.inject({ url: endpoint, headers: { cookie } })).json();
    expect(['done', 'failed']).toContain(state.status);
    return state;
  }, { timeout: 5000 });
}

it('imports the entire ZIP into a local archive, preserves flags, labels, attachments and search, and safely retries', async () => {
  const mime = [
    '--fixture', 'Content-Type: text/plain', '', 'A searchable mail body',
    '--fixture', 'Content-Type: application/octet-stream', 'Content-Disposition: attachment; filename="fixture.bin"',
    'Content-Transfer-Encoding: base64', '', 'AP+A', '--fixture--',
  ].join('\r\n');
  const mbox = message('inbox', 'Inbox,Unread,Opened,Starred,Category Updates,"Work, Finance",\r\n Projects/Café',
    'Content-Type: multipart/mixed; boundary=fixture', mime)
    + message('sent', 'Sent') + message('draft', 'Drafts') + message('spam', 'Spam')
    + message('trash', 'Bin,Starred') + message('archive', 'Archived,Opened,Important,Category Personal,Category promotions,Category purchases')
    + message('scheduled', 'Scheduled') + message('unread archive', 'Archived,Unread,Category bills');
  const zip = new JSZip();
  zip.file('Takeout/Mail/All mail.mbox', mbox);
  zip.file('Takeout/Mail/second.mbox', message('sent', 'Sent,Follow up'));
  zip.file('Takeout/Drive/random.txt', 'ignored');
  const packed = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  const state = await upload('takeout.zip', packed);
  expect(state).toMatchObject({ status: 'done', imported: 8, duplicates: 1 });
  expect((await categoryOverview(TEST_USER)).mailboxes).toContainEqual(expect.objectContaining({ id: state.accountId, name, enabled: false }));
  const records = await q(`
    SELECT m.id, m.subject, mb.role, m.unread, m.flagged, m.draft, m.attachments_json, m.s3_key, m.date
    FROM messages m JOIN mailboxes mb ON m.mailbox_id = mb.id WHERE m.account_id = ? ORDER BY m.id
  `, [state.accountId]);
  expect(records.map((m) => m.role)).toEqual(['inbox', 'sent', 'drafts', 'junk', 'trash', 'archive', 'scheduled', 'archive']);
  expect(records[0]).toMatchObject({ unread: true, flagged: true, date: Date.parse('2025-01-01T00:00:00Z') });
  expect(records[1].unread).toBe(false);
  expect(records[2].draft).toBe(true);
  expect(JSON.parse(records[0].attachments_json)[0]).toMatchObject({ filename: 'fixture.bin', size: 3 });
  expect(blobStore.get(records[0].s3_key)?.toString()).toContain('AP+A');
  const labels = async (id: number) => (await q<{ name: string }>(
    'SELECT name FROM labels JOIN message_labels ON label_id = id WHERE message_id = ?', [id])).map((r) => r.name);
  expect((await labels(records[0].id)).sort()).toEqual(['Projects/Café', 'Work, Finance']);
  expect(await labels(records[1].id)).toEqual(['Follow up']);
  expect(await labels(records[5].id)).toEqual([]);
  expect(records[5].unread).toBe(false);
  expect(await labels(records[7].id)).toEqual(['Category bills']);
  const colors = (await q<{ color: string }>('SELECT color FROM labels WHERE user_id = ?', [TEST_USER])).map((label) => label.color);
  expect(new Set(colors).size).toBe(colors.length);
  expect(colors.every((color) => LABEL_COLORS.includes(color))).toBe(true);
  const scope = `account:${state.accountId}`;
  const unread = await queryEmails(TEST_USER, { filter: { scope, inMailbox: 'u:inbox', notKeyword: '$seen' }, position: 0, limit: 20 });
  expect(unread.ids).toEqual(expect.arrayContaining([`m${records[0].id}`, `m${records[7].id}`]));
  expect(unread.total).toBe(2);
  const starred = await queryEmails(TEST_USER, { filter: { scope, text: 'is:starred' }, position: 0, limit: 20 });
  expect(starred.ids.sort()).toEqual([`m${records[0].id}`, `m${records[4].id}`].sort());
  expect(await one('SELECT COUNT(*) AS n FROM scheduled_sends')).toEqual({ n: 0 });
  expect((await queryEmails(TEST_USER, { filter: { text: 'searchable', scope: `account:${state.accountId}` }, position: 0, limit: 20 })).total).toBeGreaterThan(0);
  expect(await upload('takeout.zip', packed)).toMatchObject({ status: 'done', imported: 0, duplicates: 9, accountId: state.accountId });
  expect(await one('SELECT COUNT(*) AS n FROM messages WHERE account_id = ?', [state.accountId])).toEqual({ n: 8 });

  await setUserSetting(TEST_USER, 'dry_run', 'false');
  await run('UPDATE messages SET trashed_at = 1 WHERE id = ?', [records[4].id]);
  await sweepRetention();
  expect(await one('SELECT id FROM messages WHERE id = ?', [records[4].id])).toBeDefined();
});

it.each(['live', 'viewing'] as const)('uses Gmail system labels as overlapping folder memberships in %s mode', async (mode) => {
  await setStoredMode(mode);
  try {
    const first = await upload('initial.mbox', message('overlap', 'Inbox,Sent,Starred,Unread,Work')
      + message('draft', 'Drafts,Work') + message('bin', 'Bin'));
    expect(first).toMatchObject({ status: 'done', imported: 3 });
    expect(await upload('more-labels.mbox', message('overlap', 'Archived,Follow up'))).toMatchObject({
      status: 'done', imported: 0, duplicates: 1, accountId: first.accountId,
    });
    const scope = `account:${first.accountId}`;
    const mailboxes = await listMailboxes(TEST_USER, scope);
    const overlap = await one<{ id: number }>("SELECT id FROM messages WHERE subject = 'overlap'");
    const id = `m${overlap!.id}`;
    for (const role of ['inbox', 'sent', 'archive', 'drafts', 'trash']) {
      const unified = mailboxes.find((box) => box.id === `u:${role}`)!;
      const account = mailboxes.find((box) => box.accountId === first.accountId && box.role === role)!;
      expect(unified.totalEmails).toBe(1);
      expect(account.totalEmails).toBe(1);
      for (const inMailbox of [unified.id, account.id]) {
        const result = await queryEmails(TEST_USER, { filter: { scope, inMailbox }, position: 0, limit: 20 });
        expect(result.total).toBe(1);
        if (['inbox', 'sent', 'archive'].includes(role)) expect(result.ids).toEqual([id]);
      }
    }
    expect((await queryEmails(TEST_USER, { filter: { scope, text: 'in:sent is:starred' }, position: 0, limit: 20 })).ids).toEqual([id]);
    expect((await queryEmails(TEST_USER, { filter: { scope, text: 'subject:bin' }, position: 0, limit: 20 })).ids).toEqual([]);
    expect(await one('SELECT COUNT(*) AS n FROM messages WHERE account_id = ?', [first.accountId])).toEqual({ n: 3 });
    expect((await categoryOverview(TEST_USER)).unifiedUnread).toBe(1);

    // A deliberate local move replaces the original folder memberships, even when the target is the backing folder.
    await moveEmail(TEST_USER, id, 'u:inbox');
    expect((await queryEmails(TEST_USER, { filter: { scope, inMailbox: 'u:sent' }, position: 0, limit: 20 })).total).toBe(0);
  } finally {
    await setStoredMode('live');
  }
});

it('reconstructs folder membership when restoring a backup made before folder memberships were stored', async () => {
  const state = await upload('before.mbox', message('legacy', 'Inbox,Sent'));
  expect(state.status).toBe('done');
  await run(`INSERT INTO labels(user_id, name)
    SELECT ?, unnest(ARRAY['Inbox', 'Sent', 'Unread', 'Opened', 'Starred', 'Category Updates', 'Work'])`, [TEST_USER]);
  await run(`INSERT INTO message_labels(message_id, label_id)
    SELECT m.id, l.id FROM messages m JOIN labels l ON l.user_id = m.user_id WHERE m.account_id = ?`, [state.accountId]);
  const { text } = await dumpDatabase();
  let removed = -1;
  const legacy = text.trimEnd().split('\n').map((line) => {
    if (line.startsWith('{"__table"')) {
      const header = JSON.parse(line) as { __table: string; cols: string[] };
      removed = header.__table === 'messages' ? header.cols.indexOf('gmail_folder_roles') : -1;
      if (removed < 0) return line;
      header.cols.splice(removed, 1);
      return JSON.stringify(header);
    }
    if (removed < 0) return line;
    const values = JSON.parse(line) as unknown[];
    values.splice(removed, 1);
    return JSON.stringify(values);
  });
  await replayDump(pool, legacy);
  expect(await one("SELECT gmail_folder_roles, unread, flagged FROM messages WHERE subject = 'legacy'"))
    .toEqual({ gmail_folder_roles: ['inbox', 'sent'], unread: true, flagged: true });
  expect(await q('SELECT name FROM labels')).toEqual([{ name: 'Work' }]);
});

it('reports invalid files and keeps jobs private', async () => {
  expect((await app.inject({ url: endpoint })).statusCode).toBe(401);
  const zip = new JSZip();
  zip.file('Drive/example.txt', 'no mail here');
  expect(await upload('takeout.zip', await zip.generateAsync({ type: 'nodebuffer' }))).toMatchObject({
    status: 'failed', imported: 0, error: expect.stringContaining('No .mbox'),
  });
  expect(await upload('invalid.mbox', 'invalid')).toMatchObject({ status: 'failed', imported: 0 });
  expect(await upload('valid.mbox', message('one', 'Inbox'))).toMatchObject({ status: 'done', imported: 1 });
  await makeUser('another@local');
  const otherCookie = await login(app, 'another@local');
  expect((await app.inject({ url: endpoint, headers: { cookie: otherCookie } })).json()).toBeNull();
  expect((await app.inject({ url: '/api/accounts', headers: { cookie: otherCookie } })).json()).toEqual([]);
});

it.each(['live', 'viewing'] as const)('reports rejected B2 mail credentials and safely retries in %s mode', async (mode) => {
  await setStoredMode(mode);
  const write = vi.spyOn(s3, 'putBlob').mockRejectedValueOnce(new Error('Malformed Access Key Id'));
  try {
    const mbox = message('retry', 'Inbox');
    const failed = await upload('retry.mbox', mbox);
    expect(failed).toMatchObject({
      status: 'failed', imported: 0, error: expect.stringContaining('keyID and applicationKey'),
    });
    expect(await upload('retry.mbox', mbox)).toMatchObject({
      status: 'done', imported: 1, duplicates: 0, accountId: failed.accountId,
    });
    expect(await one('SELECT COUNT(*) AS n FROM messages')).toEqual({ n: 1 });
  } finally {
    write.mockRestore();
    await setStoredMode('live');
  }
});

it('rejects a corrupt ZIP entry before importing any messages from it', async () => {
  const zip = new JSZip();
  zip.file('Takeout/Mail/All mail.mbox', message('one', 'Inbox') + message('two', 'Sent'));
  const packed = await zip.generateAsync({ type: 'nodebuffer', compression: 'STORE' });
  const body = packed.indexOf('A searchable mail body');
  expect(body).toBeGreaterThan(0);
  packed[body] ^= 1;
  expect(await upload('corrupt.zip', packed)).toMatchObject({
    status: 'failed', imported: 0, accountId: null, error: expect.stringContaining('checksum'),
  });
});

it('indexes mail with NUL bytes in decoded text and keeps the original message bytes', async () => {
  const mbox = message('with-nuls', 'Inbox', 'Content-Transfer-Encoding: base64',
    Buffer.from('A search\0able body').toString('base64'))
    + message('after-nuls', 'Sent');
  const result = await upload('nul-byte.mbox', mbox);
  expect(result).toMatchObject({ status: 'done', imported: 2 });
  const row = await one<{ body: string; s3_key: string }>(
    "SELECT f.body, m.s3_key FROM messages m JOIN message_fts f ON f.message_id = m.id WHERE m.subject = 'with-nuls'");
  expect(row?.body).toContain('A searchable body');
  expect(blobStore.get(row!.s3_key)).toEqual(Buffer.from(mbox.slice(envelope.length, mbox.indexOf(envelope, envelope.length) - 2)));
});

it('handles split buffer lines, mboxrd quoting, binary body bytes and an empty body', async () => {
  const input = Buffer.concat([
    Buffer.from(envelope + 'Subject: data\r\n\r\n>From escaped\r\n>>From quoted\r\n'),
    Buffer.from([0xff, 0x00]), Buffer.from('\r\n\r\n' + envelope + 'Subject: empty\r\n\r\n'),
  ]);
  const chunks = Array.from(input, (byte) => Buffer.from([byte]));
  const output: Buffer[] = [];
  for await (const item of readMbox(Readable.from(chunks))) output.push(item.raw);
  expect(output).toHaveLength(2);
  expect(output[0]).toEqual(Buffer.concat([
    Buffer.from('Subject: data\r\n\r\nFrom escaped\r\n>From quoted\r\n'),
    Buffer.from([0xff, 0x00]), Buffer.from('\r\n'),
  ]));
  expect(() => takeoutMetadata(output[1])).not.toThrow();
});
