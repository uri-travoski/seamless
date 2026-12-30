import { expect, it } from 'vitest';
import MailComposer from 'nodemailer/lib/mail-composer/index.js';
import { simpleParser } from 'mailparser';
import { ingest, makeAccount, makeMailbox, resetDb } from './helpers.ts';
import { login, makeApp } from './app.ts';
import { pdfWith } from './fixtures/pdf.ts';
import { normalizeAttachments } from '../src/mail/attachments.ts';
import { attachmentMeta } from '../src/mail/ingest.ts';
import { one, run } from '../src/db.ts';
import { indexMessageAttachments } from '../src/mail/attachmentText.ts';

function record(tag: number, content: Buffer) {
  const header = Buffer.alloc(9);
  header[0] = 2;
  header.writeUInt32LE(tag, 1);
  header.writeUInt32LE(content.length, 5);
  const checksum = Buffer.alloc(2);
  checksum.writeUInt16LE(content.reduce((a,b) => a+b, 0) & 65535);
  return Buffer.concat([header, content, checksum]);
}
const pdf = pdfWith('Invoice example');
const wrapper = Buffer.concat([
  Buffer.from('789f3e220000', 'hex'),
  record(0x69002, Buffer.alloc(14)), record(0x18010, Buffer.from('../Invoice.pdf\0')), record(0x6800f, pdf),
  record(0x69002, Buffer.alloc(14)), record(0x18010, Buffer.from('notes.txt\0')), record(0x6800f, Buffer.from('example')),
]);
function message(content: Buffer) {
  return new MailComposer({
    from: 'sender@example.test', to: 'reader@example.test', subject: 'Invoice', text: 'Files',
    attachments: [
      { filename: 'winmail.dat', content, contentType: 'application/ms-tnef' },
      { filename: 'extra.bin', content: pdf, contentDisposition: 'inline', cid: 'unused', contentType: 'application/octet-stream' },
    ],
  }).compile().build();
}

it('keeps the original wrapper when a later record is truncated or corrupt', async () => {
  const broken = Buffer.from(wrapper);
  broken[broken.length - 1] ^= 1;
  for (const bytes of [broken, wrapper.subarray(0, -1)]) {
    const parsed = normalizeAttachments(await simpleParser(await message(bytes)));
    expect(attachmentMeta(parsed).map(a => a.filename)).toEqual(['winmail.dat', 'extra.pdf']);
    expect(parsed.attachments[0].content.equals(bytes)).toBe(true);
  }
});

it('repairs old metadata, previews, downloads and indexes files without moving existing parts', async () => {
  await resetDb();
  const account = await makeAccount('reader@example.test');
  const inbox = await makeMailbox(account, 'INBOX', 'inbox');
  const { rowId } = (await ingest(account, inbox, await message(wrapper)))!;
  const metadata = async () => (await one('SELECT attachments_json FROM messages WHERE id = ?', [rowId])).attachments_json;
  const fresh = await metadata();
  expect(fresh).toContain('Invoice.pdf');
  expect(fresh).not.toContain('winmail.dat');
  await run("UPDATE messages SET attachments_json = '[]', has_attachments = false WHERE id = ?", [rowId]);
  const app = await makeApp();
  try {
    const headers = { cookie: await login(app) };
    const body = (await app.inject({ url: '/api/message/m' + rowId + '/body', headers })).json();
    expect(body.attachments).toMatchObject([
      { partId: '1', filename: 'extra.pdf', inline: false, pdfPreview: true },
      { partId: '2', filename: 'Invoice.pdf', contentType: 'application/pdf', pdfPreview: true },
      { partId: '3', filename: 'notes.txt' },
    ]);
    expect(await metadata()).toEqual(fresh);
    const get = (part: string) => app.inject({ url: '/api/blob/m' + rowId + '/' + part, headers });
    expect((await get('0')).rawPayload.equals(wrapper)).toBe(true);
    expect((await get('2?download=1')).rawPayload.equals(pdf)).toBe(true);
    expect((await get('2?thumbnail=1')).headers['content-type']).toBe('image/webp');
    expect((await get('3')).body).toBe('example');
    expect(await indexMessageAttachments(rowId)).toBeGreaterThanOrEqual(2);
  } finally { await app.close(); }
});
