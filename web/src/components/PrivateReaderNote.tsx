import { useEffect, useRef, useState } from 'react';
import { api } from '../api/client.ts';
import { displayLocale, displayZone } from '../displayTime.ts';
import { LockIcon, NoteIcon, PencilIcon } from '../icons.tsx';
import { useMail } from '../state/mail.ts';
import { toast } from '../toast.ts';
import type { ApiEmail } from '@seamless/shared';

type Scope = 'message' | 'thread';
interface Note { body: string; pinned: boolean; updatedAt: number | null }
const writes = new Map<string, Promise<void>>();

function notePath(id: string) {
  return `/api/message/${encodeURIComponent(id)}/note`;
}

function noteKey(email: ApiEmail, scope: Scope) {
  return scope === 'message' ? email.id : `${email.accountId}:${email.threadId}`;
}

export default function PrivateReaderNote({ email, request }: { email: ApiEmail; request?: object }) {
  const [scope, setScope] = useState<Scope>();
  useEffect(() => {
    let live = true;
    const path = notePath(email.id);
    void Promise.all((['message', 'thread'] as const).map(async (option) => {
      await writes.get(noteKey(email, option));
      return api.get<Note>(`${path}?scope=${option}`);
    })).then(([message, thread]) => {
      if (live) setScope(thread.pinned && !message.pinned || !message.body && thread.body ? 'thread' : 'message');
    }).catch(() => { if (live) setScope('message'); });
    return () => { live = false; };
  }, [email.id, email.accountId, email.threadId]);
  if (!scope) return <section className="message-detail-block">Loading private note…</section>;
  return <NoteEditor key={scope} email={email} scope={scope} onScope={setScope} request={request} />;
}

function NoteEditor({ email, scope, onScope, request }: {
  email: ApiEmail; scope: Scope; onScope: (scope: Scope) => void; request?: object;
}) {
  const [note, setNote] = useState<Note>();
  const [editing, setEditing] = useState(!!request);
  const [status, setStatus] = useState('');
  const [attempt, setAttempt] = useState(0);
  const field = useRef<HTMLTextAreaElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const pending = useRef<Note>();
  const revision = useRef(0);
  const live = useRef(false);
  const path = notePath(email.id);
  const key = noteKey(email, scope);

  const flush = () => {
    clearTimeout(timer.current);
    const next = pending.current;
    if (!next) return;
    pending.current = undefined;
    const savedRevision = revision.current;
    const write = (writes.get(key) ?? Promise.resolve()).then(async () => {
      try {
        const result = await api.put<{ updatedAt: number | null }>(path, { ...next, scope });
        if (live.current) {
          setNote((current) => current ? { ...current, updatedAt: result.updatedAt } : current);
          if (savedRevision === revision.current) setStatus('');
        }
        void useMail.getState().refreshCurrent();
      } catch {
        if (live.current && savedRevision === revision.current) {
          pending.current = next;
          setStatus('Could not save');
        } else if (!live.current && savedRevision === revision.current) toast('Could not save private note', 'error');
      }
    });
    writes.set(key, write);
    void write.finally(() => { if (writes.get(key) === write) writes.delete(key); });
  };
  const flushRef = useRef(flush);
  flushRef.current = flush;

  useEffect(() => {
    live.current = true;
    setStatus('');
    void Promise.resolve(writes.get(key)).then(() => api.get<Note>(`${path}?scope=${scope}`)).then((result) => {
      if (live.current) setNote(result);
    }).catch(() => { if (live.current) setStatus('Could not load'); });
    return () => {
      live.current = false;
      flushRef.current();
    };
  }, [path, key, scope, attempt]);

  useEffect(() => { if (request) setEditing(true); }, [request]);
  const ready = note !== undefined;
  useEffect(() => { if (editing && ready) field.current?.focus(); }, [editing, ready]);

  const update = (next: Note) => {
    setNote(next);
    revision.current += 1;
    pending.current = next;
    setStatus('Saving…');
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, 450);
  };

  return <section className="message-detail-block personal-note-card">
    <div className="details-card-heading">
      <h3><NoteIcon size={16} /> Private note{note?.pinned && ' · Pinned'}</h3>
      <button className="icon-btn" title="Edit private note" aria-label="Edit private note" disabled={!note} onClick={() => setEditing(true)}><PencilIcon size={15} /></button>
    </div>
    <div className="reader-note-options">
      <span className="note-privacy"><LockIcon size={12} /> Only you</span>
      <select aria-label="Private note scope" value={scope} onChange={(event) => onScope(event.target.value as Scope)}>
        <option value="message">Message</option>
        <option value="thread">Thread</option>
      </select>
      {!!note?.body.trim() && <button className="btn ghost small" aria-pressed={note.pinned} onClick={() => update({ ...note, pinned: !note.pinned })}>
        {note.pinned ? 'Unpin' : 'Pin'}
      </button>}
    </div>
    {note && (editing ? <textarea ref={field} className="note-text" aria-label="Private note" value={note.body}
      onChange={(event) => update({ ...note, body: event.target.value })} onBlur={() => { flush(); setEditing(false); }} />
      : note.body ? <div className="personal-note-preview">{note.body}</div>
      : <button className="personal-note-preview add-private-note" onClick={() => setEditing(true)}>Add a private note</button>)}
    {!status && note?.updatedAt && <time className="dim" dateTime={new Date(note.updatedAt).toISOString()}>
      Edited {new Date(note.updatedAt).toLocaleString(displayLocale(), { timeZone: displayZone(), dateStyle: 'medium', timeStyle: 'short' })}
    </time>}
    {status && <div className="dim" role="status">{status} {status === 'Could not load'
      ? <button className="btn ghost small" onClick={() => setAttempt((n) => n + 1)}>Retry</button>
      : status === 'Could not save' && <button className="btn ghost small" onClick={flush}>Retry</button>}</div>}
  </section>;
}
