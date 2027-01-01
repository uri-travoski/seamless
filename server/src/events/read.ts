import type { PoolClient } from 'pg';
import { run, clientQuery, onCommit } from '../db.ts';
import { broadcast } from '../ws.ts';

export const FILTER_PREFIX = 'Filter applied · ';

export async function readMessageNotifications(userId: number, messageIds: number | number[], filterMoveTx?: PoolClient): Promise<boolean> {
  const ids = (Array.isArray(messageIds) ? messageIds : [messageIds]).map(String);
  if (!ids.length) return false;
  const links = ids.flatMap((id) => [`/mail/msg/m${id}`, `/mail/msg/m${id}/opens`]);
  const sql = `
    UPDATE notifications n SET read_at = COALESCE(n.read_at, ?)
      ${filterMoveTx ? ', body = CASE WHEN starts_with(body, ?::text) THEN body ELSE ?::text || body END' : ''}
    WHERE n.user_id = ? ${filterMoveTx ? '' : 'AND n.read_at IS NULL'}
      AND n.type IN ('mail.received', 'disposable.received', 'mail.opened', 'snooze.woke', 'view.match')
      AND (n.link = ANY(?::text[]) OR EXISTS (
        SELECT 1 FROM events e WHERE e.id = n.event_id AND e.user_id = n.user_id
          AND e.subject_type = 'message' AND e.subject_id = ANY(?::text[])
      ))
  `;
  const args = [Date.now(), ...(filterMoveTx ? [FILTER_PREFIX, FILTER_PREFIX] : []), userId, links, [...ids, ...ids.map((id) => `m${id}`)]];
  if (filterMoveTx) {
    const rows = await clientQuery(filterMoveTx, sql + ' RETURNING id', args);
    if (rows.length) onCommit(filterMoveTx, async () => { broadcast({ type: 'notifications' }, userId); });
    return rows.length > 0;
  }
  const updated = await run(sql, args);
  if (updated) broadcast({ type: 'notifications' }, userId);
  return updated > 0;
}
