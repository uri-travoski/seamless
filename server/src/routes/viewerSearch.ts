import type { FastifyInstance } from 'fastify';
import type { ApiEmail } from '@seamless/shared';
import { createToken, listTokens, revokeToken } from '../api/tokens.ts';
import { getUserSetting, setUserSetting } from '../classify/settings.ts';
import { decrypt, encrypt } from '../crypto.ts';
import { isViewing } from '../mode.ts';
import { uid } from './util.ts';

const TOKEN = 'viewer_search_token';

function configuredUrl(value: string | undefined): URL | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) return null;
    if (!url.pathname.endsWith('/')) url.pathname += '/';
    return url;
  } catch { return null; }
}

function viewerUrl() { return configuredUrl(process.env.SEAMLESS_VIEWER_URL); }

async function connectedToken(userId: number, base: URL) {
  const stored = await getUserSetting(userId, TOKEN);
  if (!stored) return '';
  try {
    const connection = JSON.parse(decrypt(stored)) as { url: string; token: string };
    return connection.url === base.href ? connection.token : '';
  } catch { return ''; }
}

async function remoteSearch(base: URL, token: string, query: string, position = 0, limit = 15) {
  const url = new URL('api/v1/archive-search', base);
  url.search = new URLSearchParams({ query, position: String(position), limit: String(limit) }).toString();
  const remote = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` }, redirect: 'error', signal: AbortSignal.timeout(8_000),
  });
  if (!remote.ok) throw new Error('Viewer rejected the search. Check the connection and token in Settings → General.');
  return await remote.json() as { items: Pick<ApiEmail, 'id' | 'subject' | 'from' | 'receivedAt' | 'accountEmail'>[]; total: number };
}

export function register(app: FastifyInstance) {
  app.get('/api/viewer-search', async (req) => {
    const userId = uid(req);
    if (isViewing()) {
      const tokens = (await listTokens(userId)).filter((t) => t.scopes.length === 1 && t.scopes[0] === 'archive:search');
      return { mode: 'viewing', tokens };
    }
    const base = viewerUrl();
    return { mode: 'live', available: !!base, connected: !!base && !!(await connectedToken(userId, base)) };
  });

  app.post('/api/viewer-search/token', async (req, reply) => {
    if (!isViewing()) return reply.code(409).send({ error: 'Create the token on Viewer.' });
    reply.header('Cache-Control', 'no-store');
    return createToken(uid(req), { name: 'Viewer search', scopes: ['archive:search'] });
  });

  app.delete<{ Params: { id: string } }>('/api/viewer-search/token/:id', async (req, reply) => {
    const id = Number(req.params.id);
    if (!isViewing() || !(await listTokens(uid(req))).some((t) => t.id === id && t.scopes.length === 1 && t.scopes[0] === 'archive:search')) {
      return reply.code(404).send({ error: 'Token not found.' });
    }
    await revokeToken(uid(req), id);
    return { ok: true };
  });

  app.put<{ Body: { token?: string } }>('/api/viewer-search', async (req, reply) => {
    const base = viewerUrl();
    const token = req.body?.token;
    if (isViewing() || !base) return reply.code(409).send({ error: 'The Viewer URL is not configured on this server.' });
    if (typeof token !== 'string' || !/^sk_sl_[a-z0-9]{8}_[a-z0-9]{32}$/.test(token)) {
      return reply.code(400).send({ error: 'Enter a Viewer search token.' });
    }
    try {
      await remoteSearch(base, token, '', 0, 1);
      await setUserSetting(uid(req), TOKEN, encrypt(JSON.stringify({ url: base.href, token })));
      return { ok: true };
    } catch {
      return reply.code(502).send({ error: 'Could not verify the Viewer URL and token.' });
    }
  });

  app.delete('/api/viewer-search', async (req) => {
    await setUserSetting(uid(req), TOKEN, '');
    return { ok: true };
  });

  app.get<{ Querystring: { q?: string; position?: string } }>('/api/viewer-search/results', async (req, reply) => {
    const base = viewerUrl();
    const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const position = Number(req.query.position ?? 0);
    if (isViewing() || !base) return reply.code(409).send({ error: 'Viewer search is unavailable.' });
    if (!query || query.length > 2048 || !Number.isSafeInteger(position) || position < 0 || position > 100_000) {
      return reply.code(400).send({ error: 'Enter a search of up to 2,048 characters.' });
    }
    const token = await connectedToken(uid(req), base);
    if (!token) return reply.code(409).send({ error: 'Connect Viewer in Settings → General first.' });
    try {
      const result = await remoteSearch(base, token, query, position);
      reply.header('Cache-Control', 'no-store');
      const publicUrl = configuredUrl(process.env.SEAMLESS_VIEWER_PUBLIC_URL) ?? base;
      return {
        total: result.total,
        items: result.items.filter(({ id }) => /^m\d+$/.test(id)).map((item) => ({
          ...item, href: new URL(`mail/msg/${item.id}`, publicUrl).toString(),
        })),
      };
    } catch (error) {
      return reply.code(502).send({ error: error instanceof Error ? error.message : 'Could not search Viewer.' });
    }
  });
}
