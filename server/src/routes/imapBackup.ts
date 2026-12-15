import type { FastifyInstance } from 'fastify';
import { Readable } from 'node:stream';
import { encrypt } from '../crypto.ts';
import { bumpState, one, q, run } from '../db.ts';
import { openBackupClient, selectableFolders } from '../imap/backup.ts';
import { syncManager, type AccountRow } from '../imap/sync.ts';
import { isViewing } from '../mode.ts';
import { getBlob } from '../s3.ts';
import { broadcast } from '../ws.ts';
import { uid } from './util.ts';

interface SourceInput {
  name?: string;
  user?: string;
  host?: string;
  port?: number;
  secure?: boolean;
  password?: string;
  folders?: string[] | null;
  interval?: number;
  enabled?: boolean;
  showNotifications?: boolean;
}

function preferences(body: SourceInput) {
  const minutes = body.interval ?? 30;
  if (!Number.isInteger(minutes) || minutes < 5 || minutes > 1440) {
    throw Object.assign(new Error('Choose a sync interval from 5 to 1440 minutes.'), { statusCode: 400 });
  }
  const folders = body.folders ?? null;
  if (folders !== null && (!Array.isArray(folders) || !folders.length || folders.length > 1000 ||
      folders.some((folder) => typeof folder !== 'string' || !folder || folder.length > 1024 || folder.includes('\0')))) {
    throw Object.assign(new Error('Select one or more IMAP folders, or select all folders.'), { statusCode: 400 });
  }
  return { minutes, folders: folders ? [...new Set(folders)] : null };
}

function connection(body: SourceInput) {
  const host = body.host?.trim() ?? '';
  const user = body.user?.trim() ?? '';
  const port = body.port ?? 993;
  if (!/^[a-z0-9.:-]+$/i.test(host) || !user || !body.password || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw Object.assign(new Error('Enter the IMAP hostname, port, username and password.'), { statusCode: 400 });
  }
  return { imap_host: host, imap_port: port, imap_secure: body.secure !== false, imap_user: user,
    imap_pass_enc: encrypt(host.toLowerCase() === 'imap.gmail.com' ? body.password.replace(/\s/g, '') : body.password), kind: 'imap' } as AccountRow;
}

function lookup(userId: number, id: number) {
  return one<AccountRow>("SELECT * FROM accounts WHERE id = ? AND user_id = ? AND inbound_kind = 'imap_backup'", [id, userId]);
}

interface ExportRow { id: number; date: number; s3_key: string | null; gmail_folder_roles: string[]; unread: boolean; flagged: boolean; labels: string[] }
const GMAIL_FOLDER: Record<string, string> = { inbox: 'Inbox', sent: 'Sent', drafts: 'Drafts', archive: 'Archived', junk: 'Spam', trash: 'Bin', scheduled: 'Scheduled' };

async function* exportMbox(accountId: number) {
  let after = 0;
  for (;;) {
    const rows = await q<ExportRow>(`
      SELECT m.id, m.date, m.s3_key, m.gmail_folder_roles, m.unread, m.flagged,
        ARRAY(SELECT l.name FROM labels l JOIN message_labels ml ON ml.label_id = l.id WHERE ml.message_id = m.id ORDER BY l.name) AS labels
      FROM messages m WHERE m.account_id = ? AND m.id > ? ORDER BY m.id LIMIT 100
    `, [accountId, after]);
    if (!rows.length) break;
    for (const row of rows) {
      if (!row.s3_key) throw new Error(`Message ${row.id} has no original email to export.`);
      const raw = await getBlob(row.s3_key);
      const labels = [...row.labels, ...(row.gmail_folder_roles ?? []).map((role) => GMAIL_FOLDER[role]).filter(Boolean)];
      if (row.unread) labels.push('Unread');
      if (row.flagged) labels.push('Starred');
      const date = new Date(row.date).toUTCString().replace(/^(\w{3}), (\d{2}) (\w{3}) (\d{4}) (\S+) GMT$/, '$1 $3 $2 $5 $4 +0000');
      const header = `X-Gmail-Labels: ${labels.map((label) => '"' + label.replace(/[\r\n\x00]/g, ' ').replace(/"/g, '""') + '"').join(',')}\r\n`;
      yield Buffer.from(`From backup@seamless.local ${date}\r\n${header}`);
      // Latin-1 maps bytes one-to-one so escaping MBOX envelope lines preserves the MIME.
      yield Buffer.from(raw.toString('latin1').replace(/^>*From /gm, '>$&'), 'latin1');
      yield Buffer.from(raw.at(-1) === 10 ? '\r\n' : '\r\n\r\n');
      after = row.id;
    }
  }
}

export function register(app: FastifyInstance): void {
  app.addHook('preHandler', async (req, reply) => {
    if (req.routeOptions.url?.startsWith('/api/imap-backups') && !isViewing()) {
      return reply.code(409).send({ error: 'IMAP backup sources are available in Viewing mode.' });
    }
  });

  app.get('/api/imap-backups', async (req) => {
    const accounts = await q<AccountRow>("SELECT * FROM accounts WHERE user_id = ? AND inbound_kind = 'imap_backup' ORDER BY id", [uid(req)]);
    return accounts.map((account) => {
      const status = syncManager.status(account.id);
      return {
        id: account.id, name: account.name, user: account.imap_user, host: account.imap_host, port: account.imap_port,
        secure: account.imap_secure, enabled: account.enabled, folders: account.imap_backup_folders ?? null,
        interval: account.imap_backup_interval, showNotifications: account.show_notifications,
        ...status,
        lastSyncAt: status.lastSyncAt ?? account.imap_backup_status?.lastSyncAt ?? null,
        lastError: status.lastError || account.imap_backup_status?.lastError || '',
        checkedAt: account.imap_backup_status?.checkedAt ?? null,
        syncedFolders: account.imap_backup_status?.folders ?? 0,
        skipped: account.imap_backup_status?.skipped ?? [],
      };
    });
  });

  app.post('/api/imap-backups/folders', async (req, reply) => {
    const body = (req.body ?? {}) as SourceInput & { id?: number };
    const account = body.id ? await lookup(uid(req), body.id) : connection(body);
    if (!account) return reply.code(404).send({ error: 'IMAP backup source not found.' });
    const password = body.id && body.password;
    const testAccount = password
      ? { ...account, imap_pass_enc: encrypt(account.imap_host.toLowerCase() === 'imap.gmail.com' ? password.replace(/\s/g, '') : password) }
      : account;
    const client = await openBackupClient(testAccount);
    try {
      await client.connect();
      return { folders: selectableFolders(await client.list()).map(({ path }) => path) };
    } catch (error) {
      return reply.code(400).send({ error: error instanceof Error ? error.message : 'Could not list the IMAP folders.' });
    } finally {
      await client.logout().catch(() => {});
      client.close();
    }
  });

  app.post('/api/imap-backups', async (req, reply) => {
    const body = (req.body ?? {}) as SourceInput;
    const spec = connection(body);
    const { folders, minutes } = preferences(body);
    const userId = uid(req);
    const account = await one<{ id: number }>(`
      INSERT INTO accounts(
        user_id, name, email, imap_host, imap_port, imap_secure, imap_user, imap_pass_enc,
        smtp_host, smtp_port, smtp_user, smtp_pass_enc, enabled, sent_copy, inbound_kind,
        imap_backup_folders, imap_backup_interval, created_at, show_notifications
      ) VALUES (?,?,?,?,?,?,?,?,'',0,'','',true,false,'imap_backup',?,?,?,?)
      ON CONFLICT DO NOTHING RETURNING id
    `, [
      userId, body.name?.trim() || spec.imap_user, spec.imap_user, spec.imap_host, spec.imap_port, spec.imap_secure,
      spec.imap_user, spec.imap_pass_enc, folders, minutes, Date.now(), body.showNotifications !== false,
    ]);
    if (!account) return reply.code(409).send({ error: 'This IMAP source is already connected.' });
    await syncManager.restartAccount(account.id);
    await bumpState();
    broadcast({ type: 'stateChange' }, userId);
    return { id: account.id };
  });

  app.put<{ Params: { id: string } }>('/api/imap-backups/:id', async (req, reply) => {
    const account = await lookup(uid(req), Number(req.params.id));
    if (!account) return reply.code(404).send({ error: 'IMAP backup source not found.' });
    const body = (req.body ?? {}) as SourceInput;
    const { folders, minutes } = preferences({
      interval: body.interval ?? account.imap_backup_interval,
      folders: body.folders === undefined ? account.imap_backup_folders : body.folders,
    });
    await run(`
      UPDATE accounts SET name = ?, enabled = ?, imap_backup_folders = ?, imap_backup_interval = ?, imap_pass_enc = ? WHERE id = ?
    `, [body.name?.trim() || account.name, body.enabled ?? account.enabled, folders, minutes,
      body.password ? encrypt(account.imap_host.toLowerCase() === 'imap.gmail.com' ? body.password.replace(/\s/g, '') : body.password) : account.imap_pass_enc, account.id]);
    await syncManager.restartAccount(account.id);
    return { ok: true };
  });

  app.post<{ Params: { id: string } }>('/api/imap-backups/:id/sync', async (req, reply) => {
    const account = await lookup(uid(req), Number(req.params.id));
    if (!account) return reply.code(404).send({ error: 'IMAP backup source not found.' });
    if (!account.enabled) return reply.code(409).send({ error: 'Resume this backup before syncing.' });
    syncManager.kick(account.id);
    return { ok: true };
  });

  app.get<{ Params: { id: string } }>('/api/imap-backups/:id/export.mbox', async (req, reply) => {
    const account = await lookup(uid(req), Number(req.params.id));
    if (!account) return reply.code(404).send({ error: 'IMAP backup source not found.' });
    return reply.header('Content-Disposition', `attachment; filename="seamless-imap-${account.id}.mbox"`)
      .header('Cache-Control', 'no-store').type('application/mbox').send(Readable.from(exportMbox(account.id)));
  });
}
