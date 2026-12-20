import BrowserPush from './BrowserPush.tsx';
/** Settings → Notifications (T1 F-14): per-type in-app / push, mailbox mutes, quiet hours, sound. */
import { useEffect, useState } from 'react';
import { NOTIFICATION_GROUPS, type ApiNotificationPref, type EventType } from '@seamless/shared';
import { api } from '../../api/client.ts';
import { useMail } from '../../state/mail.ts';
import { useNotifs } from '../../state/notifications.ts';
import NotificationDelivery from './NotificationDelivery.tsx';
import { toast } from '../../toast.ts';

interface Prefs {
  prefs: ApiNotificationPref[];
  mutedAccountIds: number[];
  quiet: { enabled: boolean; from: string; to: string; tz: string };
  sound: boolean;
}

const TYPE_NAMES: Partial<Record<EventType, string>> = {
  'mail.received': 'New mail', 'disposable.received': 'Mail to a disposable address', 'disposable.leak': 'A disposable address may have leaked', 'mail.opened': 'Someone opened your email',
  'reminder.due': 'Reminders', 'followup.due': 'Follow-ups due', 'snooze.woke': 'Snoozed mail is back',
  'send.failed': 'A message couldn’t be sent', 'mail.bounced': 'Bounces', 'sync.failed': 'A mailbox can’t sync', 'oauth.expiring': 'Sign-in expiring',
  'job.failed': 'A background task failed', 'storage.unreachable': 'Mail storage unreachable', 'backup.failed': 'Backup failed', 'backup.ok': 'Backup completed', 'storage.migration.done': 'Storage move finished', 'storage.migration.failed': 'Storage move failed',
  'security.login': 'New sign-in', 'security.2fa_changed': 'Two-factor changed', 'lead.captured': 'New lead', 'view.match': 'Smart view match', 'assignment.changed': 'Assigned to you', 'comment.mention': 'Mentioned in a comment', 'webhook.failed': 'A webhook gave up', 'quota.warning': 'Mailbox space 80% used', 'quota.full': 'Mailbox space full',
};

interface Vip { id: number; kind: 'address' | 'domain'; value: string }

/** T4 F-35: VIP senders — never auto-archived/deleted, always notify. */
function VipList() {
  const [items, setItems] = useState<Vip[]>([]);
  const [bypass, setBypass] = useState(true);
  const [kind, setKind] = useState<'address' | 'domain'>('address');
  const [value, setValue] = useState('');
  const load = () => api.get<{ items: Vip[]; bypassQuiet: boolean }>('/api/vips').then((r) => { setItems(r.items); setBypass(r.bypassQuiet); }).catch(() => {});
  useEffect(() => { void load(); }, []);
  const add = async () => {
    if (!value.trim()) return;
    try { await api.post('/api/vips', { kind, value }); setValue(''); await load(); }
    catch (err: any) { toast(err?.message ?? 'Could not add', 'error'); }
  };
  return (
    <>
      <h3 id="vips" tabIndex={-1}>VIPs</h3>
      <p className="settings-desc">Mail from a VIP is never archived, moved or deleted automatically. Mailbox notification settings still apply.</p>
      <label className="checkbox-line">
        <input type="checkbox" checked={bypass} onChange={(e) => { setBypass(e.target.checked); void api.put('/api/vips/settings', { bypassQuiet: e.target.checked }); }} />
        VIP mail ignores quiet hours
      </label>
      <div className="row-gap">
        <select className="text-input compact" value={kind} onChange={(e) => setKind(e.target.value as any)} aria-label="VIP type">
          <option value="address">Address</option><option value="domain">Domain</option>
        </select>
        <input className="text-input" value={value} placeholder={kind === 'domain' ? 'example.com' : 'name@example.com'} aria-label="VIP sender"
          onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void add(); }} />
        <button className="btn" onClick={() => void add()}>Add VIP</button>
      </div>
      {items.length === 0 ? <p className="dim">No VIPs yet. Right-click a message and choose “Mark sender as VIP”.</p> : (
        <ul className="plain-list">
          {items.map((v) => (
            <li key={v.id}><span className="name">★ {v.kind === 'domain' ? '@' : ''}{v.value}</span>{' '}
              <button className="btn-link" onClick={() => void api.del(`/api/vips/${v.id}`).then(load)}>Remove</button></li>
          ))}
        </ul>
      )}
    </>
  );
}

export default function NotificationSettings() {
  const overview = useMail((s) => s.overview);
  const [p, setP] = useState<Prefs | null>(null);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const load = () => {
    setFailed(false);
    void api.get<Prefs>('/api/notification-prefs').then(setP).catch(() => setFailed(true));
  };

  useEffect(load, []);

  const persist = async (next: Prefs) => {
    if (saving) return;
    setSaving(true);
    try {
      await api.put('/api/notification-prefs', next);
      setP(next);
      useNotifs.setState({ sound: next.sound });
    } catch { toast('Could not save', 'error'); }
    finally { setSaving(false); }
  };
  if (!p) return <div>
    <h2>Notifications</h2>
    <p role="status">{failed ? 'Could not load notification preferences.' : 'Loading…'}</p>
    {failed && <button className="btn" onClick={load}>Retry</button>}
  </div>;

  const setPref = (type: EventType, key: 'inApp' | 'push', v: boolean) =>
    void persist({ ...p, prefs: p.prefs.map((x) => (x.type === type ? { ...x, [key]: v } : x)) });

  return (
    <div>
      <h2>Notifications</h2>
      <p className="settings-desc">Choose what reaches the bell and what pushes to your devices.</p>

      <NotificationDelivery prefs={p.prefs} mutedAccountIds={p.mutedAccountIds} quiet={p.quiet} />
      <BrowserPush />
      <fieldset className="notification-preferences" disabled={saving}>
      <details className="settings-card">
        <summary>Notification types and channels</summary>
        <div className="table-scroll">
        <table className="tbl pref-matrix">
          <thead><tr><th>Type</th><th>In-app</th><th>Push</th></tr></thead>
          <tbody>
            {NOTIFICATION_GROUPS.map((g) => g.types.map((type, i) => {
              const pref = p.prefs.find((x) => x.type === type);
              if (!pref) return null;
              return (
                <tr key={type}>
                  <td>{i === 0 && <span className="group-name">{g.name}</span>}<span className={i === 0 ? 'type-name first' : 'type-name'}>{TYPE_NAMES[type] ?? type}</span></td>
                  <td><input type="checkbox" checked={pref.inApp} onChange={(e) => setPref(type, 'inApp', e.target.checked)} aria-label={`${type} in-app`} /></td>
                  <td><input type="checkbox" checked={pref.push} onChange={(e) => setPref(type, 'push', e.target.checked)} aria-label={`${type} push`} /></td>
                </tr>
              );
            }))}
          </tbody>
        </table>
        </div>
      </details>

      <h3 id="mailbox-mutes" tabIndex={-1}>Mute mailboxes</h3>
      <p className="settings-desc">Muted mailboxes still get mail; they just don't notify.</p>
      <div className="cat-checks">
        {(overview?.mailboxes ?? []).map((m) => (
          <label key={m.id} className="cat-check">
            <input type="checkbox" checked={p.mutedAccountIds.includes(m.id)}
              onChange={(e) => void persist({ ...p, mutedAccountIds: e.target.checked ? [...p.mutedAccountIds, m.id] : p.mutedAccountIds.filter((x) => x !== m.id) })} />
            <span className="acct-dot" style={{ background: m.color }} />{m.name || m.email}
          </label>
        ))}
      </div>

      <h3 id="quiet-hours" tabIndex={-1}>Quiet hours</h3>
      <label className="checkbox-line">
        <input type="checkbox" checked={p.quiet.enabled} onChange={(e) => void persist({ ...p, quiet: { ...p.quiet, enabled: e.target.checked } })} />
        Hold push notifications during quiet hours
      </label>
      {p.quiet.enabled && <>
      <div className="settings-actions">
        <label className="field">
          <span>From</span>
          <input type="time" className="text-input" value={p.quiet.from} onChange={(e) => void persist({ ...p, quiet: { ...p.quiet, from: e.target.value } })} />
        </label>
        <label className="field">
          <span>Until</span>
          <input type="time" className="text-input" value={p.quiet.to} onChange={(e) => void persist({ ...p, quiet: { ...p.quiet, to: e.target.value } })} />
        </label>
      </div>
      <p className="settings-desc">Time zone {p.quiet.tz.replaceAll('_', ' ')}</p>
      </> }

      <VipList />

      <h3>Sound</h3>
      <label className="checkbox-line">
        <input type="checkbox" checked={p.sound} onChange={(e) => void persist({ ...p, sound: e.target.checked })} />
        Play a chime when a new notification arrives
      </label>
      </fieldset>
    </div>
  );
}
