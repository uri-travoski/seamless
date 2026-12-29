import { useEffect, useState } from 'react';
import type { ApiContact } from '@seamless/shared';
import { api } from '../api/client.ts';
import { toast } from '../toast.ts';

interface Lookup { contact: ApiContact | null; own: boolean }
const cache = new Map<string, Lookup>();

export function useMessageContact(name: string, email: string, accountId?: number) {
  const key = email.toLowerCase();
  const [lookup, setLookup] = useState<{ key: string; result: Lookup }>();
  const [saving, setSaving] = useState(false);
  const info = lookup?.key === key ? lookup.result : cache.get(key);

  useEffect(() => {
    let live = true;
    if (!email) return;
    if (cache.has(key)) return;
    void api.get<Lookup>(`/api/contacts/lookup?email=${encodeURIComponent(email)}`).then((result) => {
      cache.set(key, result);
      if (live) setLookup({ key, result });
    }).catch(() => {});
    return () => { live = false; };
  }, [email, key]);

  const add = async () => {
    setSaving(true);
    try {
      await api.post('/api/contacts/add-sender', { email, name, accountId });
      cache.delete(key);
      const result = await api.get<Lookup>(`/api/contacts/lookup?email=${encodeURIComponent(email)}`);
      cache.set(key, result);
      setLookup({ key, result });
      toast(`${name || email} added to contacts`);
    } catch { toast('Could not add to contacts', 'error'); }
    finally { setSaving(false); }
  };

  const contact = info?.contact ?? null;
  return {
    contact,
    action: info && !info.own && (!contact || contact.autoCreated) ? (contact ? 'Keep contact' : 'Add to contacts') : null,
    add,
    saving,
  };
}

/** Contact details shown when a participant's profile is opened. */
export default function SenderContact({ name, email, accountId }: { name: string; email: string; accountId?: number }) {
  const { contact: c, action, add, saving } = useMessageContact(name, email, accountId);
  return (
    <div className="sender-contact">
      {name && name !== email && <strong>{c?.displayName || name}</strong>}
      <span>{email}</span>
      {c?.org && <span>{c.org}</span>}
      {c?.phones.map((phone) => <span key={phone.value}>{phone.value} ({phone.label})</span>)}
      {c && <span className="sender-contact-history">
        {c.trusted && <span className="contact-tag">✓ Trusted</span>} {c.autoCreated ? 'Collected Contacts' : 'My Contacts'} · sent {c.sentCount} · received {c.receivedCount}
        {c.lastInteractionAt ? ` · last ${new Date(c.lastInteractionAt).toLocaleDateString()}` : ''}
      </span>}
      {action && (
        <button className="btn ghost small" disabled={saving} onClick={() => void add()}>{action}</button>
      )}
    </div>
  );
}
