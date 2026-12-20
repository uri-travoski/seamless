import TimePreferences from './TimePreferences.tsx';
import GettingStarted from '../GettingStarted.tsx';
import { navigate } from '../../router.ts';
import ViewerSearchSettings from './ViewerSearchSettings.tsx';
import { useEffect, useState } from 'react';
import { useSession } from '../../state/session.ts';
import { api } from '../../api/client.ts';
import { toast } from '../../toast.ts';

export default function GeneralSettings() {
  const viewing = useSession((s) => s.mode === 'viewing');
  const settings = useSession((s) => s.settings);
  const save = useSession((s) => s.saveSettings);
  const [appName, setAppName] = useState(settings.appName);
  return (
    <div>
      <h2>General</h2>

      <h3 id="app-name" tabIndex={-1}>App name</h3>
      <p className="settings-desc">Shown at the top of the sidebar, on the sign-in screen and in the browser tab.</p>
      <div className="field-row" style={{ alignItems: 'flex-end' }}>
        <div className="field" style={{ marginBottom: 0 }}>
          <input className="text-input" value={appName} maxLength={40} onChange={(e) => setAppName(e.target.value)}
            onBlur={() => save({ appName: appName.trim() || 'Seamless' })} onKeyDown={(e) => e.key === 'Enter' && save({ appName: appName.trim() || 'Seamless' })} aria-label="App name" />
        </div>
        {settings.appName !== 'Seamless' && <button className="btn" onClick={() => { setAppName('Seamless'); save({ appName: 'Seamless' }); }}>Reset</button>}
      </div>

      <TimePreferences />
      <ModeSection />
      <ViewerSearchSettings />

      <h3 id="privacy" tabIndex={-1}>Privacy</h3>
      <label className="checkbox-line">
        <input type="checkbox" checked={settings.allowRemoteImages} onChange={(e) => save({ allowRemoteImages: e.target.checked })} />
        Always load remote images (otherwise blocked until you click "Load images")
      </label>

      <h3 id="keyboard-shortcuts" tabIndex={-1}>Keyboard shortcuts</h3>
      <label className="checkbox-line">
        <input type="checkbox" checked={settings.shortcuts} onChange={(e) => save({ shortcuts: e.target.checked })} />
        Gmail-style shortcuts (press <kbd>?</kbd> for the list)
      </label>

      {!viewing && <details className="settings-card" id="continue-setup" tabIndex={-1}>
        <summary>Seamless setup checklist</summary>
        <GettingStarted inline openSettings={(tab) => navigate({ page: 'settings', tab })} />
      </details>}
    </div>
  );
}

interface ModeInfo { mode: 'live' | 'viewing'; locked: boolean; stale: { scheduledSends: number; ops: number; undoSends: number } }

/** Settings → General → Mode (administrators). Live fetches and sends mail; Viewing only is a reference copy. */
function ModeSection() {
  const isAdmin = useSession((s) => s.user?.role === 'admin');
  const setMode = useSession((s) => s.setMode);
  const [info, setInfo] = useState<ModeInfo | null>(null);
  const [typed, setTyped] = useState('');
  const [discard, setDiscard] = useState(true);
  const [confirming, setConfirming] = useState<null | 'live' | 'viewing'>(null);
  useEffect(() => { api.get<ModeInfo>('/api/mode').then(setInfo).catch(() => {}); }, []);
  if (!info) return null;
  const queued = info.stale.scheduledSends + info.stale.ops + info.stale.undoSends;
  const apply = async (to: 'live' | 'viewing') => {
    try {
      const r = await api.put<ModeInfo>('/api/mode', { mode: to, confirm: to === 'live' ? typed : undefined, stale: discard ? 'discard' : 'keep' });
      setInfo(r); setMode(r.mode, r.locked); setConfirming(null); setTyped('');
      toast(to === 'live' ? 'Live mode: mail is fetched and sent again' : 'Viewing mode: only read-only IMAP backup and imports are enabled');
    } catch (e: any) { toast(e?.message ?? 'Could not switch', 'error'); }
  };
  return (
    <>
      <h3 id="mode" tabIndex={-1}>Mode</h3>
      <p className="settings-desc">
        <b>Live</b> is the normal app: it fetches new mail and sends yours. <b>Viewing</b> is for read-only IMAP backup and imports. You can read, search, label, and export archived mail.
      </p>
      {info.locked && <p className="settings-desc"><b>Set by the server configuration</b> (SEAMLESS_MODE). It cannot be changed here.</p>}
      <div className="field-row">
        <label className="checkbox-line"><input type="radio" name="app-mode" checked={info.mode === 'live'} disabled={!isAdmin || info.locked || info.mode === 'live'} onChange={() => setConfirming('live')} /> Live</label>
        <label className="checkbox-line"><input type="radio" name="app-mode" checked={info.mode === 'viewing'} disabled={!isAdmin || info.locked || info.mode === 'viewing'} onChange={() => setConfirming('viewing')} /> Viewing</label>
      </div>
      {!isAdmin && <p className="settings-desc">Only an administrator can change the mode.</p>}
      {confirming === 'viewing' && (
        <div className="settings-card">
          <p>Switch to Viewing? Live mail connections will close. Configured read-only backups will run.</p>
          <button className="btn primary" onClick={() => apply('viewing')}>Switch to Viewing</button>{' '}
          <button className="btn" onClick={() => setConfirming(null)}>Cancel</button>
        </div>
      )}
      {confirming === 'live' && (
        <div className="settings-card">
          <p><b>This instance will start fetching and sending mail for its connected mailboxes.</b></p>
          {queued > 0 && (
            <label className="checkbox-line">
              <input type="checkbox" checked={discard} onChange={(e) => setDiscard(e.target.checked)} />
              Discard mail queued earlier ({info.stale.scheduledSends} scheduled, {info.stale.undoSends} waiting to send, {info.stale.ops} pending server changes) so it is never sent by surprise
            </label>
          )}
          <div className="field"><input className="text-input" placeholder="Type LIVE to confirm" value={typed} onChange={(e) => setTyped(e.target.value)} aria-label="Type LIVE to confirm" /></div>
          <button className="btn primary" disabled={typed !== 'LIVE'} onClick={() => apply('live')}>Switch to Live</button>{' '}
          <button className="btn" onClick={() => { setConfirming(null); setTyped(''); }}>Cancel</button>
        </div>
      )}
    </>
  );
}
