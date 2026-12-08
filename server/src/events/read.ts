import { run } from '../db.ts';
import { broadcast } from '../ws.ts';

/** Use the stored links so older notifications still match after their event rows expire. */
export async function readMessageNotifications(userId: number, messageId: number): Promise<boolean> {
  const link = `/mail/msg/m${messageId}`;
  const updated = await run(`
    UPDATE notifications SET read_at = ?
    WHERE user_id = ? AND read_at IS NULL
      AND type IN ('mail.received', 'disposable.received', 'mail.opened', 'mail.viewed')
      AND link IN (?, ?)`, [Date.now(), userId, link, `${link}/opens`]);
  if (updated) broadcast({ type: 'notifications' }, userId);
  return updated > 0;
}
