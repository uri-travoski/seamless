import { createReadStream } from 'node:fs';
import type { Readable } from 'node:stream';
import crc32 from 'crc-32';
import { openPromise } from 'yauzl';
import { bumpState, one, withTransaction } from '../db.ts';
import { sha256 } from '../crypto.ts';
import { attachTakeoutLabels, ingestMessage } from '../mail/ingest.ts';
import { ensureLocalMailboxes, nextLocalUid } from '../mail/localbox.ts';

const MAX_MESSAGE_BYTES = 128 * 1024 ** 2;
const MAX_MBOX_BYTES = 256 * 1024 ** 3;

async function* lines(stream: Readable): AsyncGenerator<Buffer> {
  let parts: Buffer[] = [];
  let size = 0;
  for await (const chunk of stream as AsyncIterable<Buffer>) {
    let start = 0;
    while (start < chunk.length) {
      const lf = chunk.indexOf(10, start);
      const end = lf < 0 ? chunk.length : lf + 1;
      parts.push(chunk.subarray(start, end));
      size += end - start;
      if (size > MAX_MESSAGE_BYTES) throw new Error('An MBOX line exceeds 128 MiB.');
      if (lf >= 0) {
        yield parts.length === 1 ? parts[0] : Buffer.concat(parts, size);
        parts = [];
        size = 0;
      }
      start = end;
    }
  }
  if (size) yield Buffer.concat(parts, size);
}

export async function* readMbox(stream: Readable): AsyncGenerator<{ raw: Buffer; date: Date | null }> {
  let envelope: string | undefined;
  let blocks: Buffer[] = [];
  let parts: Buffer[] = [];
  let size = 0;
  let headerEnded = false;
  let endsWithSeparator = false;
  const message = () => {
    // MBOX adds a blank separator line. Retain the RFC 822 message's own final newline.
    if (endsWithSeparator) parts.pop();
    const time = Date.parse(envelope ?? '');
    return { raw: Buffer.concat([...blocks, ...parts]), date: Number.isFinite(time) ? new Date(time) : null };
  };
  for await (const line of lines(stream)) {
    const prefix = line.subarray(0, 256).toString('latin1');
    const separator = /^From \S+ ((?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) [^\r\n]+)/.exec(prefix);
    if (separator) {
      if (envelope !== undefined) yield message();
      envelope = separator[1];
      blocks = [];
      parts = [];
      size = 0;
      headerEnded = false;
      endsWithSeparator = false;
      continue;
    }
    if (envelope === undefined) throw new Error('The file does not start with an MBOX message separator.');
    if (!parts.length && /^\s*$/.test(prefix)) throw new Error('An MBOX message is missing its headers.');
    const blank = prefix === '\n' || prefix === '\r\n';
    endsWithSeparator = headerEnded && blank;
    headerEnded ||= blank;
    const content = /^>+From /.test(prefix) ? line.subarray(1) : line;
    size += content.length;
    if (size > MAX_MESSAGE_BYTES) throw new Error('An MBOX message exceeds 128 MiB.');
    // Compact the line views while retaining the last line for separator handling.
    if (parts.length === 4096) {
      blocks.push(Buffer.concat(parts));
      parts = [];
    }
    parts.push(content);
  }
  if (envelope !== undefined) yield message();
}

export function takeoutMetadata(raw: Buffer) {
  const headerEnd = /\r?\n\r?\n/.exec(raw.subarray(0, 1024 * 1024).toString('latin1'));
  if (!headerEnd || !/^[!-9;-~]+:/.test(raw.toString('latin1', 0, Math.min(256, raw.length)))) {
    throw new Error('An MBOX message has invalid email headers.');
  }
  const header = raw.toString('latin1', 0, headerEnd.index);
  const labelHeader = /^X-Gmail-Labels:[^\r\n]*(?:\r?\n[ \t][^\r\n]*)*/gim;
  const labels = new Set<string>();
  for (const field of header.matchAll(labelHeader)) {
    const value = Buffer.from(field[0].slice('X-Gmail-Labels:'.length), 'latin1').toString('utf8').replace(/\r?\n[ \t]+/g, ' ');
    for (const match of value.matchAll(/(?:^|,)\s*(?:"((?:[^"]|"")*)"|([^,]*))/g)) {
      const name = (match[1]?.replace(/""/g, '"') ?? match[2]).trim();
      if (name && !name.includes('\0')) labels.add(name);
    }
  }
  const system = new Set([...labels].map((name) => name.toLowerCase()));
  const role = system.has('trash') || system.has('deleted') || system.has('bin') ? 'trash'
    : system.has('spam') ? 'junk'
    : system.has('draft') || system.has('drafts') ? 'drafts'
    : system.has('inbox') ? 'inbox'
    : system.has('sent') ? 'sent' : 'archive';
  const flags = new Set<string>();
  if (!system.has('unread')) flags.add('\\Seen');
  if (system.has('starred')) flags.add('\\Flagged');
  if (system.has('draft') || system.has('drafts')) flags.add('\\Draft');
  const gmailId = /^X-GM-MSGID:[ \t]*(\d+)[ \t]*$/im.exec(header)?.[1];
  const canonicalHeader = header.replace(labelHeader, '').split(/\r?\n/).filter(Boolean).join('\n');
  const key = gmailId ? `gmail:${gmailId}` : sha256(Buffer.concat([
    Buffer.from(canonicalHeader + '\n\n', 'latin1'), raw.subarray(headerEnd.index + headerEnd[0].length),
  ]));
  return { role, flags, labels: [...labels], key };
}

export async function* takeoutMboxes(file: string, zipFile: boolean): AsyncGenerator<Readable> {
  if (!zipFile) {
    yield createReadStream(file);
    return;
  }
  const zip = await openPromise(file, { lazyEntries: true, autoClose: false });
  let totalBytes = 0;
  let found = false;
  try {
    for await (const entry of zip.eachEntry()) {
      if (!entry.fileName.toLowerCase().endsWith('.mbox')) continue;
      found = true;
      totalBytes += entry.uncompressedSize;
      if (totalBytes > MAX_MBOX_BYTES) throw new Error('The ZIP contains more than 256 GiB of MBOX data.');
      // Validate the entry before importing it so a corrupt ZIP cannot leave corrupted messages in the archive.
      const check = await zip.openReadStreamPromise(entry);
      let checksum = 0;
      for await (const chunk of check as AsyncIterable<Buffer>) checksum = crc32.buf(chunk, checksum);
      if ((checksum >>> 0) !== entry.crc32) throw new Error('An MBOX entry in the ZIP failed its checksum.');
      const stream = await zip.openReadStreamPromise(entry);
      try { yield stream; } finally { stream.destroy(); }
    }
    if (!found) throw new Error('No .mbox files found in the ZIP. Select the Gmail portion of your Takeout export.');
  } finally {
    zip.close();
  }
}

export interface TakeoutProgress { accountId: number | null; imported: number; duplicates: number }

export async function importGmailTakeout(userId: number, name: string, email: string, file: string, zip: boolean, progress: TakeoutProgress): Promise<void> {
  const mailboxes = new Map<string, number>();
  try {
    for await (const stream of takeoutMboxes(file, zip)) {
      try {
        for await (const { raw, date } of readMbox(stream)) {
          const meta = takeoutMetadata(raw);
          if (progress.accountId === null) {
            const account = await one<{ id: number }>(`
              INSERT INTO accounts(user_id, name, email, imap_host, imap_port, imap_user, imap_pass_enc,
                smtp_host, smtp_port, smtp_user, smtp_pass_enc, sent_copy, enabled, inbound_kind, archived, gmail_takeout, created_at)
              VALUES (?, ?, ?, '', 0, '', '', '', 0, '', '', false, false, 'none', true, true, ?)
              ON CONFLICT (user_id, lower(email), name) WHERE gmail_takeout DO UPDATE SET name = EXCLUDED.name
              RETURNING id
            `, [userId, name, email, Date.now()]);
            progress.accountId = account!.id;
            await ensureLocalMailboxes(account!.id);
          }
          const accountId = progress.accountId;
          const existing = await one<{ id: number }>(
            'SELECT id FROM messages WHERE account_id = ? AND gmail_takeout_key = ?', [accountId, meta.key]);
          if (existing) {
            await withTransaction((client) => attachTakeoutLabels(client, userId, existing.id, meta.labels));
            progress.duplicates++;
            continue;
          }
          let mailboxId = mailboxes.get(meta.role);
          if (!mailboxId) {
            const mailbox = await one<{ id: number }>(
              'SELECT id FROM mailboxes WHERE account_id = ? AND role = ?', [accountId, meta.role]);
            if (!mailbox) throw new Error('The destination mailbox was removed.');
            mailboxId = mailbox.id;
            mailboxes.set(meta.role, mailboxId);
          }
          const result = await ingestMessage({
            accountId, mailboxId, uid: await nextLocalUid(mailboxId), raw,
            internalDate: date, flags: meta.flags, isLive: false, gmailTakeout: meta,
          });
          if (!result) throw new Error('Could not save the message in the destination mailbox.');
          progress.imported++;
        }
      } finally {
        stream.destroy();
      }
    }
    if (progress.imported + progress.duplicates === 0) throw new Error('The MBOX contains no messages.');
  } finally {
    if (progress.accountId !== null) await bumpState();
  }
}
