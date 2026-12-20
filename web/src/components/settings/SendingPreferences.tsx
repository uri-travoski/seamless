import { useEffect, useState } from 'react';
import { api } from '../../api/client.ts';
import { toast } from '../../toast.ts';
import { useSession } from '../../state/session.ts';

export default function SendingPreferences() {
  const settings = useSession(s => s.settings);
  const save = useSession(s => s.saveSettings);
  const [domains, setDomains] = useState(settings.noTrackDomains.join(', '));

  const [savingSendDelay, setSavingSendDelay] = useState(false);
  const [srv, setSrv] = useState<{ undoSendSeconds: number; snoozeWakeOnReply: boolean } | null>(null);
  useEffect(() => { api.get<{ undoSendSeconds: number; snoozeWakeOnReply: boolean }>('/api/settings/server').then(setSrv).catch(() => {}); }, []);
  const saveSrv = async (patch: Partial<{ undoSendSeconds: number; snoozeWakeOnReply: boolean }>) => {
    if (!srv) return;
    const prev = srv;
    setSrv({ ...srv, ...patch });
    try { await api.put('/api/settings/server', patch); } catch { setSrv(prev); toast('Could not save', 'error'); }
  };

  const saveSendDelay = async (seconds: number) => {
    setSavingSendDelay(true);
    try { await saveSrv({ undoSendSeconds: seconds }); }
    finally { setSavingSendDelay(false); }
  };

  return (
    <>
      <h3 id="open-tracking" tabIndex={-1}>Open tracking</h3>
      <p className="settings-desc">
        A tiny image in the message tells you when it's opened. Each message has its own on/off eye on the compose toolbar; this sets the default.
        Australian privacy and spam law apply when you track customers — check before relying on it.
      </p>
      <label className="checkbox-line">
        <input type="checkbox" checked={settings.trackByDefault} onChange={(e) => save({ trackByDefault: e.target.checked })} />
        Track opens by default when composing
      </label>
      {settings.trackByDefault && <label className="checkbox-line">
        <input type="checkbox" checked={settings.perRecipientTracking} onChange={(e) => save({ perRecipientTracking: e.target.checked })} />
        Track each recipient separately by default (sends one copy per recipient, so the report shows who opened)
      </label>}
      <div className="field">
        <label>Never track mail to these domains</label>
        <input className="text-input" value={domains} placeholder="government.gov.au, bigclient.com"
          onChange={(e) => setDomains(e.target.value)}
          onBlur={() => save({ noTrackDomains: domains.split(/[\s,;]+/).map((d) => d.trim().replace(/^@/, '').toLowerCase()).filter(Boolean) })} />
        <span className="hint">Mail to your own mailboxes is never tracked.</span>
      </div>

      <h3 id="send-countdown" tabIndex={-1}>Sending and snoozing</h3>
      <label className="checkbox-line">
        <input type="checkbox" checked={(srv?.undoSendSeconds ?? 10) > 0} disabled={!srv || savingSendDelay}
          onChange={(e) => void saveSendDelay(e.target.checked ? 10 : 0)} />
        Show a countdown before sending
      </label>
      {(srv?.undoSendSeconds ?? 10) > 0 && <div className="field">
        <label htmlFor="send-countdown-duration">Countdown duration</label>
        <select id="send-countdown-duration" className="text-input compact" style={{ maxWidth: 220 }}
          disabled={!srv || savingSendDelay} value={srv?.undoSendSeconds ?? 10}
          onChange={(e) => void saveSendDelay(Number(e.target.value))}>
          {[5, 10, 20, 30, 45, 60].map((n) => <option key={n} value={n}>{n} seconds</option>)}
        </select>
        <span className="hint">Cancel during the countdown to reopen the message for editing.</span>
      </div>}
      <label className="checkbox-line">
        <input type="checkbox" disabled={!srv} checked={srv?.snoozeWakeOnReply ?? true} onChange={(e) => void saveSrv({ snoozeWakeOnReply: e.target.checked })} />
        Snooze: bring a conversation back early when someone replies
      </label>
    </>
  );
}
