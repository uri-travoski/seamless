import type { PoolClient } from 'pg';
import { q, one, run, clientQuery, withTransaction } from './db.ts';
import { sha256 } from './crypto.ts';
import { getUserSetting } from './classify/settings.ts';
import { isViewing } from './mode.ts';
import { cleanProfile, contactToVcard, parseVcards, type ParsedContact, type PhoneEntry, type EmailEntry } from './addressbook/formats.ts';

/**
 * Outgoing recipient history supplies autocomplete. Kept contacts form the address book.
 */

const MACHINE_LOCAL = /(^|[._+-])(no-?reply|do-?not-?reply|donotreply|mailer-daemon|postmaster|bounce[s]?|notifications?)([._+-]|$)/;
/** Addresses nobody writes to by hand (T8.11: never auto-saved). */
export function isMachineAddress(email: string): boolean {
  const lc = email.trim().toLowerCase();
  const local = lc.split('@')[0] ?? '';
  return !lc.includes('@') || MACHINE_LOCAL.test(local) || lc.includes('no-reply') || lc.includes('noreply');
}

/** The user's own addresses: accounts (with aliases) and identities. */
export async function ownAddresses(userId: number): Promise<Set<string>> {
  const out = new Set<string>();
  for (const a of await q<{ email: string; aliases: string }>('SELECT email, aliases FROM accounts WHERE user_id = ?', [userId])) {
    out.add(a.email.toLowerCase());
    try { for (const al of JSON.parse(a.aliases || '[]')) out.add(String(al).toLowerCase()); } catch { /* bad json */ }
  }
  for (const i of await q<{ email: string }>('SELECT email FROM identities WHERE user_id = ?', [userId])) out.add(i.email.toLowerCase());
  return out;
}

export async function autoSaveEnabled(userId: number): Promise<boolean> {
  return (await getUserSetting(userId, 'contacts_auto_save')) !== 'false';
}
export async function autoSaveRepliers(userId: number): Promise<boolean> {
  return (await getUserSetting(userId, 'contacts_save_repliers')) !== 'false';
}

export interface UpsertResult { id: number; created: boolean }

/** Look up details only after an outgoing interaction, using the exact recipient address. */
async function recipientDetails(userId: number, email: string, name: string, findPhone: boolean) {
  const lead = await one<{ name: string | null; phone: string | null }>(
    'SELECT name, phone FROM leads WHERE user_id = ? AND lower(email) = ? ORDER BY (phone IS NOT NULL) DESC, updated_at DESC LIMIT 1', [userId, email]);
  const message = await one<{ from_name: string | null; s3_key: string | null; size: number }>(`
    SELECT m.from_name, m.s3_key, m.size FROM messages m JOIN mailboxes mb ON mb.id = m.mailbox_id
    WHERE m.user_id = ? AND m.from_addr = ? AND mb.role IS DISTINCT FROM 'junk'
      AND mb.role IS DISTINCT FROM 'trash' AND NOT m.is_newsletter AND m.list_unsubscribe IS NULL
    ORDER BY m.date DESC, m.id DESC LIMIT 1
  `, [userId, email]);
  let phone = findPhone ? lead?.phone ?? '' : '';
  if (findPhone && !phone && message?.s3_key && message.size <= 1024 * 1024) {
    try {
      const { getBlob } = await import('./s3.ts');
      const { simpleParser } = await import('mailparser');
      const { normaliseAuPhone } = await import('./leads/parse.ts');
      const parsed = await simpleParser(await getBlob(message.s3_key), { skipImageLinks: true });
      const signature = (parsed.text ?? '').split(/^(?:>|On .+ wrote:|-----Original Message-----|---------- Forwarded message ---------)/mi)[0]
        ?.split(/^-- *\r?$/m)[1] ?? '';
      const numbers = [...signature.matchAll(/^\s*(?:phone|tel(?:ephone)?|mobile|cell):[ 	]*(\+?[\d(][\d(). 	-]*\d)[ 	]*$/gim)]
        .map((match) => match[1].trim()).filter((value) => /^\d{8,15}$/.test(value.replace(/\D/g, '')))
        .map(normaliseAuPhone);
      if (new Set(numbers).size === 1) phone = numbers[0];
    } catch { /* Mail may have been removed while looking up the contact. */ }
  }
  return { name: name.trim() || lead?.name?.trim() || message?.from_name?.trim() || '', phone };
}

/** Record an outgoing interaction. A manually kept contact retains its own details. */
async function upsertSentContact(userId: number, email: string, name: string, when: number,
  opts: { existing?: 'touch'; counted?: Set<number>; own: Set<string>; accountId?: number }): Promise<UpsertResult | null> {
  const lc = email.trim().toLowerCase();
  if (isMachineAddress(lc)) return null;
  if (opts.own.has(lc)) return null;
  const existing = await one<{ id: number; display_name: string; phones_json: string; auto_created: boolean }>(`
    SELECT c.id, c.display_name, c.phones_json, c.auto_created FROM contacts c JOIN contact_emails ce ON ce.contact_id = c.id
    WHERE c.user_id = ? AND ce.email = ?
  `, [userId, lc]);
  const accountId = opts.accountId ?? null;
  if (existing) {
    if (opts.counted?.has(existing.id)) return null;
    const bump = opts.existing === 'touch' ? 'sent_count = GREATEST(sent_count, 1),' : 'sent_count = sent_count + 1,';
    const missingPhone = existing.auto_created && existing.phones_json === '[]';
    const details = existing.auto_created && ((!existing.display_name && !name) || missingPhone)
      ? await recipientDetails(userId, lc, name, missingPhone) : { name, phone: '' };
    await run(`
      UPDATE contacts SET ${bump}
        last_interaction_at = GREATEST(COALESCE(last_interaction_at, 0), ?),
        display_name = CASE WHEN auto_created AND display_name = '' THEN ? ELSE display_name END,
        phones_json = CASE WHEN auto_created AND phones_json = '[]' AND ? <> '' THEN ? ELSE phones_json END,
        account_id = COALESCE(account_id, (SELECT id FROM accounts WHERE id = ? AND user_id = ?)),
        updated_at = ?
      WHERE id = ?
    `, [when, details.name, details.phone, JSON.stringify([{ label: '', value: details.phone }]), accountId, userId, Date.now(), existing.id]);
    return { id: existing.id, created: false };
  }
  if (await one('SELECT 1 FROM contact_suppressed WHERE user_id = ? AND email = ?', [userId, lc])) return null;
  const details = await recipientDetails(userId, lc, name, true);
  return withTransaction(async (client) => {
    await clientQuery(client, 'SELECT pg_advisory_xact_lock(?, hashtext(?))', [userId, lc]);
    const [raced] = await clientQuery<{ id: number }>(client, `
      SELECT c.id FROM contacts c JOIN contact_emails ce ON ce.contact_id = c.id
      WHERE c.user_id = ? AND ce.email = ?
    `, [userId, lc]);
    if (raced) {
      if (!opts.existing) await clientQuery(client, 'UPDATE contacts SET sent_count = sent_count + 1, last_interaction_at = GREATEST(last_interaction_at, ?), updated_at = ? WHERE id = ?', [when, Date.now(), raced.id]);
      return { id: raced.id, created: false };
    }
    if ((await clientQuery(client, 'SELECT 1 FROM contact_suppressed WHERE user_id = ? AND email = ?', [userId, lc])).length) return null;
    const [contact] = await clientQuery<{ id: number }>(client, `
      INSERT INTO contacts(user_id, display_name, sent_count, last_interaction_at, auto_created, created_at, updated_at, account_id, phones_json)
      VALUES (?,?,1,?,true,?,?,(SELECT id FROM accounts WHERE id = ? AND user_id = ?),?) RETURNING id
    `, [userId, details.name, when, Date.now(), Date.now(), accountId, userId,
      JSON.stringify(details.phone ? [{ label: '', value: details.phone }] : [])]);
    await clientQuery(client, 'INSERT INTO contact_emails(contact_id, email, is_primary) VALUES (?,?,true)', [contact.id, lc]);
    return { id: contact.id, created: true };
  });
}

export interface SavedContact { id: number; name: string; email: string }

/**
 * Instant auto-save after a message was accepted for sending (T8.11): actual To/Cc/Bcc recipients, including the sender of the
 * message being replied to if it is an actual recipient. Returns only the contacts this call created (for the "Saved to contacts · Undo" toast).
 */
export async function autoSaveAfterSend(userId: number, recipients: { name?: string; email: string }[], when: number,
  reply?: { fromEmail: string; fromName: string; listMail: boolean } | null, accountId?: number): Promise<SavedContact[]> {
  if (isViewing() || !(await autoSaveEnabled(userId))) return [];
  const repliers = await autoSaveRepliers(userId);
  const own = await ownAddresses(userId);
  const replyFrom = reply?.fromEmail.trim().toLowerCase() ?? '';
  const created: SavedContact[] = [];
  const counted = new Set<number>();
  const seen = new Set<string>();
  for (const r of recipients) {
    const lc = r.email.trim().toLowerCase();
    if (!lc || seen.has(lc)) continue;
    seen.add(lc);
    // replying to a mailing list or "also save senders I reply to" switched off: the original sender is not saved
    if (reply && lc === replyFrom && (!repliers || reply.listMail)) continue;
    const res = await upsertSentContact(userId, lc, r.name || (lc === replyFrom ? reply?.fromName ?? '' : ''), when, { own, accountId, counted });
    if (res) counted.add(res.id);
    if (res?.created) created.push({ id: res.id, name: r.name ?? '', email: lc });
  }
  return created;
}

/** Undo an auto-save: removes only a contact that is still auto-created, and remembers the address so it is not re-added. */
export async function undoAutoSave(userId: number, contactId: number): Promise<boolean> {
  const c = await one<{ id: number; auto_created: boolean }>('SELECT id, auto_created FROM contacts WHERE id = ? AND user_id = ?', [contactId, userId]);
  if (!c || !c.auto_created) return false;
  const emails = await q<{ email: string }>('SELECT email FROM contact_emails WHERE contact_id = ?', [contactId]);
  for (const e of emails) await run('INSERT INTO contact_suppressed(user_id, email, created_at) VALUES (?,?,?) ON CONFLICT DO NOTHING', [userId, e.email, Date.now()]);
  await run('DELETE FROM contacts WHERE id = ? AND user_id = ?', [contactId, userId]);
  return true;
}

/**
 * Safety net: recipients of mail sent from other clients. Creates missing contacts only
 * (the instant path already counted mail sent from Seamless). `userId` + `full` is the manual "Rebuild from mail".
 */
export async function harvestContacts(opts: { userId?: number; full?: boolean } = {}): Promise<number> {
  if (isViewing()) return 0;
  const lastRow = await one<{ value: string }>("SELECT value FROM settings WHERE key = 'contacts_harvested_to'");
  const since = opts.full ? 0 : Number(lastRow?.value ?? 0);
  const now = Date.now();
  let n = 0;
  const enabled = new Map<number, boolean>();
  const owns = new Map<number, Set<string>>();
  const mine = new Set<number>();
  const ok = async (userId: number) => {
    if (!enabled.has(userId)) {
      // the manual rebuild is an explicit request, so it ignores the auto-save switch
      enabled.set(userId, opts.full ? true : await autoSaveEnabled(userId));
      owns.set(userId, await ownAddresses(userId));
    }
    return enabled.get(userId)!;
  };
  const touch = async (userId: number, accountId: number, email: string, name: string, date: number) => {
    const r = await upsertSentContact(userId, email, name, date, { existing: 'touch', own: owns.get(userId)!, accountId });
    if (!r) return;
    if (r.created) mine.add(r.id);
    else if (mine.has(r.id)) await run(`UPDATE contacts SET sent_count = sent_count + 1 WHERE id = ?`, [r.id]);
    n++;
  };

  const sent = await q<any>(`
    SELECT m.user_id, m.account_id, m.to_json, m.cc_json, m.date FROM messages m
    JOIN mailboxes mb ON mb.id = m.mailbox_id
    WHERE mb.role = 'sent' AND m.created_at > ? ${opts.userId ? 'AND m.user_id = ?' : ''} ORDER BY m.date LIMIT 2000
  `, opts.userId ? [since, opts.userId] : [since]);
  for (const s of sent) {
    if (!(await ok(s.user_id))) continue;
    for (const a of [...JSON.parse(s.to_json), ...JSON.parse(s.cc_json)] as { name: string; email: string }[]) {
      await touch(s.user_id, s.account_id, a.email, a.name ?? '', s.date);
    }
  }

  if (!opts.full) await run(`INSERT INTO settings(key, value) VALUES('contacts_harvested_to', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`, [String(now)]);
  return n;
}

export function startContactHarvest(): void {
  setInterval(() => { void harvestContacts().catch((e) => console.error('[contacts]', e?.message ?? e)); }, 10 * 60_000);
  setTimeout(() => { void harvestContacts().catch(() => {}); }, 20_000);
}

// ---------- list + vCard ----------

export interface ContactRow {
  id: number; account_id: number | null; display_name: string; org: string; notes: string;
  sent_count: number; received_count: number; last_interaction_at: number | null;
  manually_trusted?: boolean; auto_created: boolean; hidden: boolean; updated_at: number; no_business_guard: boolean;
  profile?: unknown;
  phones_json?: string;
  emails?: string[];
  emailsDetail?: { email: string; label: string; primary: boolean }[];
  phones?: PhoneEntry[];
  groupIds?: number[];
  groups?: string[];
}

export async function listContacts(userId: number, includeHidden = false, scope?: { ids: number[]; client?: PoolClient }): Promise<ContactRow[]> {
  const query = <T>(sql: string, args: unknown[]) => scope?.client ? clientQuery<T>(scope.client, sql, args) : q<T>(sql, args);
  const rows = await query<ContactRow>(`
    SELECT * FROM contacts WHERE user_id = ? ${includeHidden ? '' : 'AND hidden = false'} ${scope ? 'AND id = ANY(?)' : ''}
    ORDER BY GREATEST(sent_count, received_count) DESC, display_name
  `, scope ? [userId, scope.ids] : [userId]);
  if (!rows.length) return [];
  const ids = rows.map((row) => row.id);
  const emails = await query<{ contact_id: number; email: string; label: string; is_primary: boolean }>(`
    SELECT ce.contact_id, ce.email, ce.label, ce.is_primary FROM contact_emails ce
    WHERE ce.contact_id = ANY(?) ORDER BY ce.is_primary DESC, ce.email
  `, [ids]);
  const byId = new Map<number, { email: string; label: string; primary: boolean }[]>();
  for (const e of emails) {
    if (!byId.has(e.contact_id)) byId.set(e.contact_id, []);
    byId.get(e.contact_id)!.push({ email: e.email, label: e.label, primary: e.is_primary });
  }
  const gm = await query<{ contact_id: number; group_id: number; name: string }>(`
    SELECT m.contact_id, g.id AS group_id, g.name FROM contact_group_members m JOIN contact_groups g ON g.id = m.group_id WHERE g.user_id = ? AND m.contact_id = ANY(?) ORDER BY g.name
  `, [userId, ids]);
  const gById = new Map<number, { id: number; name: string }[]>();
  for (const g of gm) { if (!gById.has(g.contact_id)) gById.set(g.contact_id, []); gById.get(g.contact_id)!.push({ id: g.group_id, name: g.name }); }
  return rows.map((r) => {
    let phones: PhoneEntry[] = [];
    try { phones = JSON.parse(r.phones_json || '[]'); } catch { /* bad json */ }
    const det = byId.get(r.id) ?? [];
    return { ...r, emails: det.map((e) => e.email), emailsDetail: det, phones,
      groupIds: (gById.get(r.id) ?? []).map((g) => g.id), groups: (gById.get(r.id) ?? []).map((g) => g.name) };
  });
}

export function contactEtag(c: ContactRow): string {
  return sha256(`${c.id}:${c.updated_at}`).slice(0, 16);
}

export function rowToExport(c: ContactRow): ParsedContact & { id: number; updatedAt: number } {
  return {
    id: c.id, updatedAt: c.updated_at, displayName: c.display_name, org: c.org, notes: c.notes,
    emails: (c.emailsDetail ?? (c.emails ?? []).map((email) => ({ email, label: '', primary: false }))).map((e) => ({ email: e.email, label: e.label })),
    phones: c.phones ?? [], groups: c.groups ?? [], profile: c.profile ? cleanProfile(c.profile) : undefined,
  };
}

/** vCard 3.0 (groups as CATEGORIES, phones as TEL) — also what CardDAV serves. */
export function contactToVcf(c: ContactRow): string {
  return contactToVcard(rowToExport(c), `seamless-contact-${c.id}`);
}

/** vCard 2.1/3.0/4.0 parse. `emails` are plain strings for older callers; see parseVcards for the rich form. */
export function parseVcf(text: string): { displayName: string; org: string; notes: string; emails: string[]; phones: PhoneEntry[]; groups: string[]; emailEntries: EmailEntry[] }[] {
  return parseVcards(text).map((c) => ({ displayName: c.displayName, org: c.org, notes: c.notes, emails: c.emails.map((e) => e.email), phones: c.phones, groups: c.groups, emailEntries: c.emails }));
}
