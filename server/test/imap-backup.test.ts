import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Readable } from 'node:stream';
import { ImapFlow, type FetchMessageObject, type ListResponse, type MailboxObject } from 'imapflow';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { blobStore, makeAccount, makeMailbox, ingest, rawEmail, resetDb, TEST_USER } from './helpers.ts';
import { makeApp, login, resetLimiters } from './app.ts';
import { one, q, run } from '../src/db.ts';
import { syncImapBackup, type BackupClient } from '../src/imap/backup.ts';
import { syncManager, type AccountRow } from '../src/imap/sync.ts';
import { setStoredMode } from '../src/mode.ts';
import { getEmails, queryEmails, destroyEmail, moveEmail } from '../src/mail/store.ts';
import { startImapFacade } from '../src/facade/imap.ts';
import { createAppPassword } from '../src/facade/auth.ts';
import { getBlob, setMailStore, mailStoreConfig, backupStore } from '../src/s3.ts';
import { createBackup, restoreBackup } from '../src/backup/engine.ts';
import { readMbox, takeoutMetadata } from '../src/import/gmailTakeout.ts';

interface Folder { specialUse?: string; validity?: bigint; messages: FetchMessageObject[]; fail?: boolean }
function fixture(folders: Record<string, Folder>) {
  let active: Folder | undefined;
  const locks: { path: string; readOnly: boolean | undefined }[] = [];
  const downloads: number[] = [];
  const client: BackupClient = {
    async connect() {}, async logout() {}, close() {},
    async list() {
      return Object.entries(folders).map(([path, folder]) => ({
        path, name: path.split('/').at(-1), flags: new Set<string>(), specialUse: folder.specialUse,
      })) as ListResponse[];
    },
    async getMailboxLock(path, options) {
      if (typeof path !== "string") throw new Error("Expected a listed folder path.");
      locks.push({ path, readOnly: options?.readOnly });
      active = folders[path];
      return { path, release: () => { active = undefined; } };
    },
    get mailbox() { return active ? { exists: active.messages.length, uidValidity: active.validity ?? 1n } as MailboxObject : false; },
    async *fetch() {
      if (active?.fail) throw new Error('connection lost reading this folder');
      for (const message of active?.messages ?? []) yield { ...message, source: undefined };
    },
    async fetchAll(range) {
      const uids = range as number[];
      downloads.push(...uids);
      return active?.messages.filter((message) => uids.includes(message.uid)) ?? [];
    },
  };
  return { client, locks, downloads };
}
const message = (uid: number, subject: string, opts: { key?: string; labels?: string[]; flags?: string[] } = {}): FetchMessageObject => ({
  seq: uid, uid, emailId: opts.key, labels: new Set(opts.labels),
  flags: new Set(opts.flags), source: rawEmail({ from: 'sender@example.test', to: 'owner@example.test', subject, body: 'First line\r\nFrom example Sat Dec 05 10:00:00 2026\r\nFinal line' }),
  internalDate: new Date('2026-12-05T10:00:00Z'),
});
const accountRow = (id: number) => one<AccountRow>('SELECT * FROM accounts WHERE id = ?', [id]);
const totals = async (role: string) => (await queryEmails(TEST_USER, { filter: { inMailbox: `u:${role}` }, limit: 50, position: 0 })).total;

let account: AccountRow;
const app = await makeApp();
afterAll(() => app.close());
beforeEach(async () => {
  await resetDb(); resetLimiters(); blobStore.clear();
  const id = await makeAccount('owner@example.test');
  await run("UPDATE accounts SET inbound_kind = 'imap_backup', enabled = false WHERE id = ?", [id]);
  account = (await accountRow(id))!;
  await setStoredMode('viewing');
});

describe('read-only backup acquisition', () => {
  it('preserves Gmail folders, deduplicates memberships, downloads originals once, and indexes labels', async () => {
    const inbox = message(1, 'Invoice search', { key: 'gmail-1', labels: ['Receipts', 'Projects/Client'] });
    const folders = {
      INBOX: { messages: [inbox] },
      '[Gmail]/All Mail': { specialUse: '\\All', messages: [{ ...inbox, uid: 11 }, message(12, 'Archived', { key: 'gmail-2' })] },
      '[Gmail]/Sent Mail': { specialUse: '\\Sent', messages: [message(20, 'Sent', { key: 'gmail-3', flags: ['\\Seen'] })] },
      '[Gmail]/Drafts': { specialUse: '\\Drafts', messages: [message(30, 'Draft', { key: 'gmail-4' })] },
      '[Gmail]/Spam': { specialUse: '\\Junk', messages: [message(40, 'Spam', { key: 'gmail-5' })] },
      '[Gmail]/Trash': { specialUse: '\\Trash', messages: [message(50, 'Trash', { key: 'gmail-6' })] },
      Receipts: { messages: [{ ...inbox, uid: 60 }] },
    };
    const f = fixture(folders);
    expect(await syncImapBackup(account, f.client)).toEqual({ folders: 7, skipped: [], errors: [] });
    expect(f.locks.every(({ readOnly }) => readOnly)).toBe(true);
    expect(f.downloads).toHaveLength(6);
    expect(blobStore.size).toBe(6);
    expect((await q('SELECT id FROM messages')).length).toBe(6);
    for (const role of ['inbox', 'archive', 'sent', 'drafts', 'junk', 'trash']) expect(await totals(role)).toBe(1);
    const matches = await queryEmails(TEST_USER, { filter: { inMailbox: 'u:inbox', text: 'Invoice search', notKeyword: '$seen' }, position: 0, limit: 10 });
    const [email] = await getEmails(TEST_USER, matches.ids);
    expect(email).toMatchObject({ imapBackup: true, sourceMissing: false, mailboxRoles: ['inbox'] });
    expect((await q<{ name: string }>('SELECT name FROM labels ORDER BY name')).map(({ name }) => name)).toEqual(['Projects/Client', 'Receipts']);
    const draft = await one<{ draft: boolean }>("SELECT draft FROM messages WHERE subject = 'Draft'");
    expect(draft?.draft).toBe(true);
    await syncImapBackup(account, f.client);
    expect(f.downloads).toHaveLength(6);
    expect((await q('SELECT id FROM op_queue')).length).toBe(0);
  });

  it('reads originals through a real IMAP connection without changing upstream flags', async () => {
    const origin = await makeAccount('remote@example.test');
    const mailbox = await makeMailbox(origin, 'INBOX', 'inbox');
    const source = message(1, 'Real IMAP round trip');
    const original = await ingest(origin, mailbox, source.source!);
    const token = await createAppPassword(TEST_USER, 'Local IMAP test', ['imap']);
    await setStoredMode('live'); // The fixture server emulates a separate upstream mail server.
    const server = startImapFacade(0)!;
    await once(server, 'listening');
    const client = new ImapFlow({
      host: '127.0.0.1', port: (server.address() as AddressInfo).port, secure: false, logger: false,
      auth: { user: 'test@local', pass: token.secret }, disableAutoIdle: true,
    });
    const lock = vi.spyOn(client, 'getMailboxLock');
    try {
      await client.connect();
      const result = await syncImapBackup({ ...account, imap_backup_folders: ['INBOX'] }, client);
      expect(result.errors).toEqual([]);
      expect(lock).toHaveBeenCalledWith('INBOX', { readOnly: true });
      const archived = await one<{ s3_key: string; unread: boolean }>('SELECT s3_key, unread FROM messages WHERE account_id = ?', [account.id]);
      expect(archived?.unread).toBe(true);
      expect(await getBlob(archived!.s3_key)).toEqual(source.source);
      expect(await one('SELECT unread FROM messages WHERE id = ?', [original!.rowId])).toEqual({ unread: true });
      expect(await q('SELECT id FROM op_queue')).toHaveLength(0);
    } finally {
      await client.logout().catch(() => {});
      client.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('reconciles a move and a UIDVALIDITY reset, then keeps the last copy after upstream removal', async () => {
    const mail = message(1, 'Move and preserve');
    const folders: Record<string, Folder> = { INBOX: { messages: [mail] }, Work: { messages: [] } };
    const f = fixture(folders);
    await syncImapBackup(account, f.client);
    const original = await one<{ id: number; s3_key: string }>('SELECT id, s3_key FROM messages');
    folders.INBOX!.messages = [];
    folders.Work!.messages = [{ ...mail, uid: 15 }];
    await syncImapBackup(account, f.client);
    expect(await totals('inbox')).toBe(0);
    expect(await totals('archive')).toBe(1);
    expect(await one('SELECT id, s3_key, imap_backup_missing FROM messages')).toEqual({ ...original, imap_backup_missing: false });
    folders.Work = { validity: 99n, messages: [{ ...mail, uid: 1 }] };
    await syncImapBackup(account, f.client);
    expect(await one('SELECT id, s3_key, imap_backup_missing FROM messages')).toEqual({ ...original, imap_backup_missing: false });
    delete folders.Work;
    await syncImapBackup(account, f.client);
    expect(await one('SELECT id, s3_key, imap_backup_missing FROM messages')).toEqual({ ...original, imap_backup_missing: true });
    expect(blobStore.size).toBe(1);
    await expect(moveEmail(TEST_USER, `m${original!.id}`, 'u:trash')).rejects.toThrow('protected');
    await expect(destroyEmail(TEST_USER, `m${original!.id}`)).rejects.toThrow('protected');
  });

  it('reports partial failure without treating mail in a failed folder as deleted', async () => {
    account.imap_backup_folders = ['INBOX', 'Work'];
    const folders = { INBOX: { messages: [message(1, 'Inbox')] }, Work: { messages: [message(2, 'Work')], fail: false }, Hidden: { messages: [message(3, 'Unselected')] } };
    const f = fixture(folders);
    expect((await syncImapBackup(account, f.client)).skipped).toEqual(['Hidden']);
    folders.Work.fail = true;
    expect(await syncImapBackup(account, f.client)).toEqual({
      folders: 1, skipped: ['Hidden'], errors: ['Work: connection lost reading this folder'],
    });
    expect((await q('SELECT id FROM messages WHERE imap_backup_missing')).length).toBe(0);
    expect(f.downloads).toEqual([1, 2]);
  });

  it('retains message bytes and UID metadata across a full DB and object backup restore', async () => {
    const f = fixture({ INBOX: { messages: [message(1, 'Restored IMAP', { key: 'one', labels: ['Receipts'] })] } });
    await syncImapBackup(account, f.client);
    const key = (await one<{ s3_key: string }>('SELECT s3_key FROM messages'))!.s3_key;
    const raw = Buffer.from(blobStore.get(key)!);
    const previous = mailStoreConfig();
    try {
      const backup = await createBackup({ store: backupStore, includeEmails: true });
      expect(backup.tables.imap_backup_memberships).toBe(1);
      expect(backup.blobs?.mirrored).toBe(1);
      blobStore.delete(key);
      await run('DELETE FROM accounts WHERE id = ?', [account.id]);
      const restored = await restoreBackup(backup.key, { store: backupStore, mailFromMirror: true });
      expect(restored.blobs.ok).toBe(true);
      expect(await totals('inbox')).toBe(1);
      await syncImapBackup(account, f.client);
      expect(f.downloads).toEqual([1]);
      expect(await getBlob(key)).toEqual(raw);
    } finally {
      setMailStore(previous);
    }
  });

  it('exports a portable MBOX and blocks backup routes in live mode', async () => {
    const f = fixture({ INBOX: { messages: [message(1, 'Exported', { key: 'one', labels: ['Work'] })] } });
    await syncImapBackup(account, f.client);
    const cookie = await login(app);
    const url = `/api/imap-backups/${account.id}/export.mbox`;
    const response = await app.inject({ url, headers: { cookie } });
    expect(response.statusCode).toBe(200);
    const exported = [];
    for await (const item of readMbox(Readable.from([response.rawPayload]))) exported.push(item);
    expect(exported).toHaveLength(1);
    expect(takeoutMetadata(exported[0]!.raw)).toMatchObject({ labels: ['Work'], roles: ['inbox'] });
    expect(exported[0]!.raw.toString()).toContain('From example Sat Dec 05 10:00:00 2026');
    await setStoredMode('live');
    expect((await app.inject({ url, headers: { cookie } })).statusCode).toBe(409);
  });

  it('creates only an explicit backup source in Viewing mode and supports pausing it', async () => {
    const restart = vi.spyOn(syncManager, 'restartAccount').mockResolvedValue();
    try {
      const cookie = await login(app);
      const payload = { host: 'imap.gmail.com', port: 993, user: 'other@example.test', password: 'test-secret', folders: ['INBOX'], interval: 15 };
      expect((await app.inject({ method: 'POST', url: '/api/accounts', headers: { cookie }, payload })).statusCode).toBe(409);
      const response = await app.inject({ method: 'POST', url: '/api/imap-backups', headers: { cookie }, payload });
      expect(response.statusCode).toBe(200);
      const { id } = response.json();
      expect(await accountRow(id)).toMatchObject({ imap_backup_folders: ['INBOX'], inbound_kind: 'imap_backup' });
      expect((await app.inject({ method: 'POST', url: '/api/imap-backups', headers: { cookie }, payload })).statusCode).toBe(409);
      const list = await app.inject({ url: '/api/imap-backups', headers: { cookie } });
      expect(list.body).not.toContain('test-secret');
      expect(list.json()).toContainEqual(expect.objectContaining({ id, showNotifications: true }));
      expect((await app.inject({
        method: 'PUT', url: `/api/accounts/${id}/notifications`, headers: { cookie }, payload: { showNotifications: false },
      })).statusCode).toBe(200);
      expect((await app.inject({ url: '/api/imap-backups', headers: { cookie } })).json()).toContainEqual(
        expect.objectContaining({ id, showNotifications: false }),
      );
      expect((await app.inject({ method: 'PUT', url: `/api/imap-backups/${id}`, headers: { cookie }, payload: { enabled: false } })).statusCode).toBe(200);
      expect((await accountRow(id))?.enabled).toBe(false);
    } finally {
      restart.mockRestore();
    }
  });
});
