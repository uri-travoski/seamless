/**
 * Undo send (T2 F-17). The message is held as a job holding the whole ComposePayload; at release it
 * goes through the normal sendEmail(), so tracking, the Sent copy and events behave as before.
 * Uploaded attachments stay on disk until sendEmail removes them, so undo can hand them back.
 */
import { assertLive } from '../mode.ts';
import type { ComposePayload } from '@seamless/shared';
import { one, q } from '../db.ts';
import { getUserSetting } from '../classify/settings.ts';
import { registerJob, enqueueJob, wakeJobAt } from '../jobs/runner.ts';
import { validateLegacyFrom } from '../business/sending.ts';
import { sendEmail, actingUser } from './send.ts';
import { emitEvent } from '../events/emit.ts';
import { broadcast } from '../ws.ts';

export const UNDO_CHOICES = ['0', '5', '10', '20', '30', '45', '60'];

export async function getUndoSendSeconds(userId: number): Promise<number> {
  const value = await getUserSetting(userId, 'undo_send_seconds');
  return UNDO_CHOICES.includes(value) ? Number(value) : 10;
}

export type QueueResult =
  | { queued: false; sent: { trackingToken: string | null } }
  | { queued: true; jobId: number; releaseAt: number };

export async function queueSend(userId: number, payload: ComposePayload): Promise<QueueResult> {
  assertLive('sending mail');
  const secs = await getUndoSendSeconds(userId);
  if (!secs || payload.pgpPassphrase) return { queued: false, sent: await sendEmail(userId, payload) };

  // validate now so a bad message fails at once instead of 10 seconds later
  const senderUserId = await actingUser(userId, payload.accountId);
  await validateLegacyFrom(senderUserId, payload);
  if (![...payload.to, ...payload.cc, ...payload.bcc].some((a) => a.email?.trim())) throw new Error('Add at least one recipient');

  const releaseAt = Date.now() + secs * 1000;
  const jobId = await enqueueJob(userId, 'send.release', releaseAt, { payload, subject: payload.subject });
  wakeJobAt(jobId, releaseAt);
  return { queued: true, jobId, releaseAt };
}

registerJob('send.release', async (job) => {
  const payload = job.payload.payload as ComposePayload;
  try {
    await sendEmail(job.user_id!, payload);
  } catch (err: any) {
    // a half-sent message must not be retried automatically: report and stop
    await emitEvent(job.user_id!, 'send.failed', null, { subject: payload?.subject ?? '', accountId: payload?.accountId ?? null, error: err?.message ?? 'send failed' }).catch(() => {});
  }
  broadcast({ type: 'stateChange' }, job.user_id!);
});

/** Cancel a held message and hand its payload back; null when it is too late (or not yours). */
export async function undoSend(userId: number, jobId: number): Promise<ComposePayload | null> {
  if (!Number.isSafeInteger(jobId) || jobId < 1) return null;
  const row = await one<{ payload: { payload: ComposePayload } }>(`
    UPDATE jobs SET status = 'cancelled', finished_at = ?
    WHERE id = ? AND user_id = ? AND kind = 'send.release' AND status = 'pending'
      AND run_at > EXTRACT(EPOCH FROM clock_timestamp()) * 1000
    RETURNING payload
  `, [Date.now(), jobId, userId]);
  return row?.payload.payload ?? null;
}

/** Release the existing hold through the same job worker that handles its deadline. */
export async function releaseSendNow(userId: number, jobId: number): Promise<boolean> {
  assertLive('sending mail');
  if (!Number.isSafeInteger(jobId) || jobId < 1) return false;
  const releaseAt = Date.now();
  const row = await one<{ id: number }>(`
    UPDATE jobs SET run_at = LEAST(?, FLOOR(EXTRACT(EPOCH FROM clock_timestamp()) * 1000)::bigint - 1)
    WHERE id = ? AND user_id = ? AND kind = 'send.release' AND status = 'pending'
      AND run_at > EXTRACT(EPOCH FROM clock_timestamp()) * 1000
    RETURNING id
  `, [releaseAt, jobId, userId]);
  if (row) wakeJobAt(jobId, releaseAt);
  return Boolean(row);
}

export async function pendingSends(userId: number): Promise<{ id: number; releaseAt: number; subject: string }[]> {
  const rows = await q<{ id: string; run_at: string; payload: any }>(
    `SELECT id, run_at, payload FROM jobs WHERE user_id = ? AND kind = 'send.release' AND status = 'pending' ORDER BY run_at`, [userId]);
  return rows.map((r) => ({ id: Number(r.id), releaseAt: Number(r.run_at), subject: String(r.payload.subject ?? '') }));
}
