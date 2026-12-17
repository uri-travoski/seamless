import { useEffect, useRef, useState } from 'react';
import type { ApiEmail, ApiOpenReport } from '@seamless/shared';
import { fetchOpenReport } from '../api/client.ts';
import { AccountIcon, CopyIcon, EnvelopeIcon, ExternalIcon, EyeIcon, FilledMailIcon, LockIcon, NoteIcon, PencilIcon } from '../icons.tsx';
import { actions } from '../state/actions.ts';
import { Browser } from '@phosphor-icons/react';
import { toast } from '../toast.ts';
import MessageActivity from './MessageActivity.tsx';
import SenderContact from './SenderContact.tsx';
import { WhyLine } from './WhyLine.tsx';

const formatOpenTime = (value: string | number) => new Date(value).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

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
        <div><dt>Real opens</dt><dd>{email.openCount}</dd></div>
        <div><dt title="Likely automatic opens">Auto</dt><dd>{email.autoOpenCount ?? 0}</dd></div>
      </dl>
      {email.lastOpenAt && (
        <p className="last-message-open">
          <span>Last real open</span>
          <time dateTime={email.lastOpenAt}>{formatOpenTime(email.lastOpenAt)}</time>
        </p>
      )}
      {!hasOpens && <p className="dim">No opens recorded yet.</p>}
      {hasOpens && failed && <p role="status">Could not load opens. <button className="btn ghost small" onClick={() => setAttempt((n) => n + 1)}>Retry</button></p>}
      {hasOpens && !report && !failed && <p role="status">Loading opens…</p>}
      {hasOpens && !!report?.opens.length && (
        <div className="recorded-opens">
          <h4>Recorded opens</h4>
          <ol className="message-open-log" aria-label="Recorded opens">
            {report.opens.map((open, i) => {
              const Source = open.proxied ? LockIcon : /browser|chrome|firefox|safari|edge/i.test(open.client) ? Browser : EnvelopeIcon;
              return (
                <li key={i}>
                  <span className="open-source" aria-hidden="true"><Source size={14} /></span>
                  <div className="open-event">
                    <time dateTime={new Date(open.ts).toISOString()}>{formatOpenTime(open.ts)}</time>
                    {open.recipient && <span>{open.recipient}</span>}
                    <span className="open-client">{open.client}{open.ip && ` · ${open.ip}`}</span>
                    {open.proxied && <span className="open-kind">Probable automatic</span>}
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      )}
      <button className="message-open-report" onClick={() => actions.openReport(email.id)}>Open report <ExternalIcon size={13} /></button>
    </section>
  );
}

function RecipientContact({ person }: { person: ApiEmail['to'][number] }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="recipient-contact" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="icon-btn" aria-label={`Contact details for ${person.name || person.email}`}
        title="Contact details"><AccountIcon size={16} /></summary>
      {open && <div className="recipient-contact-card"><SenderContact name={person.name} email={person.email} /></div>}
    </details>
  );
}

function RecipientList({ label, people }: { label: string; people: ApiEmail['to'] }) {
  if (!people.length) return null;
  return (
    <div className="recipient-group">
      <strong className="recipient-label">{label}</strong>
      <ul>
        {people.map((person, index) => (
          <li className="recipient-entry" key={index}>
            <span className="recipient-initial" aria-hidden="true">{(person.name || person.email).trim().split(/\s+/).slice(0, 2).map((part) => part.charAt(0)).join('').toUpperCase()}</span>
            <span className="recipient-address">
              {person.name && person.name !== person.email && <strong>{person.name}</strong>}
              {person.email && <a href={`mailto:${encodeURIComponent(person.email).replace(/%40/g, '@')}`}>{person.email}</a>}
            </span>
            {person.email && <button className="icon-btn copy-recipient" type="button" title="Copy email address"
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
              }}><CopyIcon size={15} /></button>}
            {person.email && <RecipientContact person={person} />}
          </li>
        ))}
      </ul>
    </div>
  );
}

const addresses = (items: ApiEmail['from']) => items.map((a) => a.name ? `${a.name} <${a.email}>` : a.email).join(', ');

export default function MessageDetails({ email, viewing, size, note, noteReady, onEditNote, onSaveNote, request, teamNotesRef }: {
  email: ApiEmail;
  viewing: boolean;
  size: string;
  note: string;
  noteReady: boolean;
  onEditNote: (value: string) => void;
  onSaveNote: () => void;
  request?: { section?: MessageDetailSection };
  teamNotesRef: (node: HTMLDivElement | null) => void;
}) {
  const noteEditor = useRef<HTMLTextAreaElement>(null);
  const metadata = useRef<HTMLDetailsElement>(null);
  const activity = useRef<HTMLDetailsElement>(null);
  const [editingNote, setEditingNote] = useState(false);
  const [metadataOpen, setMetadataOpen] = useState(false);
  const [activityOpen, setActivityOpen] = useState(false);

  useEffect(() => {
    if (request?.section === 'note') setEditingNote(true);
  }, [request]);

  useEffect(() => {
    if (editingNote && noteReady) noteEditor.current?.focus();
  }, [editingNote, noteReady]);

  useEffect(() => {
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
      <section className="message-detail-block message-recipients" aria-label="Recipients">
        <h3>
          <FilledMailIcon className="recipient-envelope" />
          Recipients
        </h3>
        <RecipientList label="To" people={email.to} />
        <RecipientList label="Cc" people={email.cc} />
        {email.to.length === 0 && email.cc.length === 0 && <p className="dim">No recipients listed.</p>}
      </section>
      <section className="message-detail-block personal-note-card">
        <div className="details-card-heading">
          <h3><NoteIcon size={16} /> Personal note</h3>
          <button className="icon-btn note-edit" title="Edit personal note" aria-label="Edit personal note" disabled={!noteReady}
            onClick={() => setEditingNote(true)}><PencilIcon size={15} /></button>
        </div>
        <span className="note-privacy"><LockIcon size={12} /> Private · Only you</span>
        {editingNote ? <textarea ref={noteEditor} className="note-text" aria-label="Personal note" disabled={!noteReady}
          value={note} onChange={(event) => onEditNote(event.target.value)}
          onBlur={() => { onSaveNote(); setEditingNote(false); }} />
          : <div className="personal-note-preview">{note || (noteReady ? 'Add a note about this email…' : 'Loading note…')}</div>}
      </section>
      <div className="team-notes-slot" ref={teamNotesRef} />
      {!viewing && email.openCount >= 0 && <OpenTracking email={email} focus={request?.section === 'tracking'} />}
      <details ref={activity} className="message-detail-block" onToggle={(event) => setActivityOpen(event.currentTarget.open)}>
        <summary>Message activity</summary>
        {activityOpen && <MessageActivity emailId={email.id} />}
      </details>
      <details ref={metadata} className="message-detail-block" onToggle={(event) => setMetadataOpen(event.currentTarget.open)}>
        <summary>Headers &amp; Technical Details</summary>
        <dl className="message-headers">
          <dt>From</dt>
          <dd>{metadataOpen && email.from[0]?.email
            ? <SenderContact name={email.from[0].name} email={email.from[0].email} />
            : addresses(email.from) || '—'}</dd>
          {email.replyTo.length > 0 && <><dt>Reply-To</dt><dd>{addresses(email.replyTo)}</dd></>}
          <dt>To</dt><dd>{addresses(email.to) || '—'}</dd>
          {email.cc.length > 0 && <><dt>Cc</dt><dd>{addresses(email.cc)}</dd></>}
          <dt>Subject</dt><dd>{email.subject || '(no subject)'}</dd>
          <dt>Date</dt><dd>{new Date(email.receivedAt).toLocaleString()}</dd>
          <dt>Via</dt><dd>{email.accountEmail}</dd>
          <dt>Size</dt><dd>{size}</dd>
        </dl>
        {metadataOpen && <>
          <button className="btn ghost small" onClick={() => actions.viewOriginal(email.id)}><ExternalIcon size={13} /> View original headers</button>
          <WhyLine email={email} />
        </>}
      </details>

    </>
  );
}
