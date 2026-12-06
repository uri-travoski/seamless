import type { PoolClient } from 'pg';
import { clientQuery, q } from '../db.ts';

interface Message {
  id: number;
  account_id: number;
  user_id: number;
  thread_id: string;
  mailbox_id: number;
}

export async function recordAssignmentActivity(tx: PoolClient, accountId: number, threadId: string,
  actorId: number | null, assigneeId: number | null, status: string, now: number) {
  const [assignee] = assigneeId === null ? [] : await clientQuery<{ name: string; email: string }>(
    tx, 'SELECT name, email FROM users WHERE id = ?', [assigneeId]);
  const summary = assignee ? `Assigned to ${assignee.name || assignee.email} · ${status}` : `Unassigned · ${status}`;
  await clientQuery(tx, `
    INSERT INTO message_activity(account_id, thread_id, kind, actor_id, summary, created_at)
    VALUES (?,?,'assignment',?,?,?)
  `, [accountId, threadId, actorId, summary, now]);
}

export async function readMessageActivity(message: Message, userId: number, allowUndo: boolean) {
  const items = await q<{ key: string; kind: string; summary: string; actor: string | null; at: number; undo_id: number | null }>(`
    SELECT * FROM (
      SELECT 'event-' || e.id AS key, e.kind, e.summary, NULLIF(u.name, '') AS actor, e.created_at AS at,
        CASE WHEN ? AND e.kind = 'move' AND e.to_mailbox_id = ? AND e.from_mailbox_id IS NOT NULL
          AND EXISTS (SELECT 1 FROM mailboxes b WHERE b.id = e.from_mailbox_id AND b.account_id = e.account_id)
          AND e.id = (SELECT MAX(x.id) FROM message_activity x WHERE x.message_id = ? AND x.kind = 'move')
          THEN e.id ELSE NULL END AS undo_id
      FROM message_activity e LEFT JOIN users u ON e.actor_id = u.id
      WHERE e.account_id = ? AND (e.message_id = ? OR (e.message_id IS NULL AND e.thread_id = ?))
      UNION ALL
      SELECT 'log-' || id, kind, message, NULL, created_at, NULL
        FROM processing_logs WHERE email_id = ? AND user_id = ? AND kind IN ('filter', 'retention', 'safe_delete')
      UNION ALL
      SELECT 'decision-' || id, CASE WHEN tier IN ('rule','note','user') THEN tier ELSE 'ai' END,
        COALESCE(NULLIF(reason, ''), 'Classification recorded'), NULL, created_at, NULL
      FROM ai_decisions WHERE email_id = ? AND user_id = ? AND tier <> 'user'
    ) history ORDER BY at DESC, key DESC LIMIT 100
  `, [allowUndo, message.mailbox_id, message.id, message.account_id, message.id, message.thread_id,
    message.id, userId, message.id, userId]);
  return items.map(({ undo_id, ...item }) => ({ ...item, undoId: undo_id }));
}
