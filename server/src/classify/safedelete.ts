import type { ImapFlow } from 'imapflow';
import { isViewing } from '../mode.ts';
import { q, one, run, bumpState, withTransaction, clientQuery } from '../db.ts';
import { sha256 } from '../crypto.ts';
import { backupSharesMailBucket, backupStore, getBlob } from '../s3.ts';
import { readKeysFile } from '../backup/mirror.ts';
import { listBackupsForUi } from '../backup/schedule.ts';
import { enqueueOp, syncManager, type AccountRow } from '../imap/sync.ts';
import { plog } from './settings.ts';
import { MONITOR_MEMBER_SQL } from '../mail/categories.ts';

const TICK_MS = 60 * 60 * 1000; // hourly
const BATCH = 200;

export const SAFE_DELETE_ALL = 'expunge_all';

export const SAFE_DELETE_ACCOUNTS = `a.inbound_kind = 'imap' AND NOT a.catchall AND NOT a.archived AND NOT (${MONITOR_MEMBER_SQL})`;

export interface SafeDeleteStats { removed: number; queued: number; failedVerify: number }

type Candidate = { id: number; uid: number; mailbox_id: number; uidvalidity: number; subject: string; s3_key: string; user_id: number };

function candidateFilter(allFolders: boolean) {
  return `FROM messages m JOIN mailboxes mb ON mb.id = m.mailbox_id
    WHERE m.account_id = ? AND m.uid > 0 AND m.s3_key IS NOT NULL AND m.date <= ?
      AND ${allFolders
        ? "m.origin_state IN ('present','safe_delete_pending') AND mb.uidvalidity > 0"
        : "m.origin_state = 'present' AND m.classify_state IN ('classified','needs_review') AND (mb.role IS NULL OR mb.role IN ('inbox','archive'))"}`;
}

async function queueAllFolderDelete(accountId: number, candidate: Candidate): Promise<boolean> {
  return withTransaction(async (tx) => {
    const [current] = await clientQuery(tx, `
      SELECT id FROM messages WHERE id = ? AND mailbox_id = ? AND uid = ?
        AND s3_key = ? AND origin_state IN ('present','safe_delete_pending') FOR UPDATE
    `, [candidate.id, candidate.mailbox_id, candidate.uid, candidate.s3_key]);
    if (!current) return false;
    const [queued] = await clientQuery(tx, `
      SELECT id FROM op_queue WHERE account_id = ? AND op = 'safeDelete'
        AND payload::jsonb ->> 'id' = ?
    `, [accountId, String(candidate.id)]);
    if (queued) return false;
    await enqueueOp(accountId, 'safeDelete', {
      id: candidate.id, mailboxId: candidate.mailbox_id, uid: candidate.uid, uidValidity: candidate.uidvalidity,
    }, tx);
    return true;
  });
}

/** The gate: the blob must exist and hash to the digest embedded in its S3 key. */
export async function verifyBlob(s3Key: string): Promise<boolean> {
  const m = s3Key.match(/([a-f0-9]{64})\.eml$/);
  if (!m) return false;
  try {
    const raw = await getBlob(s3Key);
    return sha256(raw) === m[1];
  } catch {
    return false;
  }
}

interface ProviderDelete {
  id: number;
  mailboxId: number;
  uid: number;
  uidValidity: number;
}

export async function removeVerifiedProviderCopy(client: ImapFlow, accountId: number, job: ProviderDelete, catchAllFolder = false): Promise<void> {
  if (isViewing()) return;
  const load = () => one<{ path: string; role: string | null; s3_key: string; user_id: number; subject: string }>(`
    SELECT mb.path, mb.role, m.s3_key, m.user_id, m.subject FROM messages m
    JOIN mailboxes mb ON mb.id = m.mailbox_id
    JOIN accounts a ON a.id = m.account_id
    JOIN users u ON u.id = a.user_id
    WHERE m.id = ? AND m.mailbox_id = ? AND m.uid = ? AND mb.uidvalidity = ?
      AND a.id = ? AND a.enabled AND a.safe_delete_enabled AND a.safe_delete_mode = ?
      AND NOT u.disabled AND ${catchAllFolder
        ? "a.catchall AND a.inbound_kind = 'imap' AND NOT a.archived AND mb.role IS DISTINCT FROM 'inbox'"
        : SAFE_DELETE_ACCOUNTS}
      AND m.origin_state IN ('present','safe_delete_pending')
      AND m.date <= ?::bigint - a.safe_delete_grace_days::bigint * 86400000
  `, [job.id, job.mailboxId, job.uid, job.uidValidity, accountId, SAFE_DELETE_ALL, Date.now()]);
  const row = await load();
  if (!row?.s3_key) return;
  if (!client.capabilities.has('UIDPLUS')) throw new Error('Provider does not support targeted IMAP expunge (UIDPLUS).');
  const gmailMove = client.capabilities.has('X-GM-EXT-1') && row.role !== 'trash';
  const trashPath = gmailMove
    ? (await client.list()).find((folder) => folder.specialUse === '\\Trash' && !folder.flags.has('\\Noselect'))?.path
    : undefined;
  if (gmailMove && (!trashPath || !client.capabilities.has('MOVE'))) {
    throw new Error('Gmail cleanup requires an accessible Trash folder and IMAP MOVE.');
  }

  const uid = String(job.uid);
  const lock = await client.getMailboxLock(row.path);
  try {
    if (!client.mailbox || String(client.mailbox.uidValidity) !== String(job.uidValidity)) return;
    const original = await client.fetchOne(uid, { source: true }, { uid: true });
    if (!original) return;  // Folder reconciliation preserves a previously attempted removal.
    if (!original.source || !row.s3_key.endsWith('/' + sha256(original.source) + '.eml') || !(await verifyBlob(row.s3_key))) {
      throw new Error('Provider message and verified Seamless copy do not match.');
    }
    const current = await load();
    if (current?.s3_key !== row.s3_key) return;
    // Protect the local copy before IMAP, including a disconnect after the server accepts the command.
    const claimed = await run(`
      UPDATE messages SET origin_state = 'safe_delete_pending'
      WHERE id = ? AND mailbox_id = ? AND uid = ? AND s3_key = ?
        AND origin_state IN ('present','safe_delete_pending')
    `, [job.id, job.mailboxId, job.uid, row.s3_key]);
    if (!claimed) return;
    if (gmailMove) {
      // Gmail MOVE to Trash can remove multiple IMAP label views of the same message at once.
      await run(`
        UPDATE messages SET origin_state = 'safe_delete_pending'
        WHERE account_id = ? AND s3_key = ? AND uid > 0 AND origin_state = 'present'
      `, [accountId, row.s3_key]);
      if (!(await client.messageMove(uid, trashPath!, { uid: true }))) throw new Error('Provider rejected move to Gmail Trash.');
    } else if (!(await client.messageDelete(uid, { uid: true }))) {
      throw new Error('Provider rejected targeted IMAP expunge.');
    }
    if (client.mailbox && client.mailbox.exists > 0 && await client.fetchOne(uid, { uid: true }, { uid: true })) {
      throw new Error('Provider still reports the message after cleanup.');
    }
    await run(`
      UPDATE messages SET origin_state = 'removed', origin_deleted_at = ?, uid = -id
      WHERE id = ? AND mailbox_id = ? AND uid = ? AND origin_state = 'safe_delete_pending'
    `, [Date.now(), job.id, job.mailboxId, job.uid]);
    await bumpState();
    await plog(row.user_id, 'safe_delete', gmailMove
      ? `Moved "${row.subject}" to Gmail Trash for permanent removal (verified Seamless copy kept)`
      : `Permanently removed provider copy of "${row.subject}" (verified Seamless copy kept)`, { emailId: job.id });
  } finally {
    lock.release();
  }
}

export async function sweepSafeDelete(now = Date.now(), userId?: number, accountId?: number): Promise<SafeDeleteStats> {
  const stats: SafeDeleteStats = { removed: 0, queued: 0, failedVerify: 0 };
  if (isViewing()) return stats;
  const accounts = await q<AccountRow>(`
    SELECT a.* FROM accounts a JOIN users u ON u.id = a.user_id
    WHERE a.enabled AND a.safe_delete_enabled AND NOT u.disabled AND ${SAFE_DELETE_ACCOUNTS}
      AND (?::integer IS NULL OR a.user_id = ?) AND (?::integer IS NULL OR a.id = ?)
  `, [userId ?? null, userId ?? null, accountId ?? null, accountId ?? null]);

  for (const acct of accounts) {
    const allFolders = acct.safe_delete_mode === SAFE_DELETE_ALL;
    const cutoff = now - acct.safe_delete_grace_days * 86_400_000;
    const filter = candidateFilter(allFolders);
    let latestId = 0;
    let changed = false;
    for (;;) {
      const candidates = await q<Candidate>(`
        SELECT m.id, m.uid, m.mailbox_id, mb.uidvalidity, m.subject, m.s3_key, m.user_id
        ${filter} AND m.id > ? ORDER BY m.id LIMIT ${BATCH}
      `, [acct.id, cutoff, latestId]);
      for (const c of candidates) {
        if (!(await verifyBlob(c.s3_key))) {
          stats.failedVerify++;
          await plog(c.user_id, 'safe_delete', `SKIPPED "${c.subject}" — archive copy failed verification`, { emailId: c.id, level: 'warn' });
          continue;
        }
        if (allFolders) {
          if (await queueAllFolderDelete(acct.id, c)) stats.queued++;
          continue;
        }
        const expunge = acct.safe_delete_mode === 'expunge';
        await enqueueOp(acct.id, expunge ? 'expunge' : 'move', {
          mailboxId: c.mailbox_id, uid: c.uid, ...(expunge ? {} : { targetRole: 'trash' }),
        });
        await run("UPDATE messages SET origin_state = 'removed', origin_deleted_at = ?, uid = ? WHERE id = ?", [now, -c.id, c.id]);
        stats.removed++;
        changed = true;
        await plog(c.user_id, 'safe_delete',
          `queued provider ${expunge ? 'expunge' : 'Trash move'} "${c.subject}" (verified archive copy kept)`, { emailId: c.id });
      }
      if (!allFolders || candidates.length < BATCH) break;
      latestId = candidates[candidates.length - 1].id;
    }
    if (allFolders) syncManager.kick(acct.id);
    if (changed) await bumpState();
  }
  return stats;
}

/** Preview counts messages that qualify for verification. */
export async function safeDeletePreview(userId: number, accountId: number, graceDays?: number, allFolders = false) {
  const acct = await one<AccountRow>(`SELECT a.* FROM accounts a WHERE a.id = ? AND a.user_id = ? AND ${SAFE_DELETE_ACCOUNTS}`, [accountId, userId]);
  if (!acct) return { count: 0, oldest: null, mirror: null };
  const cutoff = Date.now() - (graceDays ?? acct.safe_delete_grace_days) * 86_400_000;
  const candidates = candidateFilter(allFolders || acct.safe_delete_mode === SAFE_DELETE_ALL);
  const stats = await one<{ c: string; oldest: number | null }>(`SELECT COUNT(*) AS c, MIN(m.date) AS oldest ${candidates}`, [accountId, cutoff]);
  const count = Number(stats?.c ?? 0);
  let mirror: { count: number; createdAt: number } | null = null;
  if (count && !backupSharesMailBucket) {
    try {
      const [backup] = await listBackupsForUi();
      const keys = backup && await readKeysFile(backupStore, backup.key);
      if (keys) {
        const listed = new Set(keys);
        const rows = await q<{ s3_key: string }>(`SELECT m.s3_key ${candidates}`, [accountId, cutoff]);
        mirror = { count: rows.filter(({ s3_key }) => listed.has(s3_key)).length, createdAt: backup.createdAt };
      }
    } catch { /* Coverage is unavailable when backup storage cannot be read. */ }
  }
  return { count, oldest: stats?.oldest ? new Date(stats.oldest).toISOString() : null, mirror };
}

export function startSafeDelete(): void {
  const tick = () => {
    if (!isViewing()) void sweepSafeDelete().catch((error) => console.error('[safedelete]', error?.message ?? error));
  };
  setInterval(tick, TICK_MS);
  setTimeout(tick, 25_000);
}
