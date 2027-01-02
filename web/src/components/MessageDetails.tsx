import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { ApiEmail, ApiEmailBody, ApiOpen, ApiOpenReport } from '@seamless/shared';
import { fetchOpenReport, queryEmailPage } from '../api/client.ts';
import { AccountIcon, CaretRightIcon, CopyIcon, EnvelopeIcon, ExternalIcon, EyeIcon } from '../icons.tsx';
import { actions } from '../state/actions.ts';
import { toast } from '../toast.ts';
import { displayLocale, displayZone, dayKey } from '../displayTime.ts';
import { navigate } from '../router.ts';
import { useMail } from '../state/mail.ts';
import { useShared } from '../state/shared.ts';
import PrivateReaderNote from './PrivateReaderNote.tsx';
import MessageActivity from './MessageActivity.tsx';
import SenderContact, { useMessageContact } from './SenderContact.tsx';
import { WhyLine } from './WhyLine.tsx';

const dateFormat = (date: Date) => new Intl.DateTimeFormat(displayLocale(), { timeZone: displayZone(), day: 'numeric', month: 'short', year: 'numeric' }).format(date);
const shortTime = (date: number) => new Intl.DateTimeFormat(displayLocale(), { timeZone: displayZone(), hour: 'numeric', minute: '2-digit' }).format(date);
const preciseTime = (date: Date) => new Intl.DateTimeFormat(displayLocale(), { timeZone: displayZone(), hour: 'numeric', minute: '2-digit', second: '2-digit' }).format(date);
const formatOpenTime = (value: string | number) => `${dateFormat(new Date(value))}, ${shortTime(new Date(value).getTime())}`;

function clientName(client: string) {
  return client === 'Gmail (Google image proxy)' ? 'Gmail Image Proxy' : client;
}

function proxyNetwork(ip: string) {
  if (/^(\d{1,3}\.){3}\d{1,3}$/.test(ip)) return ip.replace(/\d+$/, 'xxx');
  return ip; // Retain other formats as provided by the server.
}

function groupOpens(opens: ApiOpen[]) {
  const groups: ApiOpen[][] = [];
  const proxyGroups = new Map<string, ApiOpen[]>();
  for (const open of opens) {
    if (!open.proxied) {
      groups.push([open]);
      continue;
    }
    const key = JSON.stringify([Math.floor(open.ts / 60_000), clientName(open.client), proxyNetwork(open.ip)]);
    const group = proxyGroups.get(key);
    if (group) group.push(open);
    else {
      const next = [open];
      proxyGroups.set(key, next);
      groups.push(next);
    }
  }
  return groups;
}

function RecordedOpens({ opens }: { opens: ApiOpen[] }) {
  const today = dayKey(new Date());
  return (
    <div className="recorded-opens">
      <h4>Recorded Opens</h4>
      <div className="message-open-log">
        {groupOpens(opens).map(([first, ...rest], groupIndex) => {
          const grouped = rest.length > 0;
          const date = dateFormat(new Date(first.ts));
          const groupTime = `${dayKey(new Date(first.ts)) === today ? 'Today' : date}, ${shortTime(first.ts)}`;
          return (
            <div className="open-group" key={groupIndex}>
              {grouped && <div className="open-group-summary">
                <strong><time dateTime={new Date(first.ts).toISOString()}>{groupTime}</time> — {rest.length + 1} automated opens ({clientName(first.client)})</strong>
                {first.ip && <span>{proxyNetwork(first.ip)} ({rest.length + 1} instances)</span>}
              </div>}
              <ol className="open-timeline" aria-label={grouped ? `Opens from ${clientName(first.client)}` : 'Recorded open'}>
                {[first, ...rest].map((open, index) => (
                  <li key={index}>
                    <div className="open-event">
                      <time dateTime={new Date(open.ts).toISOString()} title={formatOpenTime(open.ts)}>{grouped ? shortTime(open.ts) : formatOpenTime(open.ts)}</time>
                      <span aria-hidden="true">·</span>
                      <span className="open-client" title={clientName(open.client)}>{clientName(open.client)}</span>
                      {open.proxied && <span className="open-kind">Probable automatic</span>}
                    </div>
                    {!grouped && (open.recipient || open.ip) && <div className="open-event-detail">
                      {[open.recipient, open.proxied ? proxyNetwork(open.ip) : open.ip].filter(Boolean).join(' · ')}
                    </div>}
                  </li>
                ))}
              </ol>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export type MessageDetailSection = 'note' | 'activity' | 'metadata' | 'tracking';

function OpenTracking({ email, focus }: { email: ApiEmail; focus: boolean }) {
  const [report, setReport] = useState<ApiOpenReport>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const hasOpens = email.openCount > 0 || (email.autoOpenCount ?? 0) > 0;

  useEffect(() => {
    if (focus) heading.current?.focus();
  }, [focus]);
  useEffect(() => {
    if (!hasOpens) return;
    let current = true;
    setFailed(false);
    void fetchOpenReport(email.id)
      .then((value) => { if (current) setReport(value); })
      .catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [hasOpens, email.id, email.openCount, email.autoOpenCount, attempt]);

  return (
    <section className="message-detail-block message-open-info">
      <h3 ref={heading} tabIndex={-1}><EyeIcon size={16} /> Message Open Info</h3>
      <dl className="open-totals">
        <div><dt>Estimated opens</dt><dd>{email.openCount}</dd></div>
        <div><dt title="Likely automatic opens">Auto opens</dt><dd>{email.autoOpenCount ?? 0}</dd></div>
      </dl>
      {email.lastOpenAt && (
        <p className="last-message-open">
          <span>Last estimated open</span>
          <time dateTime={email.lastOpenAt}>{formatOpenTime(email.lastOpenAt)}</time>
        </p>
      )}
      <p className="dim">Image requests are estimates. They do not confirm that someone read the message.</p>
      {!hasOpens && <p className="dim">No opens recorded yet.</p>}
      {hasOpens && failed && <p role="status">Could not load opens. <button className="btn ghost small" onClick={() => setAttempt((n) => n + 1)}>Retry</button></p>}
      {hasOpens && !report && !failed && <p role="status">Loading opens…</p>}
      {hasOpens && !!report?.opens.length && <RecordedOpens opens={report.opens} />}
      <button className="message-open-report" onClick={() => actions.openReport(email.id)}>View full activity report <ExternalIcon size={13} /></button>
    </section>
  );
}

function RecipientContact({ person, accountId }: { person: ApiEmail['to'][number]; accountId: number }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="recipient-contact" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="icon-btn" aria-label={`Contact details for ${person.name || person.email}`}
        title="Contact details"><AccountIcon size={16} /></summary>
      {open && <div className="recipient-contact-card"><SenderContact name={person.name} email={person.email} accountId={accountId} /></div>}
    </details>
  );
}

function ParticipantList({ label, people, primaryAction, accountId }: {
  label: string; people: ApiEmail['to']; primaryAction?: ReactNode; accountId: number;
}) {
  if (!people.length) return null;
  return (
    <div className="recipient-group">
      <strong className="recipient-label">{label}</strong>
      <ul>
        {people.map((person, index) => (
          <li className="recipient-entry" key={index}>
            <span className="recipient-initial" aria-hidden="true">{(person.name || person.email || '?').trim().split(/\s+/).slice(0, 2).map((part) => part.charAt(0)).join('').toUpperCase()}</span>
            <span className="recipient-address">
              {person.name && person.name !== person.email && <strong>{person.name}</strong>}
              {person.email && <a href={`mailto:${encodeURIComponent(person.email).replace(/%40/g, '@')}`}>{person.email}</a>}
            </span>
            {label === 'From' && index === 0 ? (primaryAction || (person.email && <RecipientContact person={person} accountId={accountId} />)) : person.email && <>
              <button className="icon-btn copy-recipient" type="button" title="Copy email address"
                aria-label={`Copy ${person.email}`} onClick={async (event) => {
                  const button = event.currentTarget;
                  try {
                    if (navigator.clipboard) await navigator.clipboard.writeText(person.email);
                    else {
                      const field = document.createElement('textarea');
                      field.className = 'recipient-copy-field';
                      field.value = person.email;
                      field.readOnly = true;
                      document.body.append(field);
                      try {
                        field.select();
                        if (!document.execCommand('copy')) throw new Error('Copy unavailable');
                      } finally {
                        field.remove();
                        button.focus();
                      }
                    }
                    toast('Address copied');
                  }
                  catch { toast('Could not copy address', 'error'); }
                }}><CopyIcon size={15} /></button>
              <RecipientContact person={person} accountId={accountId} />
            </>}
          </li>
        ))}
      </ul>
    </div>
  );
}

const addresses = (items: ApiEmail['from']) => items.map((a) => a.name ? `${a.name} <${a.email}>` : a.email).join(', ');

function RelatedConversations({ email }: { email: ApiEmail }) {
  const address = email.from[0]?.email;
  const [related, setRelated] = useState<ApiEmail[]>([]);
  useEffect(() => {
    setRelated([]);
    if (!address) return;
    let live = true;
    const seen = new Set([email.threadId]);
    void queryEmailPage({ text: `contact:${address}` }, 0, 30).then(({ emails }) => {
      const conversations: ApiEmail[] = [];
      for (const candidate of emails) {
        if (seen.has(candidate.threadId)) continue;
        seen.add(candidate.threadId);
        conversations.push(candidate);
        if (conversations.length === 3) break;
      }
      if (live) setRelated(conversations);
    }).catch(() => {});
    return () => { live = false; };
  }, [address, email.threadId]);
  if (!related.length) return null;
  return <section className="message-detail-block">
    <h3>Related conversations</h3>
    <ul className="reader-detail-list">{related.map((item) => <li key={item.id}>
      <button className="btn ghost small" onClick={() => navigate({ page: 'message', emailId: item.id })}>{item.subject || '(no subject)'}</button>
    </li>)}</ul>
  </section>;
}

export default function MessageDetails({ email, viewing, size, attachments, request, teamNotesRef }: {
  email: ApiEmail;
  viewing: boolean;
  size: string;
  attachments: ApiEmailBody['attachments'];
  request?: { section?: MessageDetailSection };
  teamNotesRef: (node: HTMLDivElement | null) => void;
}) {
  const metadata = useRef<HTMLDetailsElement>(null);
  const activity = useRef<HTMLDetailsElement>(null);
  const sender = email.from[0];
  const senderContact = useMessageContact(sender?.name ?? '', sender?.email ?? '', email.accountId);
  const [metadataOpen, setMetadataOpen] = useState(false);
  const [audience, setAudience] = useState<'private' | 'team'>('private');
  const sharedWithMe = useMail(s => s.overview?.shared?.some(m => m.id === email.accountId));
  const sharedByMe = useShared(s => s.ownedShared.includes(email.accountId));
  const shared = !viewing && (sharedWithMe || sharedByMe);
  const [activityOpen, setActivityOpen] = useState(false);

  useEffect(() => {
    if (request?.section === 'note') setAudience('private');
    if (request?.section === 'metadata' && metadata.current) {
      metadata.current.open = true;
      metadata.current.querySelector('summary')?.focus();
    }
    if (request?.section === 'activity' && activity.current) {
      activity.current.open = true;
      activity.current.querySelector('summary')?.focus();
    }
  }, [request]);

  return (
    <>
      <section className="message-detail-block message-recipients" aria-label="Message participants">
        <h3 className="participants-subject"><EnvelopeIcon size={17} /> {email.subject || '(no subject)'}</h3>
        <ParticipantList accountId={email.accountId} label="From" people={email.from} primaryAction={senderContact.action &&
          <button className="btn small keep-sender" disabled={senderContact.saving} onClick={() => void senderContact.add()}>{senderContact.action}</button>} />
        <ParticipantList accountId={email.accountId} label="To" people={email.to} />
        <ParticipantList accountId={email.accountId} label="Cc" people={email.cc} />
        {email.to.length === 0 && email.cc.length === 0 && <p className="dim">No recipients listed.</p>}
        {sender?.email && <div className="reader-context-links">
          {senderContact.contact && <>
            {senderContact.contact.org && <strong>{senderContact.contact.org}</strong>}
            <span className="dim">{senderContact.contact.sentCount} sent · {senderContact.contact.receivedCount} received
              {senderContact.contact.lastInteractionAt && <> · Last contact {dateFormat(new Date(senderContact.contact.lastInteractionAt))}</>}
            </span>
            <button className="btn ghost small" onClick={() => navigate({ page: 'contacts', q: sender.email })}>Contacts</button>
          </>}
          <button className="btn ghost small" onClick={() => navigate({ page: 'mail', scope: 'unified', folder: 'search', q: `contact:${sender.email}` })}>Mail with {sender.name || sender.email}</button>
        </div>}
      </section>
      {shared && <div className="note-switch">
        <button className="btn" aria-pressed={audience === 'team'} onClick={() => setAudience('team')}>Team</button>
        <button className="btn" aria-pressed={audience === 'private'} onClick={() => setAudience('private')}>Private</button>
      </div>}
      <div hidden={shared && audience === 'team'}><PrivateReaderNote email={email} request={request?.section === 'note' ? request : undefined} /></div>
      <div hidden={shared && audience === 'private'}><div className="team-notes-slot" ref={teamNotesRef} /></div>
      {!viewing && email.openCount >= 0 && <details className="message-detail-block" open={request?.section === 'tracking' || undefined}>
        <summary>Open estimates · {email.openCount}</summary><OpenTracking email={email} focus={request?.section === 'tracking'} /></details>}
      {attachments.length > 0 && <details className="message-detail-block">
        <summary>Attachments · {attachments.length}</summary>
        <ul className="reader-detail-list">{attachments.map((file) => <li key={file.partId}>
          <a href={`/api/blob/${email.id}/${file.partId}?download=1`}>{file.filename}</a>
        </li>)}</ul>
      </details>}
      <RelatedConversations email={email} />
      <details ref={activity} className="message-detail-block message-detail-accordion" onToggle={(event) => setActivityOpen(event.currentTarget.open)}>
        <summary>Message Activity <CaretRightIcon size={14} aria-hidden="true" /></summary>
        {activityOpen && <><p className="dim">Changes made to this message, such as moves and labelling.</p><MessageActivity emailId={email.id} /></>}
      </details>
      <details ref={metadata} className="message-detail-block message-detail-accordion" onToggle={(event) => setMetadataOpen(event.currentTarget.open)}>
        <summary>Headers &amp; Technical Details <CaretRightIcon size={14} aria-hidden="true" /></summary>
        {metadataOpen && <>
          <div className="message-headers">
            <table aria-label="Message headers">
              <tbody>
                <tr><th scope="row">From</th><td>
                  {email.from.map((person, index) => (
                    <div className="header-sender" key={index}>
                      {person.name && person.name !== person.email && <strong>{person.name}</strong>}
                      <span>{person.name && person.name !== person.email ? `<${person.email}>` : person.email}</span>
                    </div>
                  ))}
                  {!sender && '—'}
                  {senderContact.contact && <span className="header-sender-stats">sent {senderContact.contact.sentCount} · received {senderContact.contact.receivedCount}</span>}
                </td></tr>
                {email.replyTo.length > 0 && <tr><th scope="row">Reply-To</th><td>{addresses(email.replyTo)}</td></tr>}
                <tr><th scope="row">To</th><td>{addresses(email.to) || '—'}</td></tr>
                {email.cc.length > 0 && <tr><th scope="row">Cc</th><td>{addresses(email.cc)}</td></tr>}
                <tr><th scope="row">Date</th><td><time dateTime={email.receivedAt}>{dateFormat(new Date(email.receivedAt))}, {preciseTime(new Date(email.receivedAt))}</time></td></tr>
                <tr><th scope="row">Via</th><td>{email.accountEmail}</td></tr>
                <tr><th scope="row">Size</th><td>{size}</td></tr>
              </tbody>
              <tfoot><tr><td colSpan={2}><button className="message-open-report" onClick={() => actions.viewOriginal(email.id)}>
                View original headers <ExternalIcon size={13} />
              </button></td></tr></tfoot>
            </table>
          </div>
          <WhyLine email={email} />
        </>}
      </details>
    </>
  );
}
