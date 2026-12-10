import type { FastifyInstance } from 'fastify';
import { ImapFlow, type SearchObject } from 'imapflow';
import { simpleParser } from 'mailparser';
import { roleFor } from '../auth/access.ts';
import { one, q } from '../db.ts';
import type { AccountRow } from '../imap/sync.ts';
import { MONITOR_INITIAL } from '../imap/monitor.ts';
import { MONITOR_MEMBER_SQL } from '../mail/categories.ts';
import { parseSearch } from '../mail/searchparse.ts';
import { isViewing } from '../mode.ts';
import { accountAuth } from '../oauth.ts';
import { uid } from './util.ts';

type Folder = AccountRow & { path: string; uidvalidity: number };
const MAX_PREVIEW = 25_000_000;

async function monitoredFolder(userId: number, folderId: number): Promise<Folder | undefined> {
  if (isViewing() || !Number.isSafeInteger(folderId) || folderId < 1 || folderId > 2 ** 31 - 1) return;
  const folder = await one<Folder>(`
    SELECT a.*, mb.path, mb.uidvalidity FROM mailboxes mb JOIN accounts a ON a.id = mb.account_id
    WHERE mb.id = ? AND a.enabled AND a.inbound_kind = 'imap' AND NOT a.catchall AND ${MONITOR_MEMBER_SQL}
  `, [folderId]);
  if (folder && await roleFor(userId, folder.id)) return folder;
}

async function readFolder<T>(folder: Folder, read: (client: ImapFlow, validity: number) => Promise<T>): Promise<T> {
  const client = new ImapFlow({
    host: folder.imap_host, port: folder.imap_port, secure: folder.imap_secure,
    auth: await accountAuth(folder), logger: false, connectionTimeout: 10_000, socketTimeout: 25_000,
  });
  try {
    await client.connect();
    const lock = await client.getMailboxLock(folder.path, { readOnly: true });
    try {
      const mailbox = client.mailbox;
      if (!mailbox) throw new Error('Could not open IMAP folder.');
      return await read(client, Number(mailbox.uidValidity));
    } finally {
      lock.release();
    }
  } finally {
    client.close();
  }
}

function imapSearch(query: string): SearchObject | null {
  const words: string[] = [];
  const parsed = parseSearch(query, words);
  if (parsed.attachment || parsed.hasAttachment !== null || parsed.attachmentType || parsed.filename || parsed.label
    || parsed.disposable || parsed.disposableAddr || parsed.stopped || parsed.business || parsed.assigned || parsed.status
    || parsed.category || parsed.mailbox || parsed.inRole || parsed.risk || parsed.opened !== null || parsed.waiting
    || parsed.snoozed || parsed.vip) return null;
  const now = Date.now();
  const before = Math.min(parsed.before ?? Infinity, parsed.olderThanMs === null ? Infinity : now - parsed.olderThanMs);
  const since = Math.max(parsed.after ?? -Infinity, parsed.newerThanMs === null ? -Infinity : now - parsed.newerThanMs);
  return {
    ...(words.length === 1 && { text: words[0] }),
    ...(words.length > 1 && { not: { or: words.map((word) => ({ not: { text: word } })) } }),
    ...(parsed.from && { from: parsed.from }),
    ...(parsed.to && { to: parsed.to }),
    ...(parsed.subject && { subject: parsed.subject }),
    ...(Number.isFinite(before) && { before: new Date(before) }),
    ...(Number.isFinite(since) && { since: new Date(since) }),
    ...(parsed.unread !== null && { seen: !parsed.unread }),
    ...(parsed.starred !== null && { flagged: parsed.starred }),
    ...(parsed.replied !== null && { answered: parsed.replied }),
    ...(parsed.sizeMin !== null && { larger: parsed.sizeMin }),
    ...(parsed.sizeMax !== null && { smaller: parsed.sizeMax }),
  };
}

export function register(app: FastifyInstance): void {
  app.get<{ Params: { folderId: string }; Querystring: { q?: string; before?: string; validity?: string } }>(
    '/api/monitor/folders/:folderId', async (req, reply) => {
      const folderId = Number(req.params.folderId);
      const folder = await monitoredFolder(uid(req), folderId);
      if (!folder) return reply.code(404).send({ error: 'Monitor folder not found.' });
      const search = req.query.q ?? '';
      const before = Number(req.query.before ?? 2 ** 32);
      const cursorValidity = req.query.validity === undefined ? null : Number(req.query.validity);
      if (search.length > 2048 || !Number.isSafeInteger(before) || before < 1 || before > 2 ** 32
        || (cursorValidity !== null && !Number.isSafeInteger(cursorValidity))) {
        return reply.code(400).send({ error: 'Invalid IMAP history request.' });
      }
      const criteria = imapSearch(search);
      if (!criteria) return reply.code(400).send({ error: 'IMAP history supports text, sender, recipient, subject, dates, size, and read, starred or answered status. Use the folder picker for folder filters.' });
      reply.header('Cache-Control', 'no-store');
      try {
        const result = await readFolder(folder, async (client, validity) => {
          if (cursorValidity !== null && cursorValidity !== validity) return null;
          const cached = validity === folder.uidvalidity
            ? await q<{ uid: number }>("SELECT uid FROM messages WHERE mailbox_id = ? AND uid > 0 AND origin_state = 'present'", [folderId])
            : [];
          const local = new Set(cached.map((row) => row.uid));
          const matches = before > 1 ? await client.search({ ...criteria, uid: `1:${before - 1}` }, { uid: true }) : [];
          if (matches === false) throw new Error('IMAP search failed.');
          const page = matches.filter((id) => id < before && !local.has(id)).sort((a, b) => b - a).slice(0, MONITOR_INITIAL + 1);
          const next = page.length > MONITOR_INITIAL ? page[MONITOR_INITIAL - 1] : null;
          const ids = page.slice(0, MONITOR_INITIAL);
          const results = ids.length ? await client.fetchAll(ids, { envelope: true, internalDate: true }, { uid: true }) : [];
          return {
            validity, next,
            items: results.sort((a, b) => b.uid - a.uid).map((item) => ({
              uid: item.uid, subject: item.envelope?.subject ?? '', from: item.envelope?.from?.[0]?.address ?? '',
              receivedAt: item.internalDate ?? item.envelope?.date ?? null,
            })),
          };
        });
        return result ?? reply.code(409).send({ error: 'The IMAP folder changed. Reload its history.' });
      } catch (error) {
        req.log.warn({ err: error, folderId }, 'Monitor history unavailable');
        return reply.code(502).send({ error: 'Could not load history from the IMAP provider.' });
      }
    },
  );

  app.get<{ Params: { folderId: string; validity: string; uid: string }; Querystring: { download?: string } }>(
    '/api/monitor/folders/:folderId/:validity/:uid', async (req, reply) => {
      const folder = await monitoredFolder(uid(req), Number(req.params.folderId));
      const validity = Number(req.params.validity);
      const messageUid = Number(req.params.uid);
      if (!folder || ![validity, messageUid].every((id) => Number.isSafeInteger(id) && id > 0 && id < 2 ** 32)) {
        return reply.code(404).send({ error: 'Message not found.' });
      }
      reply.header('Cache-Control', 'no-store');
      try {
        const download = req.query.download === '1';
        const source = await readFolder(folder, async (client, liveValidity) => {
          if (liveValidity !== validity) return;
          const message = await client.fetchOne(String(messageUid), { size: true }, { uid: true });
          if (!message) return;
          if ((message.size ?? 0) > MAX_PREVIEW && !download) return 'too-large';
          if (download) {
            const file = await client.download(String(messageUid), undefined, { uid: true });
            if (!file.content) return;
            // Keep the selected mailbox and connection alive until Fastify finishes with the stream.
            reply.type('application/octet-stream').header('Content-Disposition', 'attachment; filename="email.eml"').send(file.content);
            await new Promise<void>((resolve) => {
              file.content.once('close', resolve);
              reply.raw.once('close', () => { file.content.destroy(); resolve(); });
            });
            return;
          }
          const original = await client.fetchOne(String(messageUid), { source: { start: 0, maxLength: MAX_PREVIEW } }, { uid: true });
          return original ? original.source : undefined;
        });
        if (reply.sent) return;
        if (source === 'too-large') return reply.code(413).send({ error: 'This message is too large to preview. Download the original to open it.' });
        if (!source) return reply.code(404).send({ error: 'Message not found.' });
        const mail = await simpleParser(source);
        return {
          subject: mail.subject ?? '', from: mail.from?.text ?? '', text: mail.text ?? '',
          attachments: mail.attachments.map((attachment) => attachment.filename ?? 'Attachment'),
        };
      } catch (error) {
        req.log.warn({ err: error }, 'Monitor message unavailable');
        if (!reply.sent) return reply.code(502).send({ error: 'Could not read this message from the IMAP provider.' });
      }
    },
  );
}
