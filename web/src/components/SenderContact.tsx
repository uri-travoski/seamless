import { useEffect, useState } from 'react';
import type { ApiContact } from '@seamless/shared';
import { api } from '../api/client.ts';
import { toast } from '../toast.ts';

interface Lookup { contact: ApiContact | null; own: boolean }
const cache = new Map<string, Lookup>();

/** Sender address and contact actions in the message inspector. */
export default function SenderContact({ name, email }: { name: string; email: string }) {
  const key = email.toLowerCase();
  const [info, setInfo] = useState<Lookup | null>(cache.get(key) ?? null);

  useEffect(() => {
    let live = true;
    if (!email) return;
    if (cache.has(key)) { setInfo(cache.get(key)!); return; }
    void api.get<Lookup>(`/api/contacts/lookup?email=${encodeURIComponent(email)}`).then((r) => { cache.set(key, r); if (live) setInfo(r); }).catch(() => {});
    return () => { live = false; };
  }, [key]);

  const add = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await api.post('/api/contacts/add-sender', { email, name });
      cache.delete(key);
      setInfo((await api.get<Lookup>(`/api/contacts/lookup?email=${encodeURIComponent(email)}`)));
      toast(`${name || email} added to contacts`);
    } catch { toast('Could not add to contacts', 'error'); }
  };

  const c = info?.contact ?? null;
  const saved = !!c && !c.autoCreated;
  return (
    <div className="sender-contact">
      {name && name !== email && <strong>{c?.displayName || name}</strong>}
      <span>{email}</span>
      {c?.org && <span>{c.org}</span>}
      {c?.phones.map((phone) => <span key={phone.value}>{phone.value} ({phone.label})</span>)}
      {c && <span className="sender-contact-history">
        {c.autoCreated ? 'Auto-saved' : 'In your contacts'} · sent {c.sentCount} · received {c.receivedCount}
        {c.lastInteractionAt ? ` · last ${new Date(c.lastInteractionAt).toLocaleDateString()}` : ''}
      </span>}
      {info && !info.own && !saved && (
        <button className="btn ghost small" onClick={add}
          title={c ? 'Auto-saved — keep as a contact' : 'Save this sender'}>{c ? 'Keep contact' : 'Add to contacts'}</button>
      )}
    </div>
  );
}
