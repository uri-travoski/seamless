/** T7.1: every manual page is served by the help route, none is empty, and relative links resolve. */
import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resetDb, makeUser } from './helpers.ts';

const { makeApp, login, resetLimiters } = await import('./app.ts');
const dir = path.resolve(fileURLToPath(import.meta.url), '../../../docs/manual');
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.md')).sort();
let app: Awaited<ReturnType<typeof makeApp>>;
let ck = '';

beforeAll(async () => {
  await resetDb(); resetLimiters();
  await makeUser('manual@x.test');
  app = await makeApp();
  ck = await login(app, 'manual@x.test', 'password123');
});

describe('manual pages', () => {
  it('the help route lists every file, index first', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/help', headers: { cookie: ck } });
    expect(res.statusCode).toBe(200);
    const pages = res.json() as { id: string; title: string }[];
    expect(pages.map((p) => p.id)).toEqual(files.map((f) => f.replace(/\.md$/, '')));
    expect(pages[0].id).toBe('00-index');
    for (const p of pages) expect(p.title.length).toBeGreaterThan(0);
  });

  it('searches manual text and ranks a chapter title match first', async () => {
    const headers = { cookie: ck };
    const title = await app.inject({ url: '/api/help/search?q=SEAMLESS-Viewer', headers });
    expect(title.statusCode).toBe(200);
    expect(title.json()[0]).toMatchObject({ id: '30-viewing-old-mail', title: 'Seamless-Viewer' });

    const body = await app.inject({ url: '/api/help/search?q=extracted%20MBOX', headers });
    expect(body.statusCode).toBe(200);
    expect(body.json()).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: '05-accounts-providers', snippet: expect.stringMatching(/MBOX/) }),
    ]));

    const section = await app.inject({ url: '/api/help/search?q=back%20up%20a%20live%20mailbox%20over%20IMAP', headers });
    expect(section.json()[0]).toMatchObject({
      id: '30-viewing-old-mail', section: 'Back up a live mailbox over IMAP', anchor: 'back-up-a-live-mailbox-over-imap',
    });

    const empty = await app.inject({ url: '/api/help/search?q=nonexistentmanualterm', headers });
    expect(empty.json()).toEqual([]);
  });

  it('every page is served and has real content', async () => {
    for (const f of files) {
      const res = await app.inject({ method: 'GET', url: `/api/help/${f.replace(/\.md$/, '')}`, headers: { cookie: ck } });
      expect(res.statusCode, f).toBe(200);
      expect(res.body.trim().length, f).toBeGreaterThan(200);
      expect(res.body, f).toMatch(/^#\s+\S/m);
    }
  });

  it('relative links point at pages that exist', () => {
    const bad: string[] = [];
    for (const f of files) {
      const text = fs.readFileSync(path.join(dir, f), 'utf8');
      for (const m of text.matchAll(/\]\((?!https?:|mailto:|#|\/)([^)\s]+)\)/g)) {
        const target = m[1].split('#')[0];
        if (target && !fs.existsSync(path.join(dir, target))) bad.push(`${f} -> ${m[1]}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('the index links to every other page', () => {
    const index = fs.readFileSync(path.join(dir, '00-index.md'), 'utf8');
    const missing = files.filter((f) => f !== '00-index.md' && !index.includes(`(${f})`));
    expect(missing).toEqual([]);
  });
});
