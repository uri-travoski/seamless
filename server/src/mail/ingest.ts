import { messageCode } from './verificationCode.ts';
import { normalizeAttachments, isExpandedWrapper } from './attachments.ts';
import { observeCatchAllProbe } from '../transport/inbound/catchallVerification.ts';
import { plog } from '../classify/settings.ts';
import type { PoolClient } from 'pg';
import { simpleParser, type ParsedMail, type AddressObject } from 'mailparser';
import type { ApiAddress, ApiAttachmentMeta, FilterAction } from '@seamless/shared';
import { one, run, bumpState, withTransaction, clientQuery } from '../db.ts';
import { sha256 } from '../crypto.ts';
import { putBlob } from '../s3.ts';
import { waitIfPaused } from '../storage/pause.ts';
import { config } from '../config.ts';
import { assignThreadId } from './threading.ts';
import { resolvePendingFollowup } from './followups.ts';
import { assessAndStore } from './risk.ts';
import { recordBounce } from './dsn.ts';
import { applyOnIngest } from './disposable.ts';
import { ingestInvites } from './invites.ts';
import { queueAttachmentIndex } from './attachmentText.ts';
import { detectNewsletter, rawHeaders, readMinutes, applyOnIngest as newsletterOnIngest } from './newsletters.ts';
import { matchingFilters, loadFilters, type FilterableMessage } from './filters.ts';

export function addressList(obj: AddressObject | AddressObject[] | undefined): ApiAddress[] {
  if (!obj) return [];
  const arr = Array.isArray(obj) ? obj : [obj];
  const out: ApiAddress[] = [];
  for (const a of arr) {
    for (const v of a.value) {
      if (v.address) out.push({ name: v.name ?? '', email: v.address });
      else if (v.group) for (const g of v.group) if (g.address) out.push({ name: g.name ?? '', email: g.address });
    }
  }
  return out;
}

export function textSnippet(parsed: ParsedMail): string {
  let text = parsed.text ?? '';
  if (!text && parsed.html) text = String(parsed.html).replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<[^>]+>/g, ' ');
  return text.replace(/\s+/g, ' ').trim().slice(0, 200);
}

export function attachmentMeta(parsed: ParsedMail): ApiAttachmentMeta[] {
  return parsed.attachments.map((att, i) => ({
    partId: String(i),
    filename: att.filename ?? `attachment-${i}`,
    contentType: att.contentType,
    size: att.size,
    cid: att.cid ?? null,
    inline: att.contentDisposition !== 'attachment' && (!!att.related || (att.contentDisposition === 'inline' && !!att.cid)),
  })).filter((_, i) => !isExpandedWrapper(parsed.attachments[i]));
}

export function extractTrackingToken(raw: string): string | null {
  // undo quoted-printable soft line breaks so a wrapped pixel URL still matches
  const unfolded = raw.replace(/=\r?\n/g, '');
  const re = new RegExp(config.publicUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '/t/([a-f0-9]{32})\\.gif');
  const m = unfolded.match(re);
  return m ? m[1] : null;
}

export interface IngestArgs {
  accountId: number;
  mailboxId: number;
  uid: number;
  raw: Buffer;
  flags: Set<string>;
  internalDate: Date | null;
  ignoreDisposable?: boolean;
  exactDisposableRecipient?: boolean;
  deliveredTo?: string | null; // envelope recipient when the transport knows it (push inbound)
  gmailTakeout?: { key: string; labels: string[]; roles: string[] };
  onStored?: (client: PoolClient, rowId: number) => Promise<void>;
  isLive: boolean; // true for freshly arrived mail (filters + AI apply), false for backfill
}

export interface IngestResult {
  rowId: number;
  userId: number;
  parsed: ParsedMail;
  filterActions: FilterAction[];
  isInboxLive: boolean;
}

export class TakeoutStorageError extends Error {
  constructor(cause: unknown) {
    super('Could not write the original email to mail storage.', { cause });
  }
}

export async function ingestMessage(args: IngestArgs): Promise<IngestResult | null> {
  await waitIfPaused();   // a storage migration is flipping buckets (≤ 30 s)
  const exists = await one('SELECT id FROM messages WHERE mailbox_id = ? AND uid = ?', [args.mailboxId, args.uid]);
  if (exists) return null;

  const mailbox = await one<{ role: string | null }>('SELECT role FROM mailboxes WHERE id = ?', [args.mailboxId]);
  const account = await one<{ email: string; user_id: number }>('SELECT email, user_id FROM accounts WHERE id = ?', [args.accountId]);
  if (!mailbox || !account) return null;
  const userId = account.user_id;

  const hash = sha256(args.raw);
  const s3Key = `msg/${args.accountId}/${hash}.eml`;
  const parsed = normalizeAttachments(await simpleParser(args.raw));
  if (mailbox.role === 'inbox' && observeCatchAllProbe(args.accountId, parsed.subject, args.raw)) return null;
  const from = addressList(parsed.from)[0] ?? { name: '', email: '' };
  const to = addressList(parsed.to);
  const cc = addressList(parsed.cc);
  const replyTo = addressList(parsed.replyTo);
  // A decoded MIME part can contain NUL bytes. Postgres cannot store them in text;
  // clean only the indexed representation and keep the original EML intact.
  const indexText = (value: string) => value.replaceAll('\0', '');
  const references = parsed.references
    ? (Array.isArray(parsed.references) ? parsed.references : [parsed.references]).map(indexText)
    : [];
  const messageId = parsed.messageId ? indexText(parsed.messageId) || null : null;
  const inReplyTo = parsed.inReplyTo ? indexText(parsed.inReplyTo) || null : null;
  const threadId = await assignThreadId(userId, { messageId, inReplyTo, references });
  const headerText = (name: string): string | null => {
    const v = parsed.headers.get(name) as unknown;
    if (typeof v === 'string') return v;
    return (v as { text?: string } | undefined)?.text ?? null; // mailparser returns address-like headers as objects
  };
  const deliveredTo = args.deliveredTo ?? headerText('delivered-to') ?? headerText('x-original-to');
  const atts = attachmentMeta(parsed);
  const hasAttachment = atts.some((part) => !part.inline);
  const bodyText = parsed.text ?? textSnippet(parsed);
  const date = (parsed.date ?? args.internalDate ?? new Date()).getTime();
  const trackingToken = extractTrackingToken(args.raw.toString('utf8'));

  // decisive raw headers for the classification cascade (DESIGN.md §3a)
  const keyHeaders: Record<string, string> = {};
  for (const h of ['list-id', 'list-unsubscribe', 'precedence', 'auto-submitted', 'x-auto-response-suppress']) {
    const v = parsed.headers.get(h);
    if (v !== undefined) keyHeaders[h] = typeof v === 'string' ? v : JSON.stringify(v);
  }

  const insertMessage = `
    INSERT INTO messages (
      user_id, account_id, mailbox_id, uid, message_id, in_reply_to, references_ids, thread_id,
      subject, snippet, from_name, from_addr, to_json, cc_json, reply_to_json, delivered_to,
      date, size, unread, flagged, answered, draft, has_attachments, attachments_json,
      s3_key, tracking_token, headers_json, created_at, sort_date
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT (mailbox_id, uid) DO NOTHING
  `;
  const sanitizeParam = <T>(value: T): T | string => typeof value === 'string' ? indexText(value) : value;
  const messageParams = [
    userId, args.accountId, args.mailboxId, args.uid, messageId, inReplyTo,
    JSON.stringify(references), threadId,
    parsed.subject ?? '', textSnippet(parsed), from.name, from.email,
    JSON.stringify(to), JSON.stringify(cc), JSON.stringify(replyTo),
    typeof deliveredTo === 'string' ? deliveredTo.replace(/^.*</, '').replace(/>.*$/, '').trim() : null,
    date, args.raw.length,
    !args.flags.has('\\Seen'),
    args.flags.has('\\Flagged'),
    args.flags.has('\\Answered'),
    args.flags.has('\\Draft') || mailbox.role === 'drafts',
    hasAttachment,
    JSON.stringify(atts), s3Key, trackingToken, JSON.stringify(keyHeaders), Date.now(), date,
  ].map(sanitizeParam);
  const insertFts = 'INSERT INTO message_fts(message_id, subject, body, addrs) VALUES (?,?,?,?)';
  const ftsParams = [
    parsed.subject ?? '',
    bodyText.slice(0, 200_000),
    `${from.name} ${from.email} ` + [...to, ...cc].map((a) => `${a.name} ${a.email}`).join(' '),
  ].map(indexText);

  // Coordinate publishing an original with Monitor's removal of unreferenced blobs.
  const storeOriginal = async (client: PoolClient) => {
    await clientQuery(client, 'SELECT pg_advisory_xact_lock(hashtextextended(?, 0))', [s3Key]);
    try {
      await putBlob(s3Key, args.raw);
    } catch (error) {
      if (args.gmailTakeout) throw new TakeoutStorageError(error);
      throw error;
    }
  };

  const archive = args.gmailTakeout;
  if (archive) {
    const rowId = await withTransaction(async (client) => {
      await storeOriginal(client);
      const [row] = await clientQuery<{ id: number }>(client, insertMessage + ' RETURNING id', messageParams);
      if (!row) return 0;
      await clientQuery(client, insertFts, [row.id, ...ftsParams]);
      await clientQuery(client, `
        UPDATE messages SET gmail_takeout_key = ?, gmail_folder_roles = '{}', classify_state = 'classified',
          disposition = 'keep', keep_reason = 'archived' WHERE id = ?
      `, [archive.key, row.id]);
      await attachTakeoutLabels(client, userId, row.id, archive);
      return row.id;
    });
    return rowId ? { rowId, userId, parsed, filterActions: [], isInboxLive: false } : null;
  }

  const rowId = await withTransaction(async (client) => {
    await storeOriginal(client);
    const [row] = await clientQuery<{ id: number }>(client, insertMessage + ' RETURNING id', messageParams);
    if (!row) return 0;
    await clientQuery(client, insertFts, [row.id, ...ftsParams]);
    await args.onStored?.(client, row.id);
    return row.id;
  });
  if (!rowId) return null; // concurrent sync already inserted this uid

  // disposable addresses (F-25): link the row; paused/disposed mail leaves the Inbox quietly
  let disposableQuiet = false;
  if (mailbox.role === 'inbox' && !args.ignoreDisposable) {
    const disp = await applyOnIngest({
      userId, accountId: args.accountId, rowId, mailboxId: args.mailboxId, uid: args.uid, fromAddr: from.email, fromName: from.name,
      candidates: args.exactDisposableRecipient
        ? [args.deliveredTo ?? null]
        : [typeof deliveredTo === 'string' ? deliveredTo : null, ...to.map((a) => a.email), ...cc.map((a) => a.email)],
      isInbox: args.isLive,
    }).catch((err) => { console.error('[disposable] ingest hook failed:', err?.message ?? err); return null; });
    disposableQuiet = !!disp?.quiet;
  }

  const isInboxLive = args.isLive && mailbox.role === 'inbox' && !disposableQuiet;
  let filterActions: IngestResult['filterActions'] = [];
  if (isInboxLive) {
    const fmsg: FilterableMessage = {
      from: `${from.name} <${from.email}>`,
      to: to.map((a) => `${a.name} <${a.email}>`).join(', '),
      cc: cc.map((a) => `${a.name} <${a.email}>`).join(', '),
      subject: parsed.subject ?? '',
      body: bodyText,
      hasAttachment,
      accountEmail: account.email,
    };
    const matched = matchingFilters(fmsg, await loadFilters(userId));
    filterActions = matched.flatMap((filter) => filter.actions);
    await applyLocalFilterActions(rowId, filterActions);
    await queueIntegrationActions(userId, rowId, filterActions).catch((err) => console.error('[connectors] rule action failed:', err?.message ?? err));  // never blocks ingest
    if (matched.length) await plog(userId, 'filter', `Matched ${matched.map((filter) => filter.name).join(', ')}`, { emailId: rowId })
      .catch((error) => console.error('[filters] activity could not be saved:', error?.message ?? error));
  }

  if (mailbox.role === 'inbox') {   // T6.3: newsletter detection; chosen senders skip the Inbox view (never VIP / snoozed mail)
    const det = detectNewsletter(rawHeaders(args.raw), from.email);
    // Transactional codes can share delivery headers with marketing mail.
    if (det.isNewsletter && !messageCode(parsed)) await newsletterOnIngest(userId, rowId, det, readMinutes(bodyText), { live: isInboxLive }).catch((err) => console.error('[newsletters] ingest hook failed:', err?.message ?? err));
  }
  if (isInboxLive) {   // T8.3: round-robin assignment of a NEW live thread on a shared mailbox (never backfill, never replies)
    await import('./team.ts').then(async (m) => {
      if (!(await m.threadHasOthers(args.accountId, threadId, rowId))) await m.assignOnArrival(args.accountId, threadId, parsed.subject ?? '', rowId);
    }).catch((err) => console.error('[team] round robin failed:', err?.message ?? err));
  }
  if (isInboxLive) await import('../leads/leads.ts').then((m) => m.captureLead(userId, rowId, parsed)).catch((err) => console.error('[leads] capture failed:', err?.message ?? err));   // lazy import: leads → store → sync → ingest would be a cycle; never blocks ingest
  if (hasAttachment) await queueAttachmentIndex(userId, rowId).catch((err) => console.error('[attachments] queue failed:', err?.message ?? err));   // text extraction runs as a job; never blocks ingest
  await ingestInvites(userId, args.accountId, rowId, parsed);
  await assessAndStore(userId, rowId, parsed, mailbox.role).catch((err) => console.error('[risk] assess failed:', err?.message ?? err));  // never breaks ingest
  if (isInboxLive) await recordBounce(userId, parsed).catch((err) => console.error('[dsn] bounce handling failed:', err?.message ?? err));
  if (mailbox.role === 'sent') await import('../leads/leads.ts').then((m) => m.markLeadReplies(userId, [...to, ...cc].map((a) => a.email), date)).catch((err) => console.error('[leads] reply stamp failed:', err?.message ?? err));
  if (mailbox.role === 'sent') await resolvePendingFollowup(userId, rowId, messageId, threadId).catch(() => {});
  await bumpState();
  return { rowId, userId, parsed, filterActions, isInboxLive };
}

/** T5.2: send_to_webhook / send_to_dms / send_to_bizbooks / create_task rule actions → one queued delivery each (deduped). */
async function queueIntegrationActions(userId: number, rowId: number, actions: { type: string; value?: string }[]): Promise<void> {
  const seen = new Set<string>();
  for (const a of actions) {
    const kind = a.type === 'send_to_webhook' ? 'webhook' : a.type === 'send_to_dms' ? 'dms' : a.type === 'send_to_bizbooks' ? 'bizbooks' : a.type === 'create_task' ? 'tasks' : null;
    if (!kind) continue;
    const key = `${kind}:${a.value ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const { queueConnectorSend } = await import('../integrations/webhooks.ts');   // lazy: avoids an import cycle
    await queueConnectorSend(userId, kind, rowId, Number(a.value) || undefined);
  }
}

/** Apply label/flag filter actions: local DB write + IMAP flag propagation. Moves are handled by the caller. */
export async function applyLocalFilterActions(rowId: number, actions: { type: string; value?: string }[]): Promise<void> {
  const row = await one<{ account_id: number; mailbox_id: number; uid: number }>(
    'SELECT account_id, mailbox_id, uid FROM messages WHERE id = ?', [rowId]);
  if (!row) return;
  const imapAdd: string[] = [];
  for (const a of actions) {
    if (a.type === 'label' && a.value) {
      await run('INSERT INTO message_labels(message_id, label_id) VALUES (?, ?) ON CONFLICT DO NOTHING', [rowId, Number(a.value)]);
    } else if (a.type === 'markRead') {
      await run('UPDATE messages SET unread = false WHERE id = ?', [rowId]);
      imapAdd.push('\\Seen');
    } else if (a.type === 'star') {
      await run('UPDATE messages SET flagged = true WHERE id = ?', [rowId]);
      imapAdd.push('\\Flagged');
    }
  }
  if (imapAdd.length > 0 && row.uid > 0) {
    await enqueueImapFlagOp(row.account_id, { mailboxId: row.mailbox_id, uid: row.uid, add: imapAdd, remove: [] });
  }
}

// injected by imap/sync.ts to avoid a circular import at module load
let enqueueImapFlagOp: (accountId: number, payload: unknown) => Promise<void> = async () => {};
export function setFlagOpEnqueuer(fn: (accountId: number, payload: unknown) => Promise<void>): void {
  enqueueImapFlagOp = fn;
}

export async function deleteMessageRow(rowId: number): Promise<void> {
  await run("DELETE FROM email_vectors WHERE message_id = ? AND source = 'local'", [rowId]); // FK dropped in migration 4
  await run('DELETE FROM messages WHERE id = ?', [rowId]); // message_fts + labels cascade
}


export async function attachTakeoutLabels(client: PoolClient, userId: number, messageId: number, { labels, roles }: { labels: string[]; roles: string[] }): Promise<void> {
  if (labels.length) {
    await clientQuery(client, `
      INSERT INTO labels(user_id, name)
      SELECT ?, name FROM unnest(?::text[]) AS name ORDER BY name
      ON CONFLICT (user_id, name) DO NOTHING
    `, [userId, labels]);
    await clientQuery(client, `
      INSERT INTO message_labels(message_id, label_id)
      SELECT ?, id FROM labels WHERE user_id = ? AND name = ANY(?)
      ON CONFLICT DO NOTHING
    `, [messageId, userId, labels]);
  }
  await clientQuery(client, `
    UPDATE messages m SET gmail_folder_roles = CASE
      WHEN cardinality(m.gmail_folder_roles) = 0 AND cardinality(?::text[]) = 0 THEN ARRAY['archive']
      ELSE m.gmail_folder_roles || ARRAY(
        SELECT role FROM unnest(?::text[]) AS role WHERE role <> ALL(m.gmail_folder_roles)
      ) END
    WHERE m.id = ? AND m.gmail_folder_roles IS NOT NULL
  `, [roles, roles, messageId]);
}
