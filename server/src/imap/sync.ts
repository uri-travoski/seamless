import { readMessageNotifications } from '../events/read.ts';
import type { PoolClient } from 'pg';
import { sha256 } from '../crypto.ts';
import { recordFolderCoverage } from './coverage.ts';
import { ImapBackupSyncer, type BackupSyncResult } from './backup.ts';
import { isViewing } from '../mode.ts';
import { ImapFlow } from 'imapflow';
import { EventEmitter } from 'node:events';
import { q, one, run, bumpState, clientQuery } from '../db.ts';
import { getBlob } from '../s3.ts';
import { removeVerifiedProviderCopy } from '../classify/safedelete.ts';
import { plog } from '../classify/settings.ts';
import { detectRole } from './roles.ts';
import { ingestMessage, deleteMessageRow, setFlagOpEnqueuer } from '../mail/ingest.ts';
import { firstFilterMove } from '../mail/filters.ts';
import { accountAuth } from '../oauth.ts';
import {
  evictMonitorRows, isMonitored, MONITOR_INITIAL,
  monitorSnapshot, resetMonitorCursor, sweepMonitorBlobs, trimMonitorCache, type MonitorCursor,
} from './monitor.ts';

const POLL_MS = 45_000;
const BATCH = 50;

export interface AccountRow {
  gmail_takeout?: boolean;
  imap_backup_folders?: string[] | null;
  imap_backup_interval?: number;
  imap_backup_status?: (SyncStatus & BackupSyncResult & { checkedAt: number }) | null;
  id: number; user_id: number; kind: string; name: string; email: string; aliases: string;
  imap_host: string; imap_port: number; imap_secure: boolean; imap_user: string; imap_pass_enc: string;
  smtp_host: string; smtp_port: number; smtp_secure: boolean; smtp_user: string; smtp_pass_enc: string;
  color: string; signature: string; sent_copy: boolean; ai_categorize: boolean; enabled: boolean;
  safe_delete_enabled: boolean; safe_delete_mode: string; safe_delete_grace_days: number;
  show_notifications: boolean;
  health_ignored?: boolean;
  outbound_transport_id?: number | null;
  inbound_kind?: string;
  pop3_host?: string; pop3_port?: number; pop3_secure?: boolean; pop3_user?: string; pop3_pass_enc?: string;
  pop3_interval_min?: number; pop3_leave_on_server?: boolean; pop3_delete_after_days?: number | null;
  catchall?: boolean; catchall_after?: 'move' | 'delete' | 'leave'; catchall_clean_days?: number; catchall_dest_account_id?: number | null;
}

export interface NewMailEvent {
  accountId: number;
  userId: number;
  rowId: number;
  mailboxRole: string | null;
  from: string;
  subject: string;
  aiCategorize: boolean;
}

export interface SyncStatus {
  state: 'connecting' | 'ok' | 'error' | 'paused';
  lastSyncAt: number | null;
  lastError: string;
  failures: number;
}

type SyncFolder = MonitorCursor & { id: number; path: string; role: string | null; uidvalidity: number };

class AccountSyncer extends EventEmitter {
  private running = false;
  status: SyncStatus = { state: 'connecting', lastSyncAt: null, lastError: '', failures: 0 };
  private waker: (() => void) | null = null;
  private wakePending = false;
  private client: ImapFlow | null = null;

  constructor(public account: AccountRow) { super(); }

  kick(): void {
    if (this.waker) this.waker();
    else this.wakePending = true;
  }

  stop(): void {
    this.running = false;
    this.kick();
    this.client?.logout().catch(() => {});
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    void this.loop();
  }

  private log(msg: string): void {
    console.log(`[sync:${this.account.email}] ${msg}`);
  }

  private async loop(): Promise<void> {
    let backoff = 2000;
    while (this.running) {
      try {
        this.client = new ImapFlow({
          host: this.account.imap_host,
          port: this.account.imap_port,
          secure: !!this.account.imap_secure,
          auth: await accountAuth(this.account),
          logger: false,
        });
        const client = this.client;
        client.on('exists', () => this.waker?.());
        client.on('expunge', () => this.waker?.());
        client.on('flags', () => this.waker?.());
        client.on('error', () => this.waker?.());
        await client.connect();
        this.log('connected');
        backoff = 2000;

        while (this.running && client.usable) {
          const monitored = await isMonitored(this.account.id);
          this.wakePending = false;
          if (!monitored) await this.flushOps(client);
          const inboxPath = await this.syncAllMailboxes(client, monitored);
          this.status = { state: 'ok', lastSyncAt: Date.now(), lastError: '', failures: 0 };
          this.emit('synced', this.account.id);
          // idle on INBOX until event, op kick, or poll timeout
          if (this.running && client.usable && inboxPath) {
            const lock = await client.getMailboxLock(inboxPath);
            try {
              await new Promise<void>((resolve) => {
                if (this.wakePending || !this.running) { resolve(); return; }
                const t = setTimeout(resolve, POLL_MS);
                this.waker = () => { clearTimeout(t); this.waker = null; resolve(); };
              });
            } finally {
              this.waker = null;
              lock.release();
            }
          }
        }
        await client.logout().catch(() => {});
      } catch (err: any) {
        this.log(`error: ${err?.message ?? err}`);
        if (!this.running) break;
        const failures = this.status.failures + 1;
        this.status = { ...this.status, state: 'error', lastError: String(err?.message ?? err), failures };
        // one blip is normal (server restart, network); report from the second in a row
        if (failures === 2) this.emit('syncFailed', { accountId: this.account.id, userId: this.account.user_id, email: this.account.email, error: this.status.lastError });
        await new Promise((r) => setTimeout(r, backoff));
        backoff = Math.min(backoff * 2, 60_000);
      }
    }
  }

  /** Create standard role folders (Sent/Drafts/Trash/Junk/Archive) if the server lacks them. */
  private async ensureStandardFolders(client: ImapFlow, listed: Awaited<ReturnType<ImapFlow['list']>>): Promise<boolean> {
    const haveRoles = new Set<string>();
    for (const mb of listed) {
      const role = detectRole(mb.path, mb.name, (mb as any).specialUse);
      if (role) haveRoles.add(role);
    }
    const wanted: [string, string][] = [['sent', 'Sent'], ['drafts', 'Drafts'], ['scheduled', 'Scheduled'], ['trash', 'Trash'], ['junk', 'Junk'], ['archive', 'Archive']];
    let created = false;
    for (const [role, name] of wanted) {
      if (haveRoles.has(role)) continue;
      try {
        await client.mailboxCreate(name);
        created = true;
        this.log(`created missing ${name} folder`);
      } catch (err: any) {
        // AlreadyExists or hierarchy quirk — ignore, next list() picks it up
        this.log(`could not create ${name}: ${err?.message ?? err}`);
      }
    }
    return created;
  }

  /** Sync mailbox list + every mailbox; returns INBOX path. */
  private async syncAllMailboxes(client: ImapFlow, monitored: boolean): Promise<string | null> {
    let listed = await client.list();
    if (await this.ensureStandardFolders(client, listed)) {
      listed = await client.list();
    }
    if (!monitored) await resetMonitorCursor(this.account.id);
    const hasMonitorFolders = monitored && !!(await one(
      'SELECT 1 FROM mailboxes WHERE account_id = ? AND monitor_baseline_uid IS NOT NULL LIMIT 1', [this.account.id],
    ));
    let inboxPath: string | null = null;
    const seenPaths = new Set<string>();

    for (const mb of listed) {
      if (mb.flags?.has('\\Noselect') || mb.flags?.has('\\NonExistent')) continue;
      const specialUse = (mb as any).specialUse as string | undefined;
      const role = detectRole(mb.path, mb.name, specialUse);
      if (role === 'inbox') inboxPath = mb.path;
      seenPaths.add(mb.path);
      await run(`
        INSERT INTO mailboxes(account_id, path, delimiter, role, name, monitor_baseline_uid, monitor_next_uid)
        VALUES (?,?,?,?,?,?,?)
        ON CONFLICT(account_id, path) DO UPDATE SET role = excluded.role, name = excluded.name, delimiter = excluded.delimiter
      `, [this.account.id, mb.path, mb.delimiter ?? '/', role, mb.name,
        hasMonitorFolders ? 1 : null, hasMonitorFolders ? 1 : null]);
    }
    await run('DELETE FROM imap_folder_coverage WHERE account_id = ? AND NOT (path = ANY(?::text[]))', [this.account.id, [...seenPaths]]);

    // drop mailboxes that no longer exist server-side
    const stale = await q<{ id: number; path: string }>('SELECT id, path FROM mailboxes WHERE account_id = ?', [this.account.id]);
    for (const s of stale) {
      if (seenPaths.has(s.path)) continue;
      if (monitored) {
        const rows = await q<{ id: number }>("SELECT id FROM messages WHERE mailbox_id = ? AND uid > 0 AND origin_state = 'present'", [s.id]);
        await evictMonitorRows(this.account.id, s.id, rows.map((row) => row.id));
      }
      // A provider folder can be removed after being drained. Keep its local archive browsable.
      const kept = await run(`
        UPDATE messages SET origin_state = 'removed', origin_deleted_at = COALESCE(origin_deleted_at, ?), uid = -id
        WHERE mailbox_id = ? AND origin_state IN ('removed','safe_delete_pending')
      `, [Date.now(), s.id]);
      if (kept) {
        const rows = await q<{ id: number }>("SELECT id FROM messages WHERE mailbox_id = ? AND origin_state = 'present' AND uid > 0", [s.id]);
        for (const row of rows) await deleteMessageRow(row.id);
        await run('UPDATE mailboxes SET uidvalidity = 0 WHERE id = ?', [s.id]);
      } else {
        await run('DELETE FROM mailboxes WHERE id = ?', [s.id]);
      }
    }

    const boxes = await q<SyncFolder>(
      `SELECT * FROM mailboxes WHERE account_id = ? ORDER BY (role = 'inbox') DESC NULLS LAST, id`, [this.account.id]);
    if (monitored) {
      // Establish a baseline in every folder before downloading old Inbox mail or applying queued APPENDs.
      for (const box of boxes) {
        if (!this.running || !client.usable) break;
        if (box.monitor_next_uid !== null) continue;
        try {
          const lock = await client.getMailboxLock(box.path);
          try {
            const selected = client.mailbox;
            if (!selected || (box.uidvalidity && box.uidvalidity !== Number(selected.uidValidity))) continue;
            await this.initializeMonitorCursor(client, box, selected.exists, selected.uidNext);
          } finally {
            lock.release();
          }
        } catch (error) {
          this.log(`mailbox ${box.path} Monitor setup error: ${(error as Error).message}`);
        }
      }
      if (this.running && client.usable) await this.flushOps(client);
    }
    for (const box of boxes) {
      if (!this.running || !client.usable) break;
      if (!seenPaths.has(box.path)) continue;
      try {
        await this.syncMailbox(client, box, monitored);
      } catch (err: any) {
        this.log(`mailbox ${box.path} sync error: ${err?.message ?? err}`);
      }
    }
    if (this.running && monitored) {
      try {
        if (await trimMonitorCache(this.account.id)) {
          await bumpState();
          this.emit('changed', this.account.user_id);
        }
        await sweepMonitorBlobs(this.account.id);
      } catch (error) {
        this.log(`Monitor cleanup: ${(error as Error).message}`);
      }
    }
    return inboxPath;
  }

  private async initializeMonitorCursor(client: ImapFlow, box: SyncFolder, exists: number, uidNext: number): Promise<void> {
    const baseline = await monitorSnapshot(client, exists, uidNext);
    const first = box.role === 'inbox' && exists > 0
      ? await client.fetchOne(String(Math.max(1, exists - MONITOR_INITIAL + 1)), { uid: true })
      : false;
    if (box.role === 'inbox' && exists > 0 && !first) throw new Error('Could not read the initial Inbox range.');
    const next = first ? first.uid : baseline;
    await run('UPDATE mailboxes SET monitor_baseline_uid = ?, monitor_next_uid = ? WHERE id = ?', [baseline, next, box.id]);
    box.monitor_baseline_uid = baseline;
    box.monitor_next_uid = next;
  }

  private async syncMailbox(client: ImapFlow, box: SyncFolder, monitored: boolean): Promise<void> {
    let reported: number | null = null;
    let saved: number | null = null;
    const lock = await client.getMailboxLock(box.path).catch(async (error: Error) => {
      await recordFolderCoverage(this.account.id, box.path, null, null, error.message);
      throw error;
    });
    try {
      const mbox = client.mailbox;
      if (!mbox || typeof mbox === 'boolean') return;
      reported = mbox.exists;
      const uidvalidity = Number(mbox.uidValidity ?? 0);
      if (uidvalidity !== box.uidvalidity) {
        if (box.uidvalidity !== 0) {
          this.log(`uidvalidity changed for ${box.path}; resyncing`);
          await run(`
            UPDATE messages SET origin_state = 'removed', origin_deleted_at = ?, uid = -id
            WHERE mailbox_id = ? AND origin_state = 'safe_delete_pending'
          `, [Date.now(), box.id]);
          const rows = await q<{ id: number }>("SELECT id FROM messages WHERE mailbox_id = ? AND uid > 0 AND origin_state = 'present'", [box.id]);
          if (monitored) {
            await evictMonitorRows(this.account.id, box.id, rows.map((row) => row.id));
            box.monitor_baseline_uid = box.monitor_next_uid = null;
          } else {
            for (const r of rows) await deleteMessageRow(r.id);
          }
        }
        await run(`UPDATE mailboxes SET uidvalidity = ?, monitor_baseline_uid = ?, monitor_next_uid = ? WHERE id = ?`,
          [uidvalidity, box.monitor_baseline_uid, box.monitor_next_uid, box.id]);
      }

      const localRows = await q<{ id: number; uid: number; unread: boolean; flagged: boolean; answered: boolean; draft: boolean; origin_state: string; awaiting_move: boolean }>(
        `SELECT id, uid, unread, flagged, answered, draft, origin_state,
           (uid < 0 AND EXISTS (SELECT 1 FROM message_activity e WHERE e.message_id = messages.id AND e.to_mailbox_id = messages.mailbox_id)) AS awaiting_move
         FROM messages WHERE mailbox_id = ?`, [box.id]);

      const serverFlags = new Map<number, Set<string>>();
      let monitorThrough: number | null = null;
      if (monitored) {
        monitorThrough = await monitorSnapshot(client, reported, mbox.uidNext);
        if (box.monitor_next_uid === null) await this.initializeMonitorCursor(client, box, reported, monitorThrough);
        const retained = localRows.filter((row) => row.uid > 0 && row.origin_state === 'present').map((row) => row.uid);
        for (let i = 0; i < retained.length && mbox.exists > 0; i += 500) {
          for await (const msg of client.fetch(retained.slice(i, i + 500), { uid: true, flags: true }, { uid: true })) {
            serverFlags.set(msg.uid, msg.flags ?? new Set());
          }
        }
        if (mbox.exists > 0 && box.monitor_next_uid !== null && box.monitor_next_uid < monitorThrough) {
          for await (const msg of client.fetch(`${box.monitor_next_uid}:${monitorThrough - 1}`, { uid: true, flags: true }, { uid: true })) {
            serverFlags.set(msg.uid, msg.flags ?? new Set());
          }
        }
      } else if (mbox.exists > 0) {
        // Full UID and flags snapshot.
        for await (const msg of client.fetch('1:*', { uid: true, flags: true }, { uid: true })) {
          serverFlags.set(msg.uid, msg.flags ?? new Set());
        }
      }

      const localByUid = new Map(localRows.map((r) => [r.uid, r]));

      let changed = false;
      const awaitingMove = localRows.some((row) => row.awaiting_move);

      const completed = localRows.filter((row) =>
        row.origin_state === 'safe_delete_pending' && row.uid > 0 && !serverFlags.has(row.uid));
      if (completed.length && !monitored) {
        changed = !!(await run(`
          UPDATE messages SET origin_state = 'removed', origin_deleted_at = ?, uid = -id
          WHERE id = ANY(?::int[]) AND origin_state = 'safe_delete_pending' AND uid > 0
        `, [Date.now(), completed.map(({ id }) => id)]));
      }

      // deletions — never for messages Seamless itself removed at the origin (safe delete):
      // the local copy is the record now
      const missing = localRows.filter((row) => row.origin_state === 'present' && !row.awaiting_move && !serverFlags.has(row.uid));
      if (monitored) {
        changed = await evictMonitorRows(this.account.id, box.id, missing.map((row) => row.id));
      } else {
        for (const row of missing) { await deleteMessageRow(row.id); changed = true; }
      }

      // flag updates
      const readIds: number[] = [];
      for (const [uid, flags] of serverFlags) {
        const row = localByUid.get(uid);
        if (!row) continue;
        const unread = !flags.has('\\Seen');
        const flagged = flags.has('\\Flagged');
        const answered = flags.has('\\Answered');
        if (unread !== row.unread || flagged !== row.flagged || answered !== row.answered) {
          await run('UPDATE messages SET unread = ?, flagged = ?, answered = ? WHERE id = ?', [unread, flagged, answered, row.id]);
          if (row.unread && !unread && !row.draft) readIds.push(row.id);
          changed = true;
        }
      }

      if (readIds.length) {
        await readMessageNotifications(this.account.user_id, readIds);
        if (box.role === 'inbox') {
          void import('../push/mobile.ts').then(({ pushRead }) =>
            Promise.all(readIds.slice(0, 30).map((id) => pushRead(this.account.user_id, id))),
          ).catch(() => {});
        }
      }

      // new messages, newest first
      const newUids = [...serverFlags.keys()].filter((uid) => !localByUid.has(uid)).sort((a, b) => b - a);
      const isFirstSync = localRows.length === 0 && box.uidvalidity === 0;
      for (let i = 0; i < newUids.length; i += BATCH) {
        if (!this.running || !client.usable) break;
        if (!monitored && await isMonitored(this.account.id)) return;
        const chunk = newUids.slice(i, i + BATCH);
        for await (const msg of client.fetch(chunk.join(','), { uid: true, flags: true, internalDate: true, source: true }, { uid: true })) {
          if (!msg.source) {
            if (monitored) throw new Error(`IMAP returned no message source for UID ${msg.uid}.`);
            continue;
          }
          // Without COPYUID, the exact original identifies a pending local move in this destination.
          const moved = awaitingMove && await one<{ id: number }>(`
            SELECT id FROM messages
            WHERE mailbox_id = ? AND uid < 0 AND origin_state = 'present' AND s3_key = ?
              AND EXISTS (SELECT 1 FROM message_activity e WHERE e.message_id = messages.id AND e.to_mailbox_id = ?)
            ORDER BY id LIMIT 1
          `, [box.id, `msg/${this.account.id}/${sha256(msg.source)}.eml`, box.id]);
          if (moved && await run('UPDATE messages SET uid = ? WHERE id = ? AND uid < 0 AND mailbox_id = ?',
            [msg.uid, moved.id, box.id])) {
            changed = true;
            continue;
          }
          const result = await ingestMessage({
            accountId: this.account.id,
            mailboxId: box.id,
            uid: msg.uid,
            raw: Buffer.from(msg.source),
            flags: msg.flags ?? new Set(),
            internalDate: msg.internalDate ? new Date(msg.internalDate) : null,
            isLive: monitored ? msg.uid >= box.monitor_baseline_uid! : !isFirstSync,
          });
          if (result) {
            changed = true;
            if (result.isInboxLive) {
              const moveAction = firstFilterMove(result.filterActions);
              if (moveAction) {
                const { moveEmail } = await import('../mail/store.ts');
                const value = moveAction.value ?? '';
                const target = moveAction.type === 'delete' ? 'u:trash' : value.startsWith('mb:') || value.startsWith('u:') ? value : `u:${value}`;
                await moveEmail(this.account.user_id, `m${result.rowId}`, target, { reason: 'filter' });
              }
              this.emit('newMail', {
                accountId: this.account.id,
                userId: this.account.user_id,
                rowId: result.rowId,
                mailboxRole: box.role,
                from: result.parsed.from?.text ?? '',
                subject: result.parsed.subject ?? '',
                aiCategorize: !!this.account.ai_categorize,
              } satisfies NewMailEvent);
            }
          }
        }
      }

      if (this.running && client.usable && monitorThrough !== null) {
        await run('UPDATE mailboxes SET monitor_next_uid = GREATEST(monitor_next_uid, ?) WHERE id = ?', [monitorThrough, box.id]);
      }

      const archived = await q<{ uid: string | number }>(
        "SELECT uid FROM messages WHERE mailbox_id = ? AND origin_state = 'present' AND s3_key IS NOT NULL", [box.id]);
      saved = archived.filter(({ uid }) => serverFlags.has(Number(uid))).length;
      if (this.running && client.usable) await recordFolderCoverage(this.account.id, box.path, reported, saved);
      if (changed) { await bumpState(); this.emit('changed', this.account.user_id); }
    } catch (error) {
      if (this.running) await recordFolderCoverage(this.account.id, box.path, reported, saved, String((error as Error).message ?? error));
      throw error;
    } finally {
      lock.release();
    }
  }

  /** Execute queued IMAP write ops for this account. */
  private async flushOps(client: ImapFlow): Promise<void> {
    const ops = await q<{ id: number; op: string; payload: string; attempts: number }>(
      'SELECT * FROM op_queue WHERE account_id = ? ORDER BY id', [this.account.id]);
    for (const op of ops) {
      if (!client.usable) return;
      const payload = JSON.parse(op.payload);
      try {
        await this.execOp(client, op.op, payload);
        await run('DELETE FROM op_queue WHERE id = ?', [op.id]);
      } catch (err: any) {
        this.log(`op ${op.op} failed: ${err?.message ?? err}`);
        if (op.attempts >= 4) {
          if (op.op === 'safeDelete') {
            await plog(this.account.user_id, 'safe_delete', `Provider cleanup could not finish: ${err?.message ?? err}`, { level: 'warn' });
          }
          await run('DELETE FROM op_queue WHERE id = ?', [op.id]);
        } else {
          await run('UPDATE op_queue SET attempts = attempts + 1 WHERE id = ?', [op.id]);
        }
      }
    }
  }

  private async mailboxPath(mailboxId: number): Promise<string | null> {
    const row = await one<{ path: string }>('SELECT path FROM mailboxes WHERE id = ?', [mailboxId]);
    return row?.path ?? null;
  }

  private async rolePath(role: string): Promise<string | null> {
    const row = await one<{ path: string }>('SELECT path FROM mailboxes WHERE account_id = ? AND role = ?', [this.account.id, role]);
    return row?.path ?? null;
  }

  private async appendPendingDraft(client: ImapFlow, id: number): Promise<void> {
    const draft = await one<{ mailbox_id: number; path: string; message_id: string; s3_key: string }>(
      `SELECT m.mailbox_id, b.path, m.message_id, m.s3_key FROM messages m JOIN mailboxes b ON b.id = m.mailbox_id
       WHERE m.id = ? AND m.account_id = ? AND m.origin_state = 'pending_draft'`, [id, this.account.id]);
    if (!draft) return; // The editor replaced, sent, or deleted this revision while it was queued.
    const raw = await getBlob(draft.s3_key);
    const lock = await client.getMailboxLock(draft.path);
    try {
      const findUid = async () => {
        const ids = await client.search({ header: { 'message-id': draft.message_id } }, { uid: true });
        return ids && ids[0];
      };
      let uid = await findUid();
      if (!uid) {
        const appended = await client.append(draft.path, raw, ['\\Draft', '\\Seen']);
        uid = (appended && appended.uid) || await findUid();
      }
      if (!uid) throw new Error('Could not locate the saved IMAP draft');
      const adopted = await run(`
        UPDATE messages SET uid = ?, origin_state = 'present'
        WHERE id = ? AND mailbox_id = ? AND origin_state = 'pending_draft'
      `, [uid, id, draft.mailbox_id]);
      if (!adopted) {
        await client.messageDelete(String(uid), { uid: true });
        if (await one("SELECT 1 FROM messages WHERE id = ? AND origin_state = 'pending_draft'", [id])) {
          throw new Error('Draft moved while it was syncing');
        }
      }
    } finally { lock.release(); }
  }

  private async execOp(client: ImapFlow, op: string, p: any): Promise<void> {
    switch (op) {
      case 'safeDelete': return removeVerifiedProviderCopy(client, this.account.id, p);
      case 'setFlags': {
        const path = await this.mailboxPath(p.mailboxId);
        if (!path) return;
        const lock = await client.getMailboxLock(path);
        try {
          if (p.add?.length) await client.messageFlagsAdd(String(p.uid), p.add, { uid: true });
          if (p.remove?.length) await client.messageFlagsRemove(String(p.uid), p.remove, { uid: true });
        } finally { lock.release(); }
        break;
      }
      case 'move': {
        const src = await this.mailboxPath(p.mailboxId);
        const dst = p.targetMailboxId ? await this.mailboxPath(p.targetMailboxId) : await this.rolePath(p.targetRole);
        if (!src || !dst || src === dst) return;
        const lock = await client.getMailboxLock(src);
        try {
          const result = await client.messageMove(String(p.uid), dst, { uid: true });
          const newUid = result && result.uidMap?.get(p.uid);
          if (p.localMessageId && p.targetMailboxId && newUid && result && result.uidValidity) {
            await run(`
              UPDATE messages m SET uid = ?
              FROM mailboxes mb WHERE mb.id = m.mailbox_id AND mb.uidvalidity = ?
                AND m.id = ? AND m.mailbox_id = ? AND m.uid = -m.id
                AND NOT EXISTS (SELECT 1 FROM messages other WHERE other.mailbox_id = m.mailbox_id AND other.uid = ?)
            `, [newUid, result.uidValidity.toString(), p.localMessageId, p.targetMailboxId, newUid]);
          }
        } finally { lock.release(); }
        break;
      }
      case 'expunge': {
        const path = await this.mailboxPath(p.mailboxId);
        if (!path) return;
        const lock = await client.getMailboxLock(path);
        try {
          await client.messageDelete(String(p.uid), { uid: true });
        } finally { lock.release(); }
        break;
      }
      case 'append': {
        if (p.pendingDraftId) return this.appendPendingDraft(client, p.pendingDraftId);
        // raw stored in S3 to keep the queue small
        const raw = await getBlob(p.s3Key);
        const path = p.mailboxPath ?? (p.targetRole ? await this.rolePath(p.targetRole) : null);
        if (!path) return;
        await client.append(path, raw, p.flags ?? []);
        break;
      }
    }
  }
}

export async function enqueueOp(accountId: number, op: string, payload: unknown, tx?: PoolClient): Promise<void> {
  if (isViewing()) return;
  const sql = `INSERT INTO op_queue(account_id, op, payload, created_at)
    SELECT id, ?, ?, ? FROM accounts WHERE id = ? AND inbound_kind = 'imap'`;
  const values = [op, JSON.stringify(payload), Date.now(), accountId];
  if (tx) await clientQuery(tx, sql, values);
  else {
    if (await run(sql, values)) syncManager.kick(accountId);
  }
}

setFlagOpEnqueuer((accountId, payload) => enqueueOp(accountId, 'setFlags', payload));

class SyncManager extends EventEmitter {
  private syncers = new Map<number, AccountSyncer | ImapBackupSyncer>();
  private stopping = new Map<number, Promise<void>>();
  /** inbound drivers for non-IMAP accounts (POP3 registers itself), and their live status */
  private drivers = new Map<string, { start(acct: AccountRow): void; stop(accountId: number): void; kick?(accountId: number): void }>();
  private external = new Map<number, SyncStatus>();

  registerInbound(kind: string, driver: { start(acct: AccountRow): void; stop(accountId: number): void; kick?(accountId: number): void }): void {
    this.drivers.set(kind, driver);
  }

  setStatus(accountId: number, st: SyncStatus): void { this.external.set(accountId, st); }

  async startAll(): Promise<void> {
    const accounts = await q<AccountRow>('SELECT a.* FROM accounts a JOIN users u ON u.id = a.user_id WHERE a.enabled = true AND u.disabled = false');
    await Promise.all(accounts.map((acct) => this.startAccount(acct)));
  }

  async startAccount(acct: AccountRow): Promise<void> {
    await this.stopAccount(acct.id);
    if (this.syncers.has(acct.id)) return;
    if (isViewing()) {
      if (acct.inbound_kind !== 'imap_backup') return;
      const syncer = new ImapBackupSyncer(acct);
      syncer.on('changed', (userId) => this.emit('changed', userId));
      syncer.on('synced', (id) => this.emit('synced', id));
      syncer.on('syncFailed', (ev) => this.emit('syncFailed', ev));
      this.syncers.set(acct.id, syncer);
      syncer.start();
      return;
    }
    if (acct.inbound_kind === 'imap_backup') return;
    if (acct.catchall) {   // T10.1: a catch-all mailbox is fetched and routed, never listed as-is
      this.drivers.get('catchall')?.start(acct);
      return;
    }
    if (acct.inbound_kind && acct.inbound_kind !== 'imap') {
      this.drivers.get(acct.inbound_kind)?.start(acct); // POP3 has its own poller; push has none
      return;
    }
    const syncer = new AccountSyncer(acct);
    syncer.on('newMail', (ev) => this.emit('newMail', ev));
    syncer.on('changed', (userId) => this.emit('changed', userId));
    syncer.on('synced', (id) => this.emit('synced', id));
    syncer.on('syncFailed', (ev) => this.emit('syncFailed', ev));
    this.syncers.set(acct.id, syncer);
    syncer.start();
  }

  stopAccount(accountId: number): Promise<void> {
    const syncer = this.syncers.get(accountId);
    this.syncers.delete(accountId);
    for (const d of this.drivers.values()) d.stop(accountId);
    this.external.delete(accountId);
    if (syncer instanceof ImapBackupSyncer) {
      const stopped = syncer.stop().finally(() => this.stopping.delete(accountId));
      this.stopping.set(accountId, stopped);
      return stopped;
    }
    syncer?.stop();
    return this.stopping.get(accountId) ?? Promise.resolve();
  }

  /** Stop every poller and wait for active archive writes before changing modes. */
  async stopAll(): Promise<void> {
    const ids = new Set([...this.syncers.keys(), ...this.external.keys(), ...this.stopping.keys()]);
    await Promise.all([...ids].map((id) => this.stopAccount(id)));
  }

  async restartAccount(accountId: number): Promise<void> {
    const acct = await one<AccountRow>('SELECT a.* FROM accounts a JOIN users u ON u.id = a.user_id WHERE a.id = ? AND a.enabled = true AND u.disabled = false', [accountId]);
    if (acct) await this.startAccount(acct);
    else await this.stopAccount(accountId);
  }

  kick(accountId?: number): void {
    if (accountId !== undefined) { this.syncers.get(accountId)?.kick(); for (const d of this.drivers.values()) d.kick?.(accountId); }
    else { for (const s of this.syncers.values()) s.kick(); for (const d of this.drivers.values()) for (const id of this.external.keys()) d.kick?.(id); }
  }

  /** Live status for Settings → Mailboxes ('paused' = disabled or not running). */
  status(accountId: number): SyncStatus {
    return this.syncers.get(accountId)?.status ?? this.external.get(accountId) ?? { state: 'paused', lastSyncAt: null, lastError: '', failures: 0 };
  }

  /** Kick every running syncer belonging to one user; returns how many were kicked. */
  kickUser(userId: number): number {
    let n = 0;
    for (const s of this.syncers.values()) if (s.account.user_id === userId) { s.kick(); n++; }
    return n;
  }
}

export const syncManager = new SyncManager();
