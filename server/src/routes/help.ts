/** In-app manual + getting-started wizard status. */
import type { FastifyInstance } from 'fastify';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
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
    const terms = query.split(/\s+/);
    return chapters().filter(({ id }) => id !== '00-index').flatMap(({ id, title, markdown }) => {
      const lines = markdown.replace(/^# .+\r?\n/, '').split(/\r?\n/)
        .map((line) => line.replace(/!?\[([^\]]*)\]\([^)]+\)/g, '$1').replace(/^[#\s]+|[*`]/g, '').trim());
      const text = lines.join(' ').toLowerCase();
      const heading = title.toLowerCase();
      if (!terms.every((term) => heading.includes(term) || text.includes(term))) return [];
      const matches = lines.map((line) => {
        const lower = line.toLowerCase();
        return { line, score: terms.filter((term) => lower.includes(term)).length };
      }).sort((a, b) => b.score - a.score);
      const line = matches[0]?.line ?? '';
      const firstMatch = terms.map((term) => line.toLowerCase().indexOf(term))
        .filter((index) => index >= 0).sort((a, b) => a - b)[0] ?? 0;
      const start = Math.max(0, firstMatch - 45);
      const end = start + 180;
      const snippet = (start ? '…' : '') + line.slice(start, end) + (line.length > end ? '…' : '');
      const score = terms.filter((term) => heading.includes(term)).length * 3 + (matches[0]?.score ?? 0);
      return [{ id, title, snippet, score }];
    }).sort((a, b) => b.score - a.score).map(({ id, title, snippet }) => ({ id, title, snippet }));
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
