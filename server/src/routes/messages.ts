import { readMessageActivity } from '../mail/activity.ts';
import { canSendRole, roleFor } from '../auth/access.ts';
import { isViewing } from '../mode.ts';
/** Message body, tracking info, blobs, notes, original source, raw .eml. */
import type { FastifyInstance } from 'fastify';
import { getBlob } from '../s3.ts';
import { getEmailBody, getParsed, getTracking } from '../mail/body.ts';
import { buildOriginalPage } from '../mail/original.ts';
import { getMsgRow, getPrivateNote, historyMoveReady, setNote, undoMessageMove } from '../mail/store.ts';
import { broadcast } from '../ws.ts';
import { attachmentThumbnail } from '../mail/imagePreview.ts';
import { uid } from './util.ts';
import { openReport } from '../mail/tracking.ts';
import { readMessageNotifications } from '../events/read.ts';

export function register(app: FastifyInstance): void {
  app.get<{ Params: { id: string } }>('/api/message/:id/activity', async (req, reply) => {
    const userId = uid(req);
    const row = await getMsgRow(userId, req.params.id);
    if (!row) return reply.code(404).send({ error: 'Message not found.' });
    const allowUndo = !isViewing() && historyMoveReady(row) && canSendRole(await roleFor(userId, row.account_id));
    return { items: await readMessageActivity(row, userId, allowUndo) };
  });

  app.post<{ Params: { id: string; event: string } }>('/api/message/:id/activity/:event/undo', async (req, reply) => {
    if (isViewing()) return reply.code(409).send({ error: 'Move undo is available in live Seamless.' });
    const event = Number(req.params.event);
    if (!Number.isSafeInteger(event) || event <= 0) return reply.code(400).send({ error: 'Invalid history item.' });
    try {
      if (!(await undoMessageMove(uid(req), req.params.id, event))) return reply.code(404).send({ error: 'Message not found.' });
      broadcast({ type: 'stateChange' }, uid(req));
      return { ok: true };
    } catch (error) {
      const e = error as Error & { statusCode?: number };
      if (e.statusCode) return reply.code(e.statusCode).send({ error: e.message });
      throw error;
    }
  });

  // ---- message body / blobs ----
  app.get('/api/message/:id/body', async (req, reply) => {
    const allowRemote = (req.query as any).remote === '1';
    const body = await getEmailBody(uid(req), (req.params as any).id, allowRemote, { pgpPassphrase: String(req.headers['x-pgp-passphrase'] ?? '') || undefined });
    if (!body) return reply.code(404).send({ error: 'not found' });
    return body;
  });

  // Keep the original route available for existing clients.
  for (const path of ['/api/message/:id/notifications/read', '/api/message/:id/viewed']) {
    app.post<{ Params: { id: string } }>(path, async (req, reply) => {
      const userId = uid(req);
      const row = await getMsgRow(userId, req.params.id);
      if (!row) return reply.code(404).send({ error: 'Message not found.' });
      const notificationsChanged = !row.draft && row.mailbox_role !== 'drafts' && await readMessageNotifications(userId, row.id);
      if (notificationsChanged && !row.unread && row.mailbox_role === 'inbox') {
        void import('../push/mobile.ts').then(({ pushRead }) => pushRead(userId, row.id)).catch(() => {});
      }
      return { recorded: false, notificationsChanged };
    });
  }

  app.get('/api/message/:id/tracking', async (req, reply) => {
    const t = await getTracking(uid(req), (req.params as any).id);
    if (!t) return reply.code(404).send({ error: 'not tracked' });
    return t;
  });

  /** Full open report: summary, every open (recipient, client, proxied flag), for the report page. */
  app.get('/api/message/:id/opens', async (req, reply) => {
    const r = await openReport(uid(req), (req.params as any).id);
    if (!r) return reply.code(404).send({ error: 'not tracked' });
    return r;
  });

  app.get('/api/blob/:id/:partId', async (req, reply) => {
    const { id, partId } = req.params as any;
    const parsed = await getParsed(Number(String(id).replace(/^m/, '')) || 0, uid(req));
    const att = parsed?.attachments[Number(partId)];
    if (!att) return reply.code(404).send({ error: 'not found' });
    const { download, thumbnail } = req.query as { download?: string; thumbnail?: string };
    if (thumbnail === '1' && download !== '1') {
      try {
        const preview = await attachmentThumbnail(att.contentType, att.content);
        if (!preview) return reply.code(404).send({ error: 'No attachment thumbnail' });
        return reply.type('image/webp').header('Cache-Control', 'private, max-age=86400').send(preview);
      } catch {
        return reply.code(404).send({ error: 'Attachment thumbnail could not be loaded' });
      }
    }
    const asDownload = download === '1';
    reply.header('Content-Type', att.contentType || 'application/octet-stream');
    reply.header('Content-Disposition', `${asDownload ? 'attachment' : 'inline'}; filename="${encodeURIComponent(att.filename ?? 'attachment')}"`);
    reply.header('Cache-Control', 'private, max-age=86400');
    return reply.send(att.content);
  });

  app.get<{ Params: { id: string }; Querystring: { scope?: string } }>('/api/message/:id/note', async (req, reply) => {
    const note = await getPrivateNote(uid(req), req.params.id, req.query.scope === 'thread');
    if (!note) return reply.code(404).send({ error: 'Message not found.' });
    return note;
  });

  app.put<{ Params: { id: string }; Body: { body?: string; scope?: string; pinned?: boolean } }>('/api/message/:id/note', async (req, reply) => {
    const note = await setNote(uid(req), req.params.id, String(req.body?.body ?? ''), req.body?.scope === 'thread',
      typeof req.body?.pinned === 'boolean' ? req.body.pinned : undefined);
    if (!note) return reply.code(404).send({ error: 'Message not found.' });
    broadcast({ type: 'stateChange' }, uid(req));
    return note;
  });

  app.get('/api/message/:id/original', async (req, reply) => {
    const html = await buildOriginalPage(uid(req), (req.params as any).id);
    if (!html) return reply.code(404).send({ error: 'not found' });
    reply.header('Content-Type', 'text/html; charset=utf-8');
    reply.header('X-Content-Type-Options', 'nosniff');
    return reply.send(html);
  });

  app.get('/api/raw/:id', async (req, reply) => {
    const row = await getMsgRow(uid(req), (req.params as any).id);
    if (!row || !row.s3_key) return reply.code(404).send({ error: 'not found' });
    const raw = await getBlob(row.s3_key);
    reply.header('Content-Type', 'message/rfc822');
    reply.header('Content-Disposition', `attachment; filename="${row.id}.eml"`);
    return reply.send(raw);
  });
}
