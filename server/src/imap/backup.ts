import { recordFolderCoverage } from './coverage.ts';
/** Read-only IMAP acquisition for Viewer. Remote UIDs describe membership, never storage ownership. */
import { EventEmitter } from 'node:events';
import { ImapFlow, type FetchMessageObject, type ListResponse } from 'imapflow';
import { sha256 } from '../crypto.ts';
import { bumpState, clientQuery, one, q, run, withTransaction } from '../db.ts';
import { ingestMessage, attachTakeoutLabels } from '../mail/ingest.ts';
import { localMailboxId, nextLocalUid } from '../mail/localbox.ts';
import { accountAuth } from '../oauth.ts';
import { detectRole } from './roles.ts';
import type { AccountRow, SyncStatus } from './sync.ts';

const BATCH = 5;
const RETRY_MS = 5 * 60_000;

export type BackupClient = Pick<ImapFlow, 'connect' | 'logout' | 'close' | 'list' | 'getMailboxLock' | 'mailbox' | 'fetch' | 'fetchAll'>;

export async function openBackupClient(account: AccountRow): Promise<ImapFlow> {
  const client = new ImapFlow({
    host: account.imap_host, port: account.imap_port, secure: account.imap_secure,
    doSTARTTLS: account.imap_secure ? undefined : true,
    auth: await accountAuth(account), logger: false, disableAutoIdle: true,
    connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 90_000,
  });
  client.on('error', () => { /* Pending commands report the error to the sync status. */ });
  return client;
}

export function selectableFolders(list: ListResponse[]): ListResponse[] {
  return list.filter((folder) => !folder.flags.has('\\Noselect') && !folder.flags.has('\\NonExistent'));
}

function folderMetadata(folder: ListResponse, message: FetchMessageObject) {
  const system = folder.specialUse ?? [...folder.flags].find((flag) => ['\\All', '\\Archive', '\\Drafts', '\\Flagged', '\\Important', '\\Junk', '\\Sent', '\\Trash'].includes(flag));
  const role = detectRole(folder.path, folder.name, system);
  const flags = new Set(message.flags ?? []);
  if (system === '\\Flagged') flags.add('\\Flagged');
  const labels = new Set([...(message.labels ?? [])].filter((name) => name && !name.startsWith('\\')));
  if (!role && !system) labels.add(folder.path);
  return { role, labels: [...labels], flags: [...flags] };
}

async function reconcileMessages(account: AccountRow, ids: number[]): Promise<void> {
  for (const id of ids) {
    await withTransaction(async (tx) => {
      const rows = await clientQuery<{ role: string | null; labels: string[]; flags: string[] }>(tx,
        'SELECT role, labels, flags FROM imap_backup_memberships WHERE message_id = ? AND present', [id]);
      if (!rows.length) {
        await clientQuery(tx, 'UPDATE messages SET imap_backup_missing = true WHERE id = ?', [id]);
        return;
      }
      const roles = [...new Set(rows.flatMap(({ role }) => role ? [role] : []))];
      if (roles.includes('archive') && roles.length > 1) roles.splice(roles.indexOf('archive'), 1);
      if (!roles.length) roles.push('archive');
      const labels = [...new Set(rows.flatMap((row) => row.labels))].sort();
      const flags = new Set(rows.flatMap((row) => row.flags));
      await clientQuery(tx, `
        DELETE FROM message_labels ml USING labels l, messages m
        WHERE ml.label_id = l.id AND ml.message_id = m.id AND m.id = ?
          AND l.user_id = ? AND l.name = ANY(m.imap_backup_labels) AND NOT (l.name = ANY(?::text[]))
      `, [id, account.user_id, labels]);
      await clientQuery(tx, `
        UPDATE messages SET gmail_folder_roles = '{}', imap_backup_labels = ?, imap_backup_missing = false,
          unread = ?, flagged = ?, answered = ?, draft = ? WHERE id = ?
      `, [labels, !flags.has('\\Seen'), flags.has('\\Flagged'), flags.has('\\Answered'), flags.has('\\Draft') || roles.includes('drafts'), id]);
      await attachTakeoutLabels(tx, account.user_id, id, { labels, roles });
    });
  }
}

export interface BackupSyncResult { folders: number; skipped: string[]; errors: string[] }

export async function syncImapBackup(account: AccountRow, client: BackupClient, stopped: () => boolean = () => false): Promise<BackupSyncResult> {
  if (account.inbound_kind !== 'imap_backup') throw new Error('This account is not an IMAP backup source.');
  const folders = selectableFolders(await client.list());
  const chosen = account.imap_backup_folders ?? null;
  const selected = folders.filter((folder) => !chosen || chosen.includes(folder.path));
  const paths = new Set(selected.map((folder) => folder.path));
  const unavailable = chosen?.filter((path) => !paths.has(path)) ?? [];
  const result: BackupSyncResult = {
    folders: 0,
    skipped: [...folders.filter((folder) => !paths.has(folder.path)).map(({ path }) => path), ...unavailable],
    errors: unavailable.map((path) => `${path}: folder is unavailable`),
  };
  await run('DELETE FROM imap_folder_coverage WHERE account_id = ? AND NOT (path = ANY(?::text[]))',
    [account.id, [...paths, ...unavailable]]);
  for (const path of unavailable) await recordFolderCoverage(account.id, path, null, null, 'Folder is unavailable');
  const mailboxId = await localMailboxId(account.id, 'archive');
  if (!mailboxId) throw new Error('Could not open the local archive.');
  const affected = new Set<number>();
  // Reconcile work left behind by a crash between saving a UID and updating the view.
  const pending = await q<{ message_id: number }>('SELECT DISTINCT message_id FROM imap_backup_memberships WHERE account_id = ? AND needs_reconcile', [account.id]);
  for (const { message_id } of pending) affected.add(message_id);

  try {
    for (const folder of selected) {
      if (stopped()) return result;
      let lock;
      let reported: number | null = null;
      let saved = 0;
      try {
        lock = await client.getMailboxLock(folder.path, { readOnly: true });
        const box = client.mailbox;
        if (!box || !box.uidValidity) throw new Error('Server did not provide UIDVALIDITY.');
        reported = box.exists;
        const validity = box.uidValidity.toString();
        const known = await q<{ uid: string; message_id: number; present: boolean; role: string | null; labels: string[]; flags: string[] }>(
          'SELECT uid, message_id, present, role, labels, flags FROM imap_backup_memberships WHERE account_id = ? AND path = ? AND uid_validity = ?',
          [account.id, folder.path, validity]);
        const byUid = new Map(known.map((row) => [Number(row.uid), row]));
        const seen = new Set<number>();
        const missing: FetchMessageObject[] = [];
        const save = async (meta: FetchMessageObject, id: number) => {
          saved++;
          const { role, labels, flags } = folderMetadata(folder, meta);
          const snapshotLabels = labels.sort();
          const snapshotFlags = flags.sort();
          const previous = byUid.get(meta.uid);
          if (previous?.present && previous.role === role &&
              JSON.stringify(previous.labels) === JSON.stringify(snapshotLabels) &&
              JSON.stringify(previous.flags) === JSON.stringify(snapshotFlags)) return;
          await run(`
            INSERT INTO imap_backup_memberships(account_id, path, uid_validity, uid, message_id, role, labels, flags)
            VALUES (?,?,?,?,?,?,?,?)
            ON CONFLICT(account_id, path, uid_validity, uid) DO UPDATE SET
              present = true, role = EXCLUDED.role, labels = EXCLUDED.labels, flags = EXCLUDED.flags, needs_reconcile = true
          `, [account.id, folder.path, validity, meta.uid, id, role, snapshotLabels, snapshotFlags]);
          affected.add(id);
        };

        if (box.exists) {
          for await (const meta of client.fetch('1:*', { uid: true, flags: true, labels: true }, { uid: true })) {
            if (stopped()) return result;
            seen.add(meta.uid);
            const id = byUid.get(meta.uid)?.message_id ?? (meta.emailId
              ? (await one<{ id: number }>('SELECT id FROM messages WHERE account_id = ? AND gmail_takeout_key = ?', [account.id, `imap:id:${meta.emailId}`]))?.id
              : undefined);
            if (id) await save(meta, id);
            else missing.push(meta);
          }
        }
        for (let i = 0; i < missing.length; i += BATCH) {
          if (stopped()) return result;
          const batch = missing.slice(i, i + BATCH);
          const fetched = await client.fetchAll(batch.map(({ uid }) => uid), { uid: true, source: true, internalDate: true }, { uid: true });
          const bySourceUid = new Map(fetched.map((message) => [message.uid, message]));
          for (const meta of batch) {
            const message = bySourceUid.get(meta.uid);
            if (!message?.source?.length) throw new Error(`Could not download message UID ${meta.uid}; it will be retried.`);
            const key = meta.emailId ? `imap:id:${meta.emailId}` : `imap:sha256:${sha256(message.source)}`;
            const existing = await one<{ id: number }>('SELECT id FROM messages WHERE account_id = ? AND gmail_takeout_key = ?', [account.id, key]);
            const archived = existing ?? await ingestMessage({
              accountId: account.id, mailboxId, uid: await nextLocalUid(mailboxId), raw: message.source,
              flags: meta.flags ?? new Set(), internalDate: message.internalDate instanceof Date ? message.internalDate : null,
              isLive: false, gmailTakeout: { key, labels: [], roles: ['archive'] },
            });
            const id = archived && ('id' in archived ? archived.id : archived.rowId);
            if (!id) throw new Error(`Could not save message UID ${meta.uid}.`);
            await save(meta, id);
          }
        }
        const stale = await q<{ message_id: number }>(`
          UPDATE imap_backup_memberships SET present = false, needs_reconcile = true
          WHERE account_id = ? AND path = ? AND present AND (uid_validity <> ? OR NOT (uid = ANY(?::bigint[])))
          RETURNING message_id
        `, [account.id, folder.path, validity, [...seen]]);
        for (const { message_id } of stale) affected.add(message_id);
        await recordFolderCoverage(account.id, folder.path, reported, saved);
        result.folders++;
      } catch (error) {
        if (stopped()) return result;
        const detail = error instanceof Error ? error.message : String(error);
        await recordFolderCoverage(account.id, folder.path, reported, saved, detail);
        result.errors.push(`${folder.path}: ${detail}`);
      } finally {
        lock?.release();
      }
    }

    const stale = await q<{ message_id: number }>(`
      UPDATE imap_backup_memberships SET present = false, needs_reconcile = true
      WHERE account_id = ? AND present AND NOT (path = ANY(?::text[])) RETURNING message_id
    `, [account.id, [...paths]]);
    for (const { message_id } of stale) affected.add(message_id);
    if (!selected.length && !result.errors.length) result.errors.push('No selectable IMAP folders were found.');
    return result;
  } finally {
    if (affected.size) {
      await reconcileMessages(account, [...affected]);
      await run('UPDATE imap_backup_memberships SET needs_reconcile = false WHERE account_id = ? AND message_id = ANY(?::int[])',
        [account.id, [...affected]]);
      await bumpState();
    }
  }
}

export class ImapBackupSyncer extends EventEmitter {
  status: SyncStatus = { state: 'connecting', lastSyncAt: null, lastError: '', failures: 0 };
  private stopped = false;
  private running: Promise<void> | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private client?: BackupClient;

  constructor(public account: AccountRow) {
    super();
    this.status.lastSyncAt = account.imap_backup_status?.lastSyncAt ?? null;
  }

  kick(): void {
    if (this.stopped || this.running) return;
    clearTimeout(this.timer);
    this.running = this.sync().catch((error) => console.error('[imap backup]', error)).finally(() => {
      this.running = null;
      if (!this.stopped) {
        const delay = this.status.state === 'error' ? RETRY_MS : (this.account.imap_backup_interval ?? 30) * 60_000;
        this.timer = setTimeout(() => this.kick(), delay);
        this.timer.unref();
      }
    });
  }

  start(): void { this.kick(); }

  async stop(): Promise<void> {
    this.stopped = true;
    clearTimeout(this.timer);
    this.client?.close();
    await this.running;
  }

  private async sync(): Promise<void> {
    this.status = { ...this.status, state: 'connecting' };
    let detail: BackupSyncResult = { folders: 0, skipped: [], errors: [] };
    try {
      this.client = await openBackupClient(this.account);
      if (this.stopped) return;
      await this.client.connect();
      detail = await syncImapBackup(this.account, this.client, () => this.stopped);
      if (detail.errors.length) throw new Error(detail.errors.join('; '));
      this.status = { state: 'ok', lastSyncAt: Date.now(), lastError: '', failures: 0 };
    } catch (error) {
      if (this.stopped) return;
      const lastError = error instanceof Error ? error.message : String(error);
      this.status = { ...this.status, state: 'error', lastError, failures: this.status.failures + 1 };
      if (this.status.failures >= 2) this.emit('syncFailed', {
        accountId: this.account.id, userId: this.account.user_id, email: this.account.email, error: lastError,
      });
    } finally {
      const client = this.client;
      this.client = undefined;
      if (client) { await client.logout().catch(() => {}); client.close(); }
    }
    if (this.stopped) return;
    await run('UPDATE accounts SET imap_backup_status = ? WHERE id = ?',
      [JSON.stringify({ ...detail, ...this.status, checkedAt: Date.now() }), this.account.id]);
    this.emit('changed', this.account.user_id);
    if (this.status.state === 'ok') this.emit('synced', this.account.id);
  }
}
