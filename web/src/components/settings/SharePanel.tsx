/** Settings → Mailboxes → "Share with…": give other users viewer / responder / manager access (T4 F-32). */
import { useEffect, useState } from 'react';
import { api } from '../../api/client.ts';
import { toast } from '../../toast.ts';

interface Share { userId: number; email: string; name: string; role: 'viewer' | 'responder' | 'manager'; labelsShared?: boolean; labelsStatus?: 'none' | 'pending' | 'accepted' | 'rejected'; labelIds?: number[] }
interface MyLabel { id: number; name: string; color: string; shared?: boolean }
const LABEL_STATUS = { none: '', pending: 'waiting for their answer', accepted: 'accepted', rejected: 'rejected' } as const;
interface Team { allowSnooze: boolean; autoAssign: 'off' | 'round_robin'; members: { userId: number; name: string; email: string; role: string; inPool: boolean; away: boolean }[] }
interface Person { id: number; email: string; name: string }

const ROLE_HELP: Record<Share['role'], string> = {
  viewer: 'Can read mail.',
  responder: 'Can read, reply and send as this mailbox.',
  manager: 'Can read, reply, send and manage assignments.',
};

export function SharePanel({ account, onClose }: { account: { id: number; email: string }; onClose: () => void }) {
  const [shares, setShares] = useState<Share[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [who, setWho] = useState('');
  const [role, setRole] = useState<Share['role']>('viewer');
  const [shareLabels, setShareLabels] = useState(false);
  const [myLabels, setMyLabels] = useState<MyLabel[]>([]);
  const [picking, setPicking] = useState<number | null>(null);
  const [team, setTeam] = useState<Team | null>(null);
  const saveTeam = async (patch: { allowSnooze?: boolean; autoAssign?: string; pool?: number[] }) => {
    try { setTeam(await api.put<Team>(`/api/accounts/${account.id}/team`, patch)); toast('Team settings saved'); }
    catch (e: any) { toast(e?.message ?? 'Could not save team settings'); }
  };

  const load = async () => {
    setShares(await api.get<Share[]>(`/api/accounts/${account.id}/shares`));
    setPeople(await api.get<Person[]>('/api/shares/people'));
    setTeam(await api.get<Team>(`/api/accounts/${account.id}/team`).catch(() => null));
    setMyLabels((await api.get<MyLabel[]>('/api/labels')).filter((l) => !l.shared));
  };
  useEffect(() => { void load().catch(() => {}); }, [account.id]);

  const put = async (userId: number, r: Share['role'], extra: Record<string, unknown> = {}) => {
    try { await api.put(`/api/accounts/${account.id}/shares`, { userId, role: r, ...extra }); await load(); toast('Sharing updated'); }
    catch (e: any) { toast(e?.message ?? 'Could not update sharing'); }
  };
  const revoke = async (s: Share) => {
    if (!window.confirm(`Stop sharing ${account.email} with ${s.name || s.email}? They lose access straight away.`)) return;
    await api.del(`/api/accounts/${account.id}/shares/${s.userId}`);
    await load(); toast('Access removed');
  };
  const free = people.filter((p) => !shares.some((s) => s.userId === p.id));

  return (
    <section className="mailbox-settings-panel" aria-label={`Share mailbox ${account.email}`}>
      <header>
        <h3>Share mailbox</h3>
        <p className="settings-desc">People you invite can open this mailbox under “Shared” in their mailbox switcher.</p>
      </header>
      {shares.map((s) => (
        <div key={s.userId} className="mailbox-settings-group">
          <div className="mailbox-share-member">
            <div><strong>{s.name || s.email}</strong>{s.name && <div className="dim">{s.email}</div>}</div>
            <select className="text-input" value={s.role} onChange={(e) => void put(s.userId, e.target.value as Share['role'])} aria-label={`Role for ${s.name || s.email}`} title={ROLE_HELP[s.role]}>
              <option value="viewer">Viewer</option><option value="responder">Responder</option><option value="manager">Manager</option>
            </select>
            <button className="btn ghost danger" onClick={() => void revoke(s)}>Remove</button>
          </div>
          <div>
            <label className="checkbox-line"><input type="checkbox" checked={!!s.labelsShared} onChange={(e) => void put(s.userId, s.role, { shareLabels: e.target.checked })} /> Share my labels</label>
            {s.labelsShared && (
              <div className="settings-actions">
                <span className="dim">{[LABEL_STATUS[s.labelsStatus ?? 'none'], s.labelIds?.length ? `${s.labelIds.length} selected` : 'All labels'].filter(Boolean).join(' · ')}</span>
                <button className="btn ghost small" aria-expanded={picking === s.userId} onClick={() => setPicking(picking === s.userId ? null : s.userId)}>Pick labels</button>
                {s.labelsStatus === 'rejected' && <button className="btn ghost small" onClick={() => void put(s.userId, s.role, { shareLabels: true, reoffer: true })}>Offer again</button>}
              </div>
            )}
            {picking === s.userId && (
              <div className="mailbox-settings-nested">
                {myLabels.length === 0 && <span className="dim">You have no labels yet.</span>}
                {myLabels.map((l) => {
                  const ids = s.labelIds ?? [];
                  const on = ids.includes(l.id);
                  return <label key={l.id} className="checkbox-line"><input type="checkbox" checked={on}
                    onChange={() => void put(s.userId, s.role, { shareLabels: true, labelIds: on ? ids.filter((x) => x !== l.id) : [...ids, l.id] })} /> {l.name}</label>;
                })}
                <div className="dim">Nothing ticked = all your labels.</div>
              </div>
            )}
          </div>
        </div>
      ))}
      {shares.length === 0 && <div className="dim">Not shared with anyone.</div>}
      <div className="mailbox-settings-group">
        <h4>Invite someone</h4>
        <div className="mailbox-settings-fields">
          <div className="field">
            <label htmlFor={`share-person-${account.id}`}>Person</label>
            <select className="text-input" id={`share-person-${account.id}`} value={who} onChange={(e) => setWho(e.target.value)}>
              <option value="">Pick a person…</option>
              {free.map((p) => <option key={p.id} value={p.id}>{p.name ? `${p.name} (${p.email})` : p.email}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor={`share-role-${account.id}`}>Role</label>
            <select className="text-input" id={`share-role-${account.id}`} value={role} onChange={(e) => setRole(e.target.value as Share['role'])} aria-describedby={`share-role-help-${account.id}`}>
              <option value="viewer">Viewer</option>
              <option value="responder">Responder</option>
              <option value="manager">Manager</option>
            </select>
            <span className="hint" id={`share-role-help-${account.id}`}>{ROLE_HELP[role]}</span>
          </div>
        </div>
        <label className="checkbox-line">
          <input type="checkbox" checked={shareLabels} onChange={(e) => setShareLabels(e.target.checked)} />
          <span><strong>Also share my labels</strong><span className="hint">The recipient can accept or decline your labels.</span></span>
        </label>
        <button className="btn primary" disabled={!who} onClick={() => { void put(Number(who), role, shareLabels ? { shareLabels: true } : {}); setWho(''); setShareLabels(false); }}>Share</button>
      </div>
      {team && (
        <div className="mailbox-settings-group">
          <h4>Team settings</h4>
          <label className="checkbox-line">
            <input type="checkbox" checked={team.allowSnooze} onChange={(e) => void saveTeam({ allowSnooze: e.target.checked })} />
            <span><strong>Allow snoozing</strong><span className="hint">Snoozing hides the thread for everyone on this mailbox. The mailbox owner keeps follow-up reminders.</span></span>
          </label>
          <label className="checkbox-line">
            <input type="checkbox" checked={team.autoAssign === 'round_robin'} onChange={(e) => void saveTeam({ autoAssign: e.target.checked ? 'round_robin' : 'off' })} />
            <span><strong>Assign new threads in turn</strong><span className="hint">Round robin applies to newly arriving threads. Replies and existing mail keep their assignments.</span></span>
          </label>
          {team.autoAssign === 'round_robin' && (
            <div className="mailbox-settings-nested">
              {team.members.map((m) => (
                <label key={m.userId} className="checkbox-line"><input type="checkbox" checked={m.inPool}
                  onChange={() => void saveTeam({ pool: team.members.filter((x) => (x.userId === m.userId ? !x.inPool : x.inPool)).map((x) => x.userId) })} />
                  <span>{m.name || m.email} <span className="dim">({m.role}){m.away ? ' · away' : ''}</span></span>
                </label>
              ))}
              <p className="settings-desc">People can mark themselves away in Settings → Accounts. If nobody is available, the thread stays unassigned.</p>
            </div>
          )}
        </div>
      )}
      <div className="settings-actions"><button className="btn" onClick={onClose}>Close</button></div>
    </section>
  );
}
