/** In-app manual + getting-started wizard status. */
import type { FastifyInstance } from 'fastify';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { helpHeadingId } from '@seamless/shared';
import { one } from '../db.ts';
import { uid } from './util.ts';

export function register(app: FastifyInstance): void {
  const dir = path.resolve(fileURLToPath(import.meta.url), '../../../../docs/manual');
  const chapters = () => {
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir).filter((file) => file.endsWith('.md')).sort().map((file) => {
      const markdown = fs.readFileSync(path.join(dir, file), 'utf8');
      return {
        id: file.replace(/\.md$/, ''),
        title: (markdown.match(/^#\s+(.+)$/m)?.[1] ?? file).trim(),
        markdown,
      };
    });
  };

  app.get('/api/help', async () => chapters().map(({ id, title }) => ({ id, title })));

  app.get<{ Querystring: { q?: string } }>('/api/help/search', {
    schema: { querystring: { type: 'object', properties: { q: { type: 'string', maxLength: 160 } } } },
  }, async (req) => {
    const query = req.query.q?.trim().toLowerCase() ?? '';
    if (!query) return [];
    const terms = [...new Set(query.split(/\s+/))];
    const plain = (line: string) => line.replace(/!?\[([^\]]*)\]\([^)]+\)/g, '$1').replace(/^[#\s]+|[*`]/g, '').trim();
    const scoreTerms = (value: string) => terms.filter((term) => value.toLowerCase().includes(term)).length;
    return chapters().filter(({ id }) => id !== '00-index').flatMap(({ id, title, markdown }) => {
      const sections: { title: string; anchor?: string; lines: string[] }[] = [{ title: '', lines: [] }];
      let fenced = false;
      for (const line of markdown.replace(/^# .+\r?\n/, '').split(/\r?\n/)) {
        if (/^\s*```/.test(line)) { fenced = !fenced; continue; }
        const heading = !fenced && line.match(/^#{2,4}\s+(.+)$/);
        if (heading) sections.push({ title: plain(heading[1]!), anchor: helpHeadingId(heading[1]!), lines: [] });
        else if (line.trim()) sections.at(-1)!.lines.push(plain(line));
      }
      const chapterText = [title, ...sections.flatMap((section) => [section.title, ...section.lines])].join(' ').toLowerCase();
      if (!terms.every((term) => chapterText.includes(term))) return [];

      const best = sections.map((section) => {
        const lines = section.lines.map((line) => ({ line, score: scoreTerms(line) }));
        const first = lines.reduce<{ line: string; score: number } | undefined>((best, row) =>
          !best || row.score > best.score ? row : best, undefined);
        const heading = scoreTerms(section.title);
        const coverage = scoreTerms([section.title, ...section.lines].join(' '));
        return { section, line: first?.line ?? section.title, score: heading * 3 + coverage + (first?.score ?? 0) * 2 };
      }).sort((a, b) => b.score - a.score)[0]!;
      const firstMatch = terms.map((term) => best.line.toLowerCase().indexOf(term))
        .filter((index) => index >= 0).sort((a, b) => a - b)[0] ?? 0;
      const start = Math.max(0, firstMatch - 45);
      const end = start + 180;
      return [{
        id, title, section: best.section.title, anchor: best.section.anchor,
        snippet: (start ? '…' : '') + best.line.slice(start, end) + (best.line.length > end ? '…' : ''),
        score: (title.toLowerCase() === query ? 100 : 0) + scoreTerms(title) * 8 + best.score,
      }];
    }).sort((a, b) => b.score - a.score).map(({ score: _score, ...result }) => result);
  });

  app.get('/api/help/:page', async (req, reply) => {
    const page = String((req.params as any).page).replace(/[^a-z0-9-]/gi, '');
    const file = path.join(dir, `${page}.md`);
    if (!fs.existsSync(file)) return reply.code(404).send({ error: 'not found' });
    reply.type('text/markdown; charset=utf-8');
    return reply.send(fs.readFileSync(file, 'utf8'));
  });

  // ---- getting-started wizard status ----
  app.get('/api/wizard/status', async (req) => {
    const userId = uid(req);
    const accounts = (await one<{ c: number }>('SELECT COUNT(*) c FROM accounts WHERE user_id = ?', [userId]))?.c ?? 0;
    const rules = (await one<{ c: number }>('SELECT COUNT(*) c FROM rules WHERE user_id = ?', [userId]))?.c ?? 0;
    const aiReady = !!(await one("SELECT 1 FROM ai_tasks WHERE user_id = ? AND task = 'classify' AND enabled = true AND provider_id IS NOT NULL", [userId]));
    const devices = (await one<{ c: number }>('SELECT COUNT(*) c FROM app_passwords WHERE user_id = ?', [userId]))?.c ?? 0;
    return { accounts, rules, aiReady, devices };
  });
}
