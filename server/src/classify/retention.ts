import { isViewing } from '../mode.ts';
import { q, one, run, bumpState } from '../db.ts';
import { moveEmail, destroyEmail } from '../mail/store.ts';
import { getUserSetting, plog, pruneLogs } from './settings.ts';
import { retentionCandidates } from '../mail/newsletters.ts';
import { cleanupStopped } from '../mail/disposable.ts';

const TICK_MS = 60 * 60 * 1000; // hourly

let broadcastChange: (userId: number) => void = () => {};
export function onRetention(fn: (userId: number) => void): void { broadcastChange = fn; }

interface Candidate { id: number; user_id: number; subject: string; from_addr: string; delete_at: number }

function labelCandidates(userId: number, now: number) {
  return q<Candidate>(`
      SELECT m.id, m.user_id, m.subject, m.from_addr, m.delete_at
      FROM messages m JOIN mailboxes mb ON mb.id = m.mailbox_id
      WHERE m.user_id = ? AND m.disposition = 'delete' AND m.delete_at IS NOT NULL AND m.delete_at < ?
        AND m.user_touched = false
        AND NOT EXISTS (SELECT 1 FROM accounts a WHERE a.id = m.account_id AND a.gmail_takeout)
        AND NOT EXISTS (SELECT 1 FROM vip_senders v WHERE v.user_id = m.user_id AND (
          (v.kind = 'address' AND lower(v.value) = lower(m.from_addr)) OR (v.kind = 'domain' AND lower(split_part(m.from_addr, '@', 2)) = lower(v.value))))
        AND NOT (m.delete_if_unread AND m.opened_at IS NOT NULL)  -- "delete only if I never read it"
        AND (mb.role IS NULL OR mb.role IN ('inbox','archive'))
        AND NOT EXISTS (
          SELECT 1 FROM message_labels ml JOIN labels l ON l.id = ml.label_id
          WHERE ml.message_id = m.id AND (l.protected OR l.keep_default)
        )
      ORDER BY m.delete_at
      LIMIT 500
    `, [userId, now]);
}

function expiredDisposable(userId: number, now: number) {
  return q<{ id: number; subject: string; from_addr: string }>(`
      SELECT m.id, m.subject, m.from_addr FROM messages m JOIN mailboxes mb ON mb.id = m.mailbox_id
      WHERE m.user_id = ? AND m.disposable_id IS NOT NULL AND m.delete_at IS NOT NULL AND m.delete_at < ? AND m.keep_reason IS NULL
        AND (mb.role IS NULL OR mb.role IN ('inbox','archive')) ORDER BY m.delete_at LIMIT 500`, [userId, now]);
}

function binCandidates(userId: number, now: number, trashDays: number) {
  return q<{ id: number; subject: string }>(`
      SELECT m.id, m.subject FROM messages m JOIN mailboxes mb ON mb.id = m.mailbox_id
      WHERE m.user_id = ? AND mb.role = 'trash'
        AND NOT EXISTS (SELECT 1 FROM accounts a WHERE a.id = m.account_id AND a.gmail_takeout) AND m.trashed_at IS NOT NULL AND m.trashed_at < ?
      LIMIT 500
    `, [userId, now - trashDays * 86_400_000]);
}


// Only read candidate sets. Even a dry-run sweep updates logs and expires disposable mail.
export async function previewRetention(userId: number, now = Date.now()) {
  const trashDays = Number(await getUserSetting(userId, 'trash_days')) || 30;
  const [labels, later, disposable, purge, protectedMail] = await Promise.all([
    labelCandidates(userId, now), retentionCandidates(userId, now), expiredDisposable(userId, now),
    binCandidates(userId, now, trashDays),
    q<{id: number; subject: string}>(`
      SELECT m.id, m.subject FROM messages m JOIN mailboxes mb ON mb.id = m.mailbox_id
      WHERE m.user_id = ? AND m.disposition = 'delete' AND m.delete_at < ?
      AND (mb.role IS NULL OR mb.role IN ('inbox','archive'))
      AND EXISTS (SELECT 1 FROM message_labels ml JOIN labels l ON l.id = ml.label_id
                  WHERE ml.message_id = m.id AND (l.protected OR l.keep_default))
      ORDER BY m.delete_at LIMIT 500`, [userId, now]),
  ]);
  const moves = new Map<number, {subject: string; reason: string}>();
  for (const item of labels) moves.set(item.id, {subject:item.subject, reason:'Label expired'});
  for (const item of later) moves.set(item.id, {subject:item.subject, reason:'Read later expired'});
  for (const item of disposable) moves.set(item.id, {subject:item.subject, reason:'Disposable address · even during dry run'});
  return {
    at: now, limited: [labels, later, disposable, purge, protectedMail].some(items => items.length === 500),
    move: [...moves.values()],
    purge: purge.map(item => ({subject:item.subject, reason:`In Bin over ${trashDays} days`})),
    keep: protectedMail.filter(item => !moves.has(item.id)).map(item => ({subject:item.subject, reason:'Protected label'})),
  };
}

/**
 * The retention sweep (DESIGN.md §4). Never touches: protected labels, user_touched,
 * trash/junk/sent/drafts/scheduled. Dry-run (default ON) only logs what it would do.
 * Deleting = recoverable Trash; purge empties everything in Trash (swept or hand-deleted)
 * after the trash grace window.
 */
export async function sweepRetention(now = Date.now(), onlyUser?: number): Promise<{ trashed: number; purged: number; dryRun: number }> {
  const stats = { trashed: 0, purged: 0, dryRun: 0 };
  const users = onlyUser === undefined ? await q<{ id: number }>('SELECT id FROM users') : [{ id: onlyUser }];

  for (const u of users) {
    const dryRun = (await getUserSetting(u.id, 'dry_run')) !== 'false';
    const trashDays = Number(await getUserSetting(u.id, 'trash_days')) || 30;

    const candidates = await labelCandidates(u.id, now);

    for (const c of candidates) {
      if (dryRun) {
        stats.dryRun++;
        await plog(u.id, 'retention', `DRY RUN: would trash "${c.subject}" from ${c.from_addr} (due ${new Date(c.delete_at).toISOString().slice(0, 10)})`, { emailId: c.id });
      } else {
        await moveEmail(u.id, `m${c.id}`, 'u:trash', { reason: 'retention' });
        await run('UPDATE messages SET trashed_at = ? WHERE id = ?', [now, c.id]);
        stats.trashed++;
        await plog(u.id, 'retention', `trashed "${c.subject}" from ${c.from_addr}`, { emailId: c.id });
      }
    }

    // one-week rule (T10.2): mail on a disposable address goes to the Bin at its delete_at unless kept. Not dry-run gated:
    // the user set the rule on the address itself. Kept mail has no delete_at.
    const expired = await expiredDisposable(u.id, now);
    for (const c of expired) {
      await moveEmail(u.id, `m${c.id}`, 'u:trash', { reason: 'retention' });
      await run('UPDATE messages SET trashed_at = ?, delete_at = NULL WHERE id = ?', [now, c.id]);
      stats.trashed++;
      await plog(u.id, 'retention', `disposable mail expired, moved to Bin: "${c.subject}" from ${c.from_addr}`, { emailId: c.id });
    }
    if (expired.length) broadcastChange(u.id);

    // Read later (T6.3): "delete after N days unless starred" — a default rule the user can change; VIP / snoozed never move
    const stale = await retentionCandidates(u.id, now);
    for (const c of stale) {
      if (dryRun) {
        stats.dryRun++;
        await plog(u.id, 'retention', `DRY RUN: would trash Read later "${c.subject}" from ${c.from_addr}`, { emailId: c.id });
      } else {
        await run('UPDATE messages SET read_later = false WHERE id = ?', [c.id]);
        await moveEmail(u.id, `m${c.id}`, 'u:trash', { reason: 'retention' });
        await run('UPDATE messages SET trashed_at = ? WHERE id = ?', [now, c.id]);
        stats.trashed++;
        await plog(u.id, 'retention', `trashed Read later "${c.subject}" from ${c.from_addr}`, { emailId: c.id });
      }
    }

    // purge: everything in Trash after the grace window — mail the sweep trashed AND mail you deleted by hand.
    // Mail that landed in Trash some other way (deleted in a phone app and synced in) has no purge clock yet:
    // start it now, so it goes after the same number of days.
    if (!dryRun) {
      await run(`UPDATE messages SET trashed_at = ? WHERE user_id = ? AND trashed_at IS NULL
                 AND mailbox_id IN (SELECT mb.id FROM mailboxes mb JOIN accounts a ON a.id = mb.account_id
                                    WHERE mb.role = 'trash' AND NOT a.gmail_takeout)`, [now, u.id]);
    }
    const purgeable = await binCandidates(u.id, now, trashDays);
    for (const p of purgeable) {
      if (dryRun) {
        stats.dryRun++;
        await plog(u.id, 'retention', `DRY RUN: would purge "${p.subject}" from Trash`, { emailId: p.id });
      } else {
        await destroyEmail(u.id, `m${p.id}`); // in trash -> expunge
        stats.purged++;
        await plog(u.id, 'retention', `purged "${p.subject}" from Trash`, { emailId: p.id });
      }
    }

    if (candidates.length || purgeable.length || stale.length) broadcastChange(u.id);
  }

  if (onlyUser === undefined) {
    await cleanupStopped(now).catch((e) => console.error('[disposable] cleanup failed:', e?.message ?? e));
    await pruneLogs();
  }
  if (stats.trashed || stats.purged) await bumpState();
  return stats;
}

export function startRetention(): void {
  const tick = () => {
    if (!isViewing()) void sweepRetention().catch((error) => console.error('[retention]', error?.message ?? error));
  };
  setInterval(tick, TICK_MS);
  setTimeout(tick, 15_000);
}
