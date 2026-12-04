import { expect, it } from 'vitest';
import MailComposer from 'nodemailer/lib/mail-composer/index.js';
import sharp from 'sharp';
import { ingest, makeAccount, makeMailbox, makeUser, resetDb } from './helpers.ts';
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
