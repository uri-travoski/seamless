import { q, run } from '../db.ts';
import { MONITOR_MEMBER_SQL } from '../mail/categories.ts';
import { isViewing } from '../mode.ts';

export async function recordFolderCoverage(accountId: number, path: string, reported: number | null, saved: number | null, error = '') {
  await run(`
    INSERT INTO imap_folder_coverage(account_id, path, reported, saved, last_error, checked_at)
    VALUES (?,?,?,?,?,?)
    ON CONFLICT(account_id,path) DO UPDATE SET reported=EXCLUDED.reported, saved=EXCLUDED.saved,
      last_error=EXCLUDED.last_error, checked_at=EXCLUDED.checked_at
  `, [accountId, path, reported, saved, error, Date.now()]);
}

export async function archiveCoverage(userId: number) {
  return q<{ account_id: number; email: string; path: string; reported: number | null; saved: number | null; last_error: string; checked_at: number; monitored: boolean }>(`
    SELECT f.account_id, a.email, f.path, f.reported, f.saved, f.last_error, f.checked_at,
           (a.inbound_kind = 'imap' AND NOT a.catchall AND ${MONITOR_MEMBER_SQL}) AS monitored
    FROM imap_folder_coverage f JOIN accounts a ON a.id = f.account_id
    WHERE a.user_id = ? AND a.enabled AND (? = false OR a.inbound_kind = 'imap_backup')
    ORDER BY a.email, f.path
  `, [userId, isViewing()]);
}
