import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import JSZip from 'jszip';
import { Readable } from 'node:stream';
import { blobStore, makeUser, resetDb, TEST_USER } from './helpers.ts';
import { login, makeApp } from './app.ts';
import { one, q, run } from '../src/db.ts';
import { categoryOverview } from '../src/mail/categories.ts';
import { queryEmails } from '../src/mail/store.ts';
import { readMbox, takeoutMetadata } from '../src/import/gmailTakeout.ts';
import { sweepRetention } from '../src/classify/retention.ts';
import { setUserSetting } from '../src/classify/settings.ts';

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
  const mbox = message('inbox', 'Inbox,Unread,Starred,"Work, Finance",\r\n Projects/Café',
    'Content-Type: multipart/mixed; boundary=fixture', mime)
    + message('sent', 'Sent') + message('draft', 'Drafts') + message('spam', 'Spam')
    + message('trash', 'Trash') + message('archive', 'Important');
  const zip = new JSZip();
  zip.file('Takeout/Mail/All mail.mbox', mbox);
  zip.file('Takeout/Mail/second.mbox', message('sent', 'Sent,Follow up'));
  zip.file('Takeout/Drive/random.txt', 'ignored');
  const packed = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  const state = await upload('takeout.zip', packed);
  expect(state).toMatchObject({ status: 'done', imported: 6, duplicates: 1 });
  expect((await categoryOverview(TEST_USER)).mailboxes).toContainEqual(expect.objectContaining({ id: state.accountId, name, enabled: false }));
  const records = await q(`
    SELECT m.id, m.subject, mb.role, m.unread, m.flagged, m.draft, m.attachments_json, m.s3_key, m.date
    FROM messages m JOIN mailboxes mb ON m.mailbox_id = mb.id WHERE m.account_id = ? ORDER BY m.id
  `, [state.accountId]);
  expect(records.map((m) => m.role)).toEqual(['inbox', 'sent', 'drafts', 'junk', 'trash', 'archive']);
  expect(records[0]).toMatchObject({ unread: true, flagged: true, date: Date.parse('2025-01-01T00:00:00Z') });
  expect(records[1].unread).toBe(false);
  expect(records[2].draft).toBe(true);
  expect(JSON.parse(records[0].attachments_json)[0]).toMatchObject({ filename: 'fixture.bin', size: 3 });
  expect(blobStore.get(records[0].s3_key)?.toString()).toContain('AP+A');
  const labels = async (id: number) => (await q<{ name: string }>(
    'SELECT name FROM labels JOIN message_labels ON label_id = id WHERE message_id = ?', [id])).map((r) => r.name);
  expect(await labels(records[0].id)).toEqual(expect.arrayContaining(['Inbox', 'Unread', 'Starred', 'Work, Finance', 'Projects/Café']));
  expect(await labels(records[1].id)).toContain('Follow up');
  expect((await queryEmails(TEST_USER, { filter: { text: 'searchable', scope: `account:${state.accountId}` }, position: 0, limit: 20 })).total).toBeGreaterThan(0);
  expect(await upload('takeout.zip', packed)).toMatchObject({ status: 'done', imported: 0, duplicates: 7, accountId: state.accountId });
  expect(await one('SELECT COUNT(*) AS n FROM messages WHERE account_id = ?', [state.accountId])).toEqual({ n: 6 });

  await setUserSetting(TEST_USER, 'dry_run', 'false');
  await run('UPDATE messages SET trashed_at = 1 WHERE id = ?', [records[4].id]);
  await sweepRetention();
  expect(await one('SELECT id FROM messages WHERE id = ?', [records[4].id])).toBeDefined();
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
