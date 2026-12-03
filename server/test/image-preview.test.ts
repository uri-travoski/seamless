import { expect, it } from 'vitest';
import MailComposer from 'nodemailer/lib/mail-composer/index.js';
import sharp from 'sharp';
import { ingest, makeAccount, makeMailbox, makeUser, resetDb } from './helpers.ts';
import { login, makeApp } from './app.ts';

it('previews large attached and inline images, keeps small files and downloads the original', async () => {
  await resetDb();
  const account = await makeAccount('photos@example.test');
  const inbox = await makeMailbox(account, 'INBOX', 'inbox');
  const png = (width: number, height: number) =>
    sharp({ create: { width, height, channels: 3, background: '#2788be' } }).png().toBuffer();
  const portrait = await png(300, 700);
  const small = await png(500, 150);
  const raw = await new MailComposer({
    from: 'sender@example.test',
    to: 'photos@example.test',
    subject: 'Attached and inline photos',
    html: '<img src="cid:large"><img src="https://example.test/image.jpg" data-preview-filename="forged">',
    attachments: [
      { filename: 'portrait.png', content: portrait, contentType: 'image/png' },
      { filename: 'small.png', content: small, contentType: 'image/png' },
      { filename: 'inline.png', content: await png(700, 350), contentType: 'image/png', cid: 'large' },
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
    expect(big.imagePreview).toBe(true);
    expect(little.imagePreview).toBeUndefined();
    expect(body.html).toMatch(/src="\/api\/blob\/m\d+\/\d+\?thumbnail=1" data-preview-filename="inline.png"/);
    expect(body.html).not.toContain('data-preview-filename="forged"');
    expect(body.hasBlockedRemote).toBe(true);

    const thumb = await app.inject({ url: `${url}/${big.partId}?thumbnail=1`, headers: { cookie } });
    expect(thumb.statusCode).toBe(200);
    expect(thumb.headers['content-type']).toBe('image/webp');
    expect(await sharp(thumb.rawPayload).metadata()).toMatchObject({ height: 480, format: 'webp' });
    expect((await app.inject({ url: `${url}/${little.partId}?thumbnail=1`, headers: { cookie } })).statusCode).toBe(404);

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
