import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../../api/client.ts';
import { useMail } from '../../state/mail.ts';
import GmailTakeoutSettings from './GmailTakeoutSettings.tsx';

interface SourceForm {
  name: string;
  host: string;
  port: number;
  secure: boolean;
  user: string;
  password: string;
  interval: number;
  folders: string[] | null;
}

interface Source extends Omit<SourceForm, 'password'> {
  id: number;
  enabled: boolean;
  state: 'connecting' | 'ok' | 'error' | 'paused';
  lastSyncAt: number | null;
  lastError: string;
  syncedFolders: number;
  skipped: string[];
}

const blank: SourceForm = { name: '', host: '', port: 993, secure: true, user: '', password: '', interval: 30, folders: null };
const endpoint = '/api/imap-backups';

export default function ImapBackupSettings() {
  const [sources, setSources] = useState<Source[]>([]);
  const [editing, setEditing] = useState<number | 'new' | null>(null);
  const [form, setForm] = useState<SourceForm>(blank);
  const [available, setAvailable] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const refresh = () => api.get<Source[]>(endpoint).then(setSources);
  useEffect(() => {
    const load = () => { void refresh().catch((e: Error) => setError(e.message)); };
    load();
    const poll = window.setInterval(load, 5000);
    return () => window.clearInterval(poll);
  }, []);

  const perform = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try { await action(); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  const edit = (source?: Source) => {
    setEditing(source?.id ?? 'new');
    setForm(source ? { ...source, password: '' } : blank);
    setAvailable(source?.folders ?? []);
    setError('');
  };
  const setField = <K extends keyof SourceForm>(key: K, value: SourceForm[K]) => setForm((prev) => ({ ...prev, [key]: value }));
  const discover = () => perform(async () => {
    const { folders } = await api.post<{ folders: string[] }>(
      `${endpoint}/folders`, editing === 'new' ? form : { id: editing });
    setAvailable([...new Set([...folders, ...(form.folders ?? [])])]);
  });
  const save = (event: FormEvent) => {
    event.preventDefault();
    void perform(async () => {
      if (editing === 'new') await api.post(endpoint, form);
      else await api.put(`${endpoint}/${editing}`, { name: form.name, interval: form.interval, folders: form.folders, password: form.password });
      setEditing(null);
      setForm(blank);
      await refresh();
    });
  };

  return (
    <>
      <h2>IMAP backup</h2>
      <p className="settings-desc">Viewer copies email and attachments from selected IMAP folders. Messages already backed up are kept when they disappear from the source.</p>
      {error && <p className="health-note red" role="alert">{error}</p>}
      {sources.map((source) => (
        <section className="settings-card" key={source.id}>
          <h3>{source.name}</h3>
          <p>{source.user} · {source.host} · {source.enabled ? `Every ${source.interval} minutes` : 'Paused'}</p>
          <p>{source.state === 'connecting' ? 'Syncing…' : source.state === 'error' ? 'Sync needs attention' : source.state === 'ok' ? 'Up to date' : 'Paused'}
            {' · '}{source.lastSyncAt ? `Last successful sync ${new Date(source.lastSyncAt).toLocaleString()}` : 'Waiting for first successful sync'}</p>
          <p>{source.syncedFolders} folders synced{source.skipped.length ? ` · Skipped: ${source.skipped.join(', ')}` : ''}</p>
          {source.lastError && <p className="health-note red" role="alert">{source.lastError}</p>}
          <div className="row">
            <button className="btn" disabled={busy || !source.enabled || source.state === 'connecting'} onClick={() => void perform(async () => {
              await api.post(`${endpoint}/${source.id}/sync`);
              await refresh();
            })}>Sync now</button>
            <button className="btn" disabled={busy} onClick={() => void perform(async () => {
              await api.put(`${endpoint}/${source.id}`, { enabled: !source.enabled });
              await refresh();
            })}>{source.enabled ? 'Pause' : 'Resume'}</button>
            <button className="btn" disabled={busy} onClick={() => edit(source)}>Edit</button>
            <a className="btn" href={`${endpoint}/${source.id}/export.mbox`}>Export MBOX</a>
          </div>
        </section>
      ))}
      {editing === null ? <button className="btn primary" onClick={() => edit()}>Add IMAP backup</button> : (
        <form className="settings-card" onSubmit={save}>
          <h3>{editing === 'new' ? 'Connect an IMAP mailbox' : 'Edit IMAP backup'}</h3>
          <div className="setting-row"><label>Backup name <input value={form.name} onChange={(e) => setField('name', e.target.value)} /></label></div>
          {editing === 'new' && <>
            <button type="button" className="btn small" onClick={() => {
              setForm({ ...form, host: 'imap.gmail.com', port: 993, secure: true, folders: null });
              setAvailable([]);
            }}>Use Gmail settings</button>
            <div className="setting-row"><label>IMAP hostname <input required value={form.host} onChange={(e) => { setField('host', e.target.value); setAvailable([]); }} /></label></div>
            <div className="setting-row"><label>Port <input type="number" min={1} max={65535} required value={form.port} onChange={(e) => setField('port', Number(e.target.value))} /></label>
              <label>Connection <select value={form.secure ? 'tls' : 'starttls'} onChange={(e) => setField('secure', e.target.value === 'tls')}><option value="tls">TLS</option><option value="starttls">STARTTLS</option></select></label></div>
            <div className="setting-row"><label>IMAP username <input required autoComplete="username" value={form.user} onChange={(e) => { setField('user', e.target.value); setAvailable([]); }} /></label></div>
          </>}
          <div className="setting-row"><label>{form.host === 'imap.gmail.com' ? 'Google app password' : 'IMAP password'} <input
            type="password" required={editing === 'new'} autoComplete="new-password" value={form.password} onChange={(e) => setField('password', e.target.value)}
            placeholder={editing === 'new' ? undefined : 'Leave blank to keep the saved password'} /></label></div>
          <div className="setting-row"><label>Sync every (minutes) <input type="number" min={5} max={1440} required value={form.interval} onChange={(e) => setField('interval', Number(e.target.value))} /></label></div>
          <div className="setting-row">
            <button type="button" className="btn" disabled={busy || (editing === 'new' && (!form.user || !form.host || !form.password))} onClick={() => void discover()}>Test connection and list folders</button>
          </div>
          {available.length > 0 && <fieldset>
            <legend>Folders to back up</legend>
            <label><input type="checkbox" checked={form.folders === null} onChange={(e) => setField('folders', e.target.checked ? null : available)} /> All folders, including folders created later</label>
            {form.folders !== null && available.map((folder) => <div key={folder}>
              <label><input type="checkbox" checked={form.folders!.includes(folder)} onChange={(e) => {
                setField('folders', e.target.checked ? [...form.folders!, folder] : form.folders!.filter((path) => path !== folder));
              }} /> {folder}</label>
            </div>)}
          </fieldset>}
          <div className="setting-row">
            <button className="btn primary" disabled={busy || form.folders?.length === 0}>{editing === 'new' ? 'Start backup' : 'Save'}</button>
            <button type="button" className="btn ghost" disabled={busy} onClick={() => { setEditing(null); setForm(blank); }}>Cancel</button>
          </div>
        </form>
      )}
      <GmailTakeoutSettings onImported={() => { void useMail.getState().refreshMailboxes(); void useMail.getState().refreshLabels(); }} />
    </>
  );
}
