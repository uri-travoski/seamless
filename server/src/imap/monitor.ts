import type { ImapFlow } from 'imapflow';
import { clientQuery, one, q, run, withTransaction } from '../db.ts';
import { MONITOR_MEMBER_SQL } from '../mail/categories.ts';
import { deleteBlob } from '../s3.ts';
import { waitIfPaused } from '../storage/pause.ts';

export const MONITOR_INITIAL = 50;
export const MONITOR_RETAIN = 100;
export const MONITOR_CLEANUP_INTERVAL = 15 * 60_000;

export async function isMonitored(accountId: number): Promise<boolean> {
  return !!(await one(`SELECT 1 FROM accounts a WHERE id = ? AND ${MONITOR_MEMBER_SQL}`, [accountId]));
}

export interface MonitorCursor {
  monitor_baseline_uid: number | null;
  monitor_next_uid: number | null;
}

/** UIDNEXT can be stale on an already-selected IDLE connection. Read the newest sequence as well. */
export async function monitorSnapshot(client: ImapFlow, exists: number, uidNext: number): Promise<number> {
  const latest = exists ? await client.fetchOne(String(exists), { uid: true }) : false;
  if (latest) return Math.max(uidNext || 1, latest.uid + 1);
  if (exists && !uidNext) throw new Error('Could not determine the newest IMAP UID.');
  return uidNext || 1;
}

export async function evictMonitorRows(accountId: number, mailboxId: number, ids: number[]): Promise<boolean> {
  if (!ids.length) return false;
  return withTransaction(async (tx) => {
    // The UID and origin predicates exclude local-only rows and moves that have not reached IMAP.
    const rows = await clientQuery<{ id: number; s3_key: string | null }>(tx, `
      DELETE FROM messages WHERE mailbox_id = ? AND id = ANY(?::int[]) AND uid > 0 AND origin_state = 'present'
      RETURNING id, s3_key
    `, [mailboxId, ids]);
    await clientQuery(tx, "DELETE FROM email_vectors WHERE message_id = ANY(?::int[]) AND source = 'local'", [rows.map((row) => row.id)]);
    const keys = rows.flatMap((row) => row.s3_key ? [row.s3_key] : []);
    await clientQuery(tx, `
      INSERT INTO monitor_blob_cleanup (account_id, s3_key)
      SELECT ?, unnest(?::text[]) ON CONFLICT DO NOTHING
    `, [accountId, keys]);
    return rows.length > 0;
  });
}

/** Blob keys are shared by identical originals, including across folders and during pending APPENDs. */
export async function sweepMonitorBlobs(accountId: number): Promise<void> {
  await waitIfPaused();
  const keys = await q<{ s3_key: string }>(
    'SELECT s3_key FROM monitor_blob_cleanup WHERE account_id = ? ORDER BY s3_key LIMIT 250', [accountId]);
  for (const { s3_key: key } of keys) {
    await withTransaction(async (tx) => {
      await clientQuery(tx, 'SELECT pg_advisory_xact_lock(hashtextextended(?, 0))', [key]);
      const [used] = await clientQuery(tx, `
        SELECT 1 FROM messages WHERE account_id = ? AND s3_key = ?
        UNION ALL SELECT 1 FROM scheduled_sends WHERE s3_key = ?
        UNION ALL SELECT 1 FROM quarantined_mail WHERE s3_key = ?
        UNION ALL SELECT 1 FROM mail_archive_items WHERE s3_key = ?
        LIMIT 1
      `, [accountId, key, key, key, key]);
      if (!used) {
        const [pending] = await clientQuery(tx, "SELECT 1 FROM op_queue WHERE account_id = ? AND payload LIKE ? LIMIT 1", [accountId, `%${key}%`]);
        if (pending) return;
        await deleteBlob(key);
      }
      await clientQuery(tx, 'DELETE FROM monitor_blob_cleanup WHERE account_id = ? AND s3_key = ?', [accountId, key]);
    });
  }
}

export async function resetMonitorCursor(accountId: number): Promise<void> {
  await run(`
    UPDATE mailboxes SET monitor_baseline_uid = NULL, monitor_next_uid = NULL
    WHERE account_id = ? AND monitor_baseline_uid IS NOT NULL
  `, [accountId]);
}

/** Give new deliveries a full cleanup interval before they can leave the live list. */
export async function trimMonitorCache(accountId: number, now = Date.now()): Promise<boolean> {
  const account = await one(`
    SELECT 1 FROM accounts a WHERE id = ? AND monitor_cleanup_at <= ? AND ${MONITOR_MEMBER_SQL}
  `, [accountId, now - MONITOR_CLEANUP_INTERVAL]);
  if (!account) return false;
  const excess = await q<{ id: number; mailbox_id: number }>(`
    SELECT id, mailbox_id FROM (
      SELECT id, mailbox_id, created_at FROM messages
      WHERE account_id = ? AND uid > 0 AND origin_state = 'present'
      ORDER BY COALESCE(sort_date, date) DESC, uid DESC, id DESC OFFSET ?
    ) excess WHERE created_at <= ?
  `, [accountId, MONITOR_RETAIN, now - MONITOR_CLEANUP_INTERVAL]);
  const byFolder = new Map<number, number[]>();
  for (const row of excess) {
    const ids = byFolder.get(row.mailbox_id) ?? [];
    ids.push(row.id);
    byFolder.set(row.mailbox_id, ids);
  }
  let changed = false;
  for (const [mailboxId, ids] of byFolder) {
    changed = await evictMonitorRows(accountId, mailboxId, ids) || changed;
  }
  await run('UPDATE accounts SET monitor_cleanup_at = ? WHERE id = ?', [now, accountId]);
  return changed;
}
