import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { useMail } from '../state/mail';

interface Activity {
  key: string;
  kind: string;
  summary: string;
  actor: string | null;
  at: number;
  undoId: number | null;
}

const LABELS: Record<string, string> = {
  move: 'Folder move',
  assignment: 'Assignment',
  rule: 'Rule',
  ai: 'AI',
  note: 'Processor note',
  filter: 'Filter',
  retention: 'Retention',
  safe_delete: 'Provider cleanup',
};

export default function MessageActivity({ emailId, panelId }: { emailId: string; panelId: string }) {
  const [items, setItems] = useState<Activity[]>();
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const url = `/api/message/${encodeURIComponent(emailId)}/activity`;
  useEffect(() => {
    let current = true;
    void api.get<{ items: Activity[] }>(url).then((data) => { if (current) setItems(data.items); })
      .catch(() => { if (current) setStatus('Could not load message activity.'); });
    return () => { current = false; };
  }, [url, revision]);

  const undo = async (id: number) => {
    setStatus('');
    setBusy(true);
    try {
      await api.post(`${url}/${id}/undo`);
      setStatus('Message restored to its previous folder.');
      void useMail.getState().refreshCurrent();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not undo this move.');
    } finally {
      setBusy(false);
      setRevision((value) => value + 1);
    }
  };

  return (
    <section className="message-activity note-box" id={panelId} aria-label="Message activity">
      <div className="note-head">Message activity</div>
      {status && <p role="status">{status}</p>}
      {!items && !status && <p role="status">Loading activity…</p>}
      {items?.length === 0 && <p>No activity recorded for this message.</p>}
      {!!items?.length && <ol>
        {items.map((item) => (
          <li key={item.key}>
            <span className="dim">{LABELS[item.kind] ?? item.kind} · <time dateTime={new Date(Number(item.at)).toISOString()}>{new Date(Number(item.at)).toLocaleString()}</time>
              {item.actor ? ` · ${item.actor}` : ''}</span>
            <div>{item.summary}</div>
            {item.undoId != null && <button className="btn ghost small" disabled={busy} onClick={() => void undo(item.undoId!)}>Undo move</button>}
          </li>
        ))}
      </ol>}
    </section>
  );
}
