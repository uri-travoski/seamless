/** Bin, retention and automatic clean-up (lives in Settings → Storage). Per user; shown to everyone. */
import { useEffect, useRef, useState } from 'react';
import { api } from '../../api/client.ts';

interface RetentionSettings { dryRun: boolean; trashDays: number; logRetentionDays: number }

const actions = { move: 'Move to Bin', purge: 'Delete forever', keep: 'Protected labels' };
type Kind = keyof typeof actions;
type Preview = Record<Kind, {subject:string;reason:string}[]> & {limited:boolean; at:number};
function Impact({ preview }: {preview: Preview}) {
  const [kind, setKind] = useState<Kind>();
  const keys = Object.keys(actions) as Kind[];
  const rows = keys.flatMap(k => preview[k].map(item => ({...item,kind:k}))).filter(item => !kind || item.kind === kind);
  const download = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(rows,null,2)], {type:'application/json'}));
    const link = document.createElement('a');
    link.href = url; link.download = 'retention-preview.json'; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return <div className="impact">
    Preview only · {new Date(preview.at).toLocaleString()} {preview.limited && ' · Limited to 500 per rule'}
    <div className="impact-counts">{keys.map(k => <button key={k} aria-pressed={kind === k}
      onClick={() => setKind(kind === k ? undefined : k)}><b>{preview[k].length}</b>{actions[k]}</button>)}</div>
    <div className="impact-list">{rows.map((item,j) => <div className="impact-row" key={j}>
      <span>{item.subject || '(no subject)'}<small>{item.reason}</small></span><b className={item.kind}>{actions[item.kind]}</b>
    </div>)}</div>
    <button className="btn ghost" onClick={() => setKind(undefined)}>Show all</button>
    <button className="btn" onClick={download}>Export preview</button>
  </div>;
}

export default function RetentionPanel() {
  const [settings, setSettings] = useState<RetentionSettings | null>(null);
  const [preview, setPreview] = useState<Preview>();
  const saves = useRef(Promise.resolve());
  const [save, setSave] = useState<'saving' | 'saved' | 'failed'>();
  const [busy, setBusy] = useState(false);
  const [sweepResult, setSweepResult] = useState<string>('');
  useEffect(() => { void api.get<RetentionSettings>('/api/retention/settings').then(setSettings); }, []);

  const saveSettings = async (patch: Partial<RetentionSettings>) => {
    const next = { ...settings!, ...patch };
    setPreview(undefined);
    setSettings(next);
    setSave('saving');
    const request = saves.current.then(async () => { await api.put('/api/retention/settings', next); });
    const pending = request.catch(() => {});
    saves.current = pending;
    try {
      await request;
      if (saves.current === pending) setSave('saved');
    } catch {
      if (saves.current === pending) setSave('failed');
    }
  };
  const sweepNow = async () => {
    if (!settings?.dryRun && !window.confirm('Run live cleanup? Old Bin messages will be permanently deleted.')) return;
    setPreview(undefined);
    setBusy(true);
    try {
      const stats = await api.post<{ trashed: number; purged: number; dryRun: number }>('/api/retention/sweep');
      setSweepResult(settings?.dryRun
        ? `Dry run: ${stats.dryRun} actions logged. ${stats.trashed} disposable messages moved. See Logs.`
        : `Swept: ${stats.trashed} to Bin, ${stats.purged} purged.`);
    } catch { setSweepResult('Could not confirm cleanup. Check the logs.'); } finally { setBusy(false); }
  };

  return (
    <section className="settings-section" id="trash-retention" tabIndex={-1} style={{ marginTop: 28 }}>
      <h3 style={{ fontSize: 16 }}>Bin &amp; retention</h3>
      <p className="settings-desc">
        Deleted mail, the Bin, and how long things are kept. Runs hourly: mail whose label countdown
        expired moves to Bin (recoverable). Messages in Bin past the grace period are deleted forever.
        Expired disposable mail can move to Bin even during dry run.
      </p>
      {settings && (
        <>
          {save && <p role="status">{save === 'saving' ? 'Saving…' : save === 'saved' ? 'Saved' :
            <>Changes could not be saved. <button className="btn" onClick={() => void saveSettings({})}>Retry</button></>}</p>}
          {preview ? <button className="btn" onClick={() => setPreview(undefined)}>Close preview</button> :
          <button className="btn" disabled={busy || save === 'failed' || save === 'saving'} onClick={async () => {
            setBusy(true); setSweepResult('');
            try { setPreview(await api.get<Preview>('/api/retention/preview')); }
            catch { setSweepResult('Could not preview retention.'); }
            finally { setBusy(false); }
          }}>Preview cleanup</button>}
          {preview && <Impact preview={preview} />}
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13.5, fontWeight: 600 }}>
            <input type="checkbox" disabled={busy} checked={settings.dryRun} onChange={(e) => void saveSettings({ dryRun: e.target.checked })} />
            Dry run for label expiry, Read later and permanent deletion
          </label>
          {!settings.dryRun && (
            <p style={{ color: '#c62828', fontSize: 12.5, margin: '6px 0 0' }}>
              Live mode: the sweep really moves mail to Bin and purges old swept Bin.
            </p>
          )}
          <div style={{ display: 'flex', gap: 18, marginTop: 12 }}>
            <div className="field"><label>Empty Bin after (days)</label>
              <input className="text-input" type="number" disabled={busy} min={1} style={{ width: 90 }} value={settings.trashDays}
                onChange={(e) => void saveSettings({ trashDays: Number(e.target.value) || 30 })} /></div>
            <div className="field"><label>Auto-clear logs after (days)</label>
              <input className="text-input" type="number" disabled={busy} min={1} style={{ width: 90 }} value={settings.logRetentionDays}
                onChange={(e) => void saveSettings({ logRetentionDays: Number(e.target.value) || 90 })} /></div>
          </div>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            {!preview && <button className="btn primary" disabled={busy || save === 'failed' || save === 'saving'} onClick={() => void sweepNow()}>Run sweep now</button>}
            <span style={{ fontSize: 12.5, color: 'var(--md-text-soft)' }}>{sweepResult}</span>
          </div>
        </>
      )}
    </section>
  );
}
