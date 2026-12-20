import { randomBytes } from 'node:crypto';
import { detectRecipient } from '../../mail/recipient.ts';
import type { AccountRow } from '../../imap/sync.ts';

const PROBE_LIFETIME = 15 * 60_000;
const RETEST_DELAY = 30_000;
const SUBJECT_PREFIX = 'Seamless catch-all verification ';
const probes = new Map<number, CatchAllProbe>();

function sourceSettings(account: AccountRow) {
  return JSON.stringify([account.inbound_kind, account.email,
    account.imap_host, account.imap_port, account.imap_secure, account.imap_user, account.imap_pass_enc,
    account.pop3_host, account.pop3_port, account.pop3_secure, account.pop3_user, account.pop3_pass_enc]);
}

interface CatchAllProbe {
  domain: string;
  token: string;
  address: string;
  intakeEmail: string;
  subject: string;
  settings: string;
  sentAt: number;
  state: 'waiting' | 'verified' | 'recipient-mismatch';
}

export function startedTooRecently(accountId: number): boolean {
  const probe = probes.get(accountId);
  return !!probe && Date.now() - probe.sentAt < RETEST_DELAY;
}

export function beginCatchAllProbe(account: AccountRow, domain: string): CatchAllProbe {
  const now = Date.now();
  for (const [id, probe] of probes) {
    if (now - probe.sentAt >= PROBE_LIFETIME) probes.delete(id);
  }
  const token = randomBytes(16).toString('hex');
  const probe: CatchAllProbe = {
    domain, token, address: `seamless-check-${token}@${domain}`, subject: SUBJECT_PREFIX + token,
    intakeEmail: account.email, settings: sourceSettings(account), sentAt: now, state: 'waiting',
  };
  probes.set(account.id, probe);
  return probe;
}

export function catchAllProbe(account: AccountRow, token: string): CatchAllProbe | undefined {
  const probe = probes.get(account.id);
  if (probe?.token !== token || Date.now() - probe.sentAt >= PROBE_LIFETIME || probe.settings !== sourceSettings(account)) return;
  return probe;
}

export function clearCatchAllProbe(accountId: number, token: string): void {
  if (probes.get(accountId)?.token === token) probes.delete(accountId);
}

/** Called as a provider Inbox is synced. A Sent copy or delivery to another mailbox cannot verify the source. */
export function observeCatchAllProbe(accountId: number, subject: string | undefined, raw: Buffer): boolean {
  const probe = probes.get(accountId);
  if (!probe || subject !== probe.subject || Date.now() - probe.sentAt >= PROBE_LIFETIME) return false;
  const recipient = detectRecipient(raw, [probe.address], [probe.domain], probe.intakeEmail);
  if (recipient?.address === probe.address) probe.state = 'verified';
  else if (probe.state !== 'verified') probe.state = 'recipient-mismatch';
  return true;
}
