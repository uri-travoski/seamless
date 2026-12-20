import { run } from '../db.ts';
import { broadcast } from '../ws.ts';

export async function readMessageNotifications(userId: number, messageIds: number | number[]): Promise<boolean> {
  const ids = (Array.isArray(messageIds) ? messageIds : [messageIds]).map(String);
  if (!ids.length) return false;
  const links = ids.flatMap((id) => [`/mail/msg/m${id}`, `/mail/msg/m${id}/opens`]);
  const updated = await run(`
    UPDATE notifications n SET read_at = ?
    WHERE n.user_id = ? AND n.read_at IS NULL
      AND n.type IN ('mail.received', 'disposable.received', 'mail.opened', 'snooze.woke', 'view.match')
      AND (n.link = ANY(?::text[]) OR EXISTS (
        SELECT 1 FROM events e WHERE e.id = n.event_id AND e.user_id = n.user_id
          AND e.subject_type = 'message' AND e.subject_id = ANY(?::text[])
      ))
  `, [Date.now(), userId, links, [...ids, ...ids.map((id) => `m${id}`)]]);
  if (updated) broadcast({ type: 'notifications' }, userId);
  return updated > 0;
}
