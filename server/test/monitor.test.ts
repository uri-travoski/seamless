import { once } from 'node:events';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ImapFlow, type FetchMessageObject, type MailboxObject, type SearchObject, type SequenceString } from 'imapflow';
import { blobStore, makeAccount, makeUser, rawEmail, resetDb, TEST_USER } from './helpers.ts';
import { login, makeApp, resetLimiters } from './app.ts';
import { one, q, run } from '../src/db.ts';
import { syncManager, type AccountRow } from '../src/imap/sync.ts';
import { categoryOverview, ensureBuiltinCategories, setAccountCategories } from '../src/mail/categories.ts';
import { listMailboxes, queryEmails } from '../src/mail/store.ts';

function remoteMail(uid: number, subject: string): FetchMessageObject {
  return {
    uid, seq: uid, flags: new Set(), envelope: { subject, from: [{ address: 'sender@example.test' }] },
    source: rawEmail({ messageId: `<${uid}-${subject.replaceAll(' ', '-')}@test>`, from: 'sender@example.test', to: 'test@local', subject }),
    internalDate: new Date('2026-12-03T10:00:00Z'),
  };
}

function provider(initialInbox = 70) {
  const folders = new Map<string, FetchMessageObject[]>([
    ['INBOX', Array.from({ length: initialInbox }, (_, i) => remoteMail(i + 1, `Inbox ${i + 1}`))],
    ...['Sent', 'Drafts', 'Trash', 'Junk', 'Scheduled', 'Archive', 'Clients'].map(
      (name): [string, FetchMessageObject[]] => [name, [remoteMail(35, `${name} history`)]],
    ),
  ]);
  const originals: [string, number][] = [];
  const searches: SearchObject[] = [];
  const readOnly: boolean[] = [];
  const active = new WeakMap<ImapFlow, string>();
  const view = (client: ImapFlow) => folders.get(active.get(client)!)!;
  const records = (client: ImapFlow, range: SequenceString | number[], byUid?: boolean) => {
    const all = view(client);
    if (!byUid) return [all[Number(range) - 1]].filter(Boolean);
    if (Array.isArray(range)) return all.filter((item) => range.includes(item.uid));
    const sequence = String(range);
    if (sequence.includes(':')) {
      const [from, to] = sequence.split(':');
      return all.filter((item) => item.uid >= Number(from) && (to === '*' || item.uid <= Number(to)));
    }
    return all.filter((item) => sequence.split(',').map(Number).includes(item.uid));
  };

  vi.spyOn(ImapFlow.prototype, 'connect').mockImplementation(async function (this: ImapFlow) { this.usable = true; });
  vi.spyOn(ImapFlow.prototype, 'close').mockImplementation(function (this: ImapFlow) { this.usable = false; });
  vi.spyOn(ImapFlow.prototype, 'logout').mockImplementation(async function (this: ImapFlow) { this.usable = false; });
  vi.spyOn(ImapFlow.prototype, 'list').mockImplementation(async () =>
    [...folders.keys()].map((path) => ({ path, name: path, flags: new Set() })) as Awaited<ReturnType<ImapFlow['list']>>);
  vi.spyOn(ImapFlow.prototype, 'getMailboxLock').mockImplementation(async function (this: ImapFlow, path, options) {
    const name = String(path);
    active.set(this, name);
    this.mailbox = { exists: view(this).length, uidValidity: 1n, uidNext: 1 } as MailboxObject;
    readOnly.push(!!options?.readOnly);
    return { path: name, release() {} };
  });
  vi.spyOn(ImapFlow.prototype, 'fetchOne').mockImplementation(async function (this: ImapFlow, range, _query, options) {
    return records(this, range, options?.uid)[0] ?? false;
  });
  vi.spyOn(ImapFlow.prototype, 'fetch').mockImplementation(async function* (this: ImapFlow, range, query, options) {
    for (const message of records(this, range as string | number[], options?.uid)) {
      if (query.source) originals.push([active.get(this)!, message.uid]);
      yield query.source ? message : { ...message, source: undefined };
    }
  });
  vi.spyOn(ImapFlow.prototype, 'fetchAll').mockImplementation(async function (this: ImapFlow, range) {
    return records(this, range as number[], true);
  });
  vi.spyOn(ImapFlow.prototype, 'search').mockImplementation(async function (this: ImapFlow, criteria) {
    searches.push(criteria);
    return records(this, criteria.uid ?? '1:*', true)
      .filter(({ envelope }) => !criteria.subject || envelope?.subject?.includes(criteria.subject)).map(({ uid }) => uid);
  });

  return { folders, originals, searches, readOnly };
}

const app = await makeApp();
afterAll(() => app.close());
beforeEach(async () => {
  await resetDb();
  resetLimiters();
  blobStore.clear();
});
afterEach(async () => {
  await syncManager.stopAll();
  vi.restoreAllMocks();
});

async function addMonitor() {
  await ensureBuiltinCategories(TEST_USER);
  const monitor = (await categoryOverview(TEST_USER)).categories.find(({ key }) => key === 'monitor')!;
  const id = await makeAccount('monitor@example.test');
  await setAccountCategories(TEST_USER, id, [monitor.id]);
  return { id, monitor, account: (await one<AccountRow>('SELECT * FROM accounts WHERE id = ?', [id]))! };
}

async function sync(account: AccountRow) {
  const event = once(syncManager, 'synced', { signal: AbortSignal.timeout(12_000) });
  await syncManager.startAccount(account);
  await event;
  await syncManager.stopAccount(account.id);
}

function cached(accountId: number, path: string) {
  return q<{ uid: number }>(`
    SELECT m.uid FROM messages m JOIN mailboxes mb ON mb.id = m.mailbox_id
    WHERE mb.account_id = ? AND mb.path = ? ORDER BY m.uid
  `, [accountId, path]);
}

describe('Monitor IMAP mailboxes', () => {
  it('seeds only 50 Inbox originals, acquires new UIDs in all folders, and prunes only the local cache', async () => {
    const remote = provider();
    const { id, account, monitor } = await addMonitor();
    await sync(account);
    expect(remote.originals).toHaveLength(50);
    expect(remote.originals.every(([path, uid]) => path === 'INBOX' && uid >= 21)).toBe(true);
    expect(monitor.icon).toBe('eye');

    const normal = await makeAccount('regular@example.test');
    const normalRow = (await one<AccountRow>('SELECT * FROM accounts WHERE id = ?', [normal]))!;
    await sync(normalRow);
    expect(await cached(normal, 'INBOX')).toHaveLength(70);
    expect(await cached(normal, 'Sent')).toHaveLength(1);

    for (const [name, messages] of remote.folders) {
      if (name === 'INBOX') messages.push(...Array.from({ length: 60 }, (_, i) => remoteMail(71 + i, `New mail ${i + 1}`)));
      else messages.push(remoteMail(37, `${name} new`));
    }
    remote.folders.set('New folder', [remoteMail(9, 'New folder arrival')]);

    const notifications: number[] = [];
    const onMail = (event: { accountId: number; rowId: number }) => { if (event.accountId === id) notifications.push(event.rowId); };
    syncManager.on('newMail', onMail);
    try { await sync(account); } finally { syncManager.off('newMail', onMail); }
    expect(notifications).toHaveLength(60);
    expect(await cached(id, 'INBOX')).toHaveLength(110);
    expect(await cached(id, 'Sent')).toEqual([{ uid: 37 }]);
    expect(await cached(id, 'Drafts')).toEqual([{ uid: 37 }]);
    expect(await cached(id, 'Clients')).toEqual([{ uid: 37 }]);
    expect(await cached(id, 'New folder')).toEqual([{ uid: 9 }]);

    const old = (await one<{ s3_key: string }>('SELECT s3_key FROM messages WHERE account_id = ? AND uid = 21', [id]))!.s3_key;
    await run('UPDATE messages SET created_at = 0 WHERE account_id = ?', [id]);
    await run('UPDATE accounts SET monitor_cleanup_at = 0 WHERE id = ?', [id]);
    await sync(account);
    expect(await q('SELECT id FROM messages WHERE account_id = ?', [id])).toHaveLength(100);
    expect(await cached(id, 'INBOX')).toHaveLength(93);
    expect((await cached(id, 'INBOX'))[0]).toEqual({ uid: 38 });
    expect(blobStore.has(old)).toBe(false);
    expect(remote.folders.get('INBOX')).toHaveLength(130);
    const fetches = remote.originals.length;
    await sync(account);
    expect(remote.originals).toHaveLength(fetches);
    expect((await categoryOverview(TEST_USER)).unifiedUnread).toBe(70);
    const filter = { inMailbox: 'u:inbox' };
    expect((await queryEmails(TEST_USER, { filter, position: 0, limit: 1 })).total).toBe(70);
    expect((await queryEmails(TEST_USER, { filter: { ...filter, scope: `category:${monitor.id}` }, position: 0, limit: 1 })).total).toBe(93);
    expect((await listMailboxes(TEST_USER)).find(({ id }) => id === 'u:inbox')?.totalEmails).toBe(70);
    const cookie = await login(app);
    const selected = await app.inject({
      method: 'PUT', url: `/api/mobile/notification-accounts/${id}`, headers: { cookie }, payload: { enabled: true },
    });
    expect(selected.json().enabled).toBe(true);
    const response = await app.inject({ url: '/api/notifications/unread-inbox-ids', headers: { cookie } });
    expect(response.statusCode).toBe(200);
    const [notificationId] = response.json().ids as string[];
    expect(await one('SELECT account_id FROM messages WHERE id = ?', [Number(notificationId.slice(1))])).toEqual({ account_id: id });
  });

  it('pages and searches uncached history read-only and checks folder authorization', async () => {
    const remote = provider(125);
    const { id, account } = await addMonitor();
    await sync(account);
    const inbox = (await one<{ id: number }>("SELECT id FROM mailboxes WHERE account_id = ? AND role = 'inbox'", [id]))!;
    const base = `/api/monitor/folders/${inbox.id}`;
    const cookie = await login(app);
    const read = (url: string) => app.inject({ url, headers: { cookie } });
    const page = (await read(base)).json();
    expect(page.items).toHaveLength(50);
    expect(page.items[0].uid).toBe(75);
    expect(page.next).toBe(26);
    const older = (await read(`${base}?before=${page.next}&validity=${page.validity}`)).json();
    expect(older.items).toHaveLength(25);
    expect(older.next).toBeNull();
    const search = (await read(`${base}?q=subject%3A%22Inbox%2025%22`)).json();
    expect(search.items.map((item: { uid: number }) => item.uid)).toEqual([25]);
    expect(remote.searches.at(-1)?.subject).toBe('Inbox 25');
    const preview = await read(`${base}/1/25`);
    expect(preview.json()).toMatchObject({ subject: 'Inbox 25', text: expect.stringContaining('hello body') });
    expect(remote.readOnly.slice(-4)).toEqual([true, true, true, true]);
    expect((await read(`${base}/2/25`)).statusCode).toBe(404);
    expect(await cached(id, 'INBOX')).toHaveLength(50);
    await makeUser('other@example.test');
    const outsider = await login(app, 'other@example.test');
    expect((await app.inject({ url: base, headers: { cookie: outsider } })).statusCode).toBe(404);
  });
});
