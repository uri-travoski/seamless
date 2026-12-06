import { expect, it } from 'vitest';
import MailComposer from 'nodemailer/lib/mail-composer/index.js';
import sharp from 'sharp';
import { ingest, TEST_USER, makeAccount, makeMailbox, makeUser, resetDb } from './helpers.ts';
import { login, makeApp } from './app.ts';
import { pdfWith } from './fixtures/pdf.ts';

it('previews attached images, PDFs and embedded images larger than 450px', async () => {
  await resetDb();
  const account = await makeAccount('photos@example.test');
  const inbox = await makeMailbox(account, 'INBOX', 'inbox');
  const png = (width: number, height: number) =>
    sharp({ create: { width, height, channels: 3, background: '#2788be' } }).png().toBuffer();
  const portrait = await png(300, 700);
  const small = await png(120, 150);
  const raw = await new MailComposer({
    from: 'sender@example.test',
    to: 'photos@example.test',
    subject: 'Attached and inline photos',
    html: '<img src="cid:large" alt="Large photo"><img src="cid:small"><img src="https://example.test/image.jpg" data-preview-filename="forged">',
    attachments: [
      { filename: 'portrait.png', content: portrait, contentType: 'image/png' },
      { filename: 'small.png', content: small, contentType: 'image/png' },
      { filename: 'inline.png', content: await png(451, 350), contentType: 'image/png', cid: 'large' },
      { filename: 'inline-small.png', content: await png(350, 450), contentType: 'image/png', cid: 'small' },
      { filename: 'sample.pdf', content: pdfWith('Preview this PDF'), contentType: 'application/pdf' },
    ],
  }).compile().build();
  const message = await ingest(account, inbox, raw);
  const url = `/api/blob/m${message!.rowId}`;

  const app = await makeApp();
  try {
    const cookie = await login(app);
    const body = (await app.inject({ url: `/api/message/m${message!.rowId}/body`, headers: { cookie } })).json();
    const big = body.attachments.find((a: { filename: string }) => a.filename === 'portrait.png');
    const little = body.attachments.find((a: { filename: string }) => a.filename === 'small.png');
    const embedded = body.attachments.find((a: { filename: string }) => a.filename === 'inline.png');
    const pdf = body.attachments.find((a: { filename: string }) => a.filename === 'sample.pdf');
    expect(big.imagePreview).toBe(true);
    expect(little.imagePreview).toBe(true);
    expect(embedded).toMatchObject({ inline: true, imagePreview: true });
    expect(body.attachments.some((a: { filename: string }) => a.filename === 'inline-small.png')).toBe(false);
    expect(body.html).toContain('Large photo');
    expect(body.html).not.toContain(`${url}/${embedded.partId}"`);
    expect(body.html).toMatch(/src="\/api\/blob\/m\d+\/\d+"/);
    expect(body.html).not.toContain('data-preview-filename="forged"');
    expect(body.hasBlockedRemote).toBe(true);

    const thumb = await app.inject({ url: `${url}/${big.partId}?thumbnail=1`, headers: { cookie } });
    expect(thumb.statusCode).toBe(200);
    expect(thumb.headers['content-type']).toBe('image/webp');
    expect(await sharp(thumb.rawPayload).metadata()).toMatchObject({ height: 450, format: 'webp' });
    const smallThumb = await app.inject({ url: `${url}/${little.partId}?thumbnail=1`, headers: { cookie } });
    expect(smallThumb.statusCode).toBe(200);
    expect(await sharp(smallThumb.rawPayload).metadata()).toMatchObject({ width: 120, height: 150 });
    expect(pdf.pdfPreview).toBe(true);
    const pdfThumb = await app.inject({ url: `${url}/${pdf.partId}?thumbnail=1`, headers: { cookie } });
    expect(pdfThumb.statusCode).toBe(200);
    expect(await sharp(pdfThumb.rawPayload).metadata()).toMatchObject({ width: 450, height: 150, format: 'webp' });

    const original = await app.inject({ url: `${url}/${big.partId}?download=1`, headers: { cookie } });
    expect(original.headers['content-disposition']).toBe('attachment; filename="portrait.png"');
    expect(original.rawPayload.equals(portrait)).toBe(true);

    await makeUser('other@local');
    const other = await login(app, 'other@local');
    expect((await app.inject({ url: `${url}/${big.partId}?thumbnail=1`, headers: { cookie: other } })).statusCode).toBe(404);
  } finally {
    await app.close();
  }
});


it('flags attached files and excludes signature and remote images, including after backfill', async () => {
  await resetDb();
  const { run, BACKFILL_ATTACHMENT_FLAGS_SQL } = await import('../src/db.ts');
  const { getEmails, queryEmails } = await import('../src/mail/store.ts');
  const account = await makeAccount('inline@example.test');
  const inbox = await makeMailbox(account, 'INBOX', 'inbox');

  const makeMessage = (options: Pick<ConstructorParameters<typeof MailComposer>[0], 'subject' | 'html' | 'attachments'>) =>
    new MailComposer({ from: 'sender@example.test', to: 'inline@example.test', ...options }).compile().build();
  const picture = await sharp({ create: { width: 6, height: 6, channels: 3, background: '#2788be' } }).png().toBuffer();
  const inline = await ingest(account, inbox, await makeMessage({
    subject: 'Embedded image file',
    html: '<img src="cid:embedded">',
    attachments: [{ filename: 'embedded.png', content: picture, contentType: 'image/png', cid: 'embedded' }],
  }));
  const attached = await ingest(account, inbox, await makeMessage({
    subject: 'Attached image file with embedded signature',
    html: '<img src="cid:logo">',
    attachments: [
      { filename: 'logo.png', content: picture, contentType: 'image/png', cid: 'logo' },
      { filename: 'photo.png', content: picture, contentType: 'image/png' },
    ],
  }));
  const attachedId = `m${attached!.rowId}`;
  const remote = await ingest(account, inbox, await makeMessage({ subject: 'Remote image', html: '<img src="https://example.test/remote.png">' }));
  const inlineId = `m${inline!.rowId}`;
  const remoteId = `m${remote!.rowId}`;

  const check = async () => {
    const list = await getEmails(TEST_USER, [attachedId, inlineId, remoteId]);
    expect(list.find((message) => message.id === inlineId)?.hasAttachment).toBe(false);
    expect(list.find((message) => message.id === remoteId)?.hasAttachment).toBe(false);
    expect(list.find((message) => message.id === attachedId)?.hasAttachment).toBe(true);
    for (const filter of [{ hasAttachment: true }, { text: 'has:attachment' }]) {
      const matches = await queryEmails(TEST_USER, { filter, position: 0, limit: 10 });
      expect(matches.ids).toEqual([attachedId]);
    }
  };
  await check();
  await run('UPDATE messages SET has_attachments = true WHERE id = ?', [inline!.rowId]);
  await run('UPDATE messages SET has_attachments = false WHERE id = ?', [attached!.rowId]);
  await run(BACKFILL_ATTACHMENT_FLAGS_SQL);
  await check();
});
