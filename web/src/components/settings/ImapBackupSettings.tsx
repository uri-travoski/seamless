import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Archive, ArrowDown, ArrowsClockwise, ArrowRight, CaretDown, EnvelopeSimple, Folder, LockSimple, Plus } from '@phosphor-icons/react';
import { api } from '../../api/client.ts';
import { useMail } from '../../state/mail.ts';
import GmailTakeoutSettings from './GmailTakeoutSettings.tsx';
import MailboxNotificationsCheckbox from './MailboxNotificationsCheckbox.tsx';
import './imap-backup.css';

interface SourceForm {
  name: string;
  host: string;
  port: number;
  secure: boolean;
  user: string;
  password: string;
  interval: number;
  folders: string[] | null;
  showNotifications: boolean;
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

interface Mailbox {
  id: number;
  name: string;
  email: string;
  inboundKind: string;
  showNotifications: boolean;
}

const endpoint = '/api/imap-backups';
const gmailHost = 'imap.gmail.com';
const blank: SourceForm = { name: '', host: gmailHost, port: 993, secure: true, user: '', password: '', interval: 30, folders: null, showNotifications: true };
const states = { connecting: 'Syncing', ok: 'Up to date', error: 'Needs attention', paused: 'Paused' };
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const pluralFolders = (count: number) => `${count} ${count === 1 ? 'folder' : 'folders'}`;

function SourceCard({ source, busy, edit, run, onNotificationsSaved }: {
  source: Source;
  busy: boolean;
  edit: () => void;
  onNotificationsSaved: (checked: boolean) => void;
  run: (action: () => Promise<unknown>) => void;
}) {
  const state = source.enabled ? source.state : 'paused';
  return (
    <article className="imap-card">
      <div className="imap-source-heading">
        <div className="imap-source-icon"><EnvelopeSimple size={21} weight="duotone" /></div>
        <div><h3>{source.name}</h3><p>{source.user} · {source.host}</p></div>
        <span className={`imap-status ${state}`}>{states[state]}</span>
      </div>
      <dl className="imap-facts">
        <div><dt>Last successful sync</dt><dd>{source.lastSyncAt ? dateFormat.format(source.lastSyncAt) : 'Waiting for first sync'}</dd></div>
        <div><dt>Backup scope</dt><dd>{source.folders ? pluralFolders(source.folders.length) + ' selected' : 'All IMAP folders'}</dd></div>
        <div><dt>Sync schedule</dt><dd>Every {source.interval} minutes</dd></div>
      </dl>
      {source.lastError && <p className="imap-error" role="alert">{source.lastError}</p>}
      {source.skipped.length > 0 && <details className="imap-skipped">
        <summary>{pluralFolders(source.skipped.length)} skipped</summary>
        <ul>{source.skipped.map((folder) => <li key={folder}>{folder}</li>)}</ul>
      </details>}
      <MailboxNotificationsCheckbox accountId={source.id} accountName={source.name} checked={source.showNotifications !== false}
        onSaved={onNotificationsSaved} />
      <div className="imap-actions imap-source-actions">
        <button className="btn primary" disabled={busy || !source.enabled || state === 'connecting'}
          onClick={() => run(() => api.post(`${endpoint}/${source.id}/sync`))}><ArrowsClockwise size={15} /> Sync now</button>
        <button className="btn" disabled={busy} onClick={edit}>Edit settings</button>
        <button className="btn ghost" disabled={busy}
          onClick={() => run(() => api.put(`${endpoint}/${source.id}`, { enabled: !source.enabled }))}>{source.enabled ? 'Pause' : 'Resume'}</button>
        <a className="btn ghost imap-export" href={`${endpoint}/${source.id}/export.mbox`}><ArrowDown size={15} /> Export MBOX</a>
      </div>
    </article>
  );
}

function BackupForm({ source, close, saved }: { source?: Source; close: () => void; saved: () => void }) {
  const [form, setForm] = useState<SourceForm>(() => source ? { ...source, password: '' } : blank);
  const [provider, setProvider] = useState<'gmail' | 'other'>(!source || source.host === gmailHost ? 'gmail' : 'other');
  const [step, setStep] = useState<'connection' | 'folders'>(source ? 'folders' : 'connection');
  const [available, setAvailable] = useState<string[]>(source?.folders ?? []);
  const [foldersLoaded, setFoldersLoaded] = useState(false);
  const [busy, setBusy] = useState<'check' | 'save'>();
  const [error, setError] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => { heading.current?.focus(); }, [step]);
  const field = <K extends keyof SourceForm>(key: K, value: SourceForm[K]) => setForm((prev) => ({ ...prev, [key]: value }));
  const run = async (action: 'check' | 'save', work: () => Promise<void>) => {
    setBusy(action);
    setError('');
    try { await work(); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(undefined); }
  };

  const discover = () => run('check', async () => {
    const { folders } = await api.post<{ folders: string[] }>(`${endpoint}/folders`,
      source ? { id: source.id, password: form.password } : {
        user: form.user.trim(), password: form.password, host: form.host.trim(), port: form.port, secure: form.secure,
      });
    if (!folders.length) throw new Error('The connection worked, but the server did not expose any folders.');
    setAvailable([...new Set([...folders, ...(form.folders ?? [])])]);
    setFoldersLoaded(true);
    setStep('folders');
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (step === 'connection') { void discover(); return; }
    void run('save', async () => {
      if (source) {
        await api.put(`${endpoint}/${source.id}`, { name: form.name, interval: form.interval, folders: form.folders, password: form.password });
      } else {
        await api.post(endpoint, { ...form, user: form.user.trim(), host: form.host.trim() });
      }
      saved();
    });
  };

  return (
    <form className="imap-card imap-form" onSubmit={submit}>
      <div className="imap-form-header">
        <h3 ref={heading} tabIndex={-1}>{source ? 'Edit backup settings' : step === 'connection' ? 'Connect your mailbox' : 'Choose what to back up'}</h3>
        {step === 'connection' ? <p>Viewer tests your connection before you choose which folders to copy.</p>
          : <p className="imap-connected"><EnvelopeSimple size={17} /> <strong>{form.user}</strong> <span>{form.host}</span></p>}
      </div>
      <fieldset disabled={!!busy} className="imap-fields">
        {step === 'connection' ? <>
          <fieldset className="imap-provider">
            <legend>Mail provider</legend>
            {([['gmail', 'Gmail'], ['other', 'Other IMAP provider']] as const).map(([value, label]) => (
              <label key={value} className={provider === value ? 'selected' : ''}>
                <input type="radio" name="imap-provider" checked={provider === value} onChange={() => {
                  setProvider(value);
                  setForm({ ...form, host: value === 'gmail' ? gmailHost : '', port: 993, secure: true, password: '', folders: null });
                  setAvailable([]); setFoldersLoaded(false);
                }} />{label}
              </label>
            ))}
          </fieldset>
          {provider === 'other' && <div className="imap-field-grid connection-fields">
            <label>IMAP hostname <input required placeholder="imap.example.com" value={form.host} onChange={(e) => field('host', e.target.value)} /></label>
            <label>Port <input type="number" min={1} max={65535} required value={form.port} onChange={(e) => field('port', Number(e.target.value))} /></label>
            <label>Encryption <select value={form.secure ? 'tls' : 'starttls'} onChange={(e) => setForm({ ...form, secure: e.target.value === 'tls', port: e.target.value === 'tls' ? 993 : 143 })}>
              <option value="tls">TLS</option><option value="starttls">STARTTLS</option>
            </select></label>
          </div>}
          <label>{provider === 'gmail' ? 'Gmail address' : 'IMAP username'} <input required type={provider === 'gmail' ? 'email' : 'text'}
            autoComplete="username" placeholder="you@example.com" value={form.user} onChange={(e) => field('user', e.target.value)} /></label>
          <label>{provider === 'gmail' ? 'Google app password' : 'IMAP password'} <input type="password" required
            autoComplete="new-password" value={form.password} onChange={(e) => field('password', e.target.value)} /></label>
          {provider === 'gmail' && <p className="imap-field-note">Use a Google app password. If your account can’t create one, you can import a Takeout file instead. <a href="/help/30-viewing-old-mail#back-up-a-live-mailbox-over-imap" target="_blank" rel="noopener noreferrer">Gmail setup guide</a></p>}
        </> : <>
          <fieldset className="imap-folders">
            <legend>Folders</legend>
            <label className="imap-choice"><input type="radio" name="folder-scope" checked={form.folders === null} onChange={() => field('folders', null)} />
              <span><strong>All folders</strong><small>Includes folders created later.</small></span></label>
            <label className="imap-choice"><input type="radio" name="folder-scope" checked={form.folders !== null}
              onChange={() => { field('folders', available); if (!foldersLoaded && source) void discover(); }} />
              <span><strong>Selected folders</strong><small>Choose the folders you want to back up.</small></span></label>
            {form.folders !== null && <>
              <div className="imap-folder-header">
                <span>{pluralFolders(form.folders.length)} selected</span>
                {source && <button type="button" className="btn ghost small" onClick={() => void discover()}>Refresh folders</button>}
              </div>
              <div className="imap-folder-list" aria-label="Available folders">
                {available.map((folder) => <label key={folder}><input type="checkbox" checked={form.folders!.includes(folder)}
                  onChange={(e) => field('folders', e.target.checked ? [...form.folders!, folder] : form.folders!.filter((path) => path !== folder))} />
                  <Folder size={16} /> <span>{folder}</span></label>)}
              </div>
            </>}
          </fieldset>
          <div className="imap-field-grid">
            <label>Backup name <input maxLength={150} placeholder={form.user} value={form.name} onChange={(e) => field('name', e.target.value)} /></label>
            <label>Sync every (minutes) <input type="number" min={5} max={1440} required value={form.interval}
              onChange={(e) => field('interval', Number(e.target.value))} /></label>
          </div>
          {!source && <label className="checkbox-line"><input type="checkbox" checked={form.showNotifications}
            onChange={(e) => field('showNotifications', e.target.checked)} /> Show notifications</label>}
          {source && <details className="imap-skipped">
            <summary>Change password</summary>
            <label>{provider === 'gmail' ? 'Google app password' : 'IMAP password'} <input type="password"
              autoComplete="new-password" placeholder="Leave blank to keep the saved password" value={form.password}
              onChange={(e) => field('password', e.target.value)} /></label>
          </details>}
        </>}
      </fieldset>
      {error && <p className="imap-error" role="alert">{error}</p>}
      <div className="imap-actions imap-form-actions">
        <button type="button" className="btn ghost" disabled={!!busy} onClick={close}>Cancel</button>
        {!source && step === 'folders' && <button type="button" className="btn" disabled={!!busy}
          onClick={() => { setStep('connection'); setError(''); }}>Back</button>}
        <button className="btn primary" disabled={!!busy || (step === 'folders' && form.folders?.length === 0)}>
          {busy === 'check' ? 'Checking connection…' : busy === 'save' ? 'Saving…' : step === 'connection' ? 'Test connection' : source ? 'Save changes' : 'Start backup'}
          {step === 'connection' && !busy && <ArrowRight size={16} />}
        </button>
      </div>
    </form>
  );
}

export default function ImapBackupSettings() {
  const [sources, setSources] = useState<Source[]>();
  const [otherMailboxes, setOtherMailboxes] = useState<Mailbox[]>([]);
  const [editing, setEditing] = useState<Source | 'new'>();
  const [importOpen, setImportOpen] = useState(false);
  const [busyId, setBusyId] = useState<number>();
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const refresh = useCallback(async () => {
    setSources(await api.get<Source[]>(endpoint));
    setLoadError('');
  }, []);
  useEffect(() => {
    const load = () => { void refresh().catch((e: Error) => setLoadError(e.message)); };
    load();
    const poll = window.setInterval(load, 5000);
    return () => window.clearInterval(poll);
  }, [refresh]);
  const refreshOtherMailboxes = useCallback(async () => {
    const accounts = await api.get<Mailbox[]>('/api/accounts');
    setOtherMailboxes(accounts.filter((account) => account.inboundKind !== 'imap_backup'));
  }, []);
  useEffect(() => {
    void refreshOtherMailboxes().catch((e: Error) => setActionError(e.message));
  }, [refreshOtherMailboxes]);
  const onImported = useCallback(() => {
    void refreshOtherMailboxes().catch((e: Error) => setActionError(e.message));
    void useMail.getState().refreshMailboxes();
    void useMail.getState().refreshLabels();
  }, [refreshOtherMailboxes]);
  const run = async (id: number, action: () => Promise<unknown>) => {
    setBusyId(id);
    setActionError('');
    try { await action(); await refresh(); }
    catch (e) { setActionError(e instanceof Error ? e.message : String(e)); }
    finally { setBusyId(undefined); }
  };

  return (
    <div className="imap-backup-page">
      <header className="imap-page-heading">
        <h2>IMAP backup</h2>
        <p>Keep a searchable copy of your mailbox, including attachments.</p>
      </header>
      <div className="imap-readonly"><LockSimple size={17} weight="duotone" /><p><strong>Read-only connection.</strong> Viewer keeps your copies even after messages are removed from the source.</p></div>
      {loadError && <p className="imap-error" role="alert">{loadError}</p>}
      {actionError && <p className="imap-error" role="alert">{actionError}</p>}
      {editing ? <BackupForm key={editing === 'new' ? 'new' : editing.id} source={editing === 'new' ? undefined : editing}
        close={() => setEditing(undefined)} saved={() => {
          setEditing(undefined);
          void refresh().catch((e: Error) => setLoadError(e.message));
        }} /> : <>
        {sources === undefined && !loadError && <p role="status">Loading backups…</p>}
        {sources?.length === 0 && <section className="imap-card imap-empty">
          <div className="imap-source-icon"><EnvelopeSimple size={25} weight="duotone" /></div>
          <div><h3>Back up a mailbox</h3><p>Connect Gmail or another IMAP provider to start a scheduled backup.</p></div>
          <button className="btn primary" onClick={() => setEditing('new')}><Plus size={16} /> Connect mailbox</button>
        </section>}
        {!!sources?.length && <section aria-label="Connected mailboxes">
          <div className="imap-section-heading"><h3>Connected mailboxes</h3>
            <button className="btn" onClick={() => setEditing('new')}><Plus size={16} /> Add mailbox</button>
          </div>
          <div className="imap-source-list">
            {sources.map((source) => <SourceCard key={source.id} source={source} busy={busyId === source.id}
              edit={() => { setActionError(''); setEditing(source); }} run={(action) => void run(source.id, action)}
              onNotificationsSaved={(showNotifications) => setSources((current) => current?.map((item) =>
                item.id === source.id ? { ...item, showNotifications } : item))} />)}
          </div>
        </section>}
      </>}
      {otherMailboxes.length > 0 && <section aria-label="Other mailboxes">
        <div className="imap-section-heading"><h3>Other mailboxes</h3></div>
        <div className="imap-source-list">
          {otherMailboxes.map((account) => <article key={account.id} className="imap-card">
            <div className="imap-source-heading">
              <div className="imap-source-icon"><EnvelopeSimple size={21} weight="duotone" /></div>
              <div><h3>{account.name || account.email}</h3>{account.name && account.name !== account.email && <p>{account.email}</p>}</div>
            </div>
            <MailboxNotificationsCheckbox accountId={account.id} accountName={account.name || account.email}
              checked={account.showNotifications !== false}
              onSaved={(showNotifications) => setOtherMailboxes((current) => current.map((item) =>
                item.id === account.id ? { ...item, showNotifications } : item))} />
          </article>)}
        </div>
      </section>}
      <section className="imap-card imap-import">
        <button type="button" className="imap-import-toggle" aria-expanded={importOpen} aria-controls="imap-takeout-form" onClick={() => setImportOpen(!importOpen)}>
          <Archive size={21} weight="duotone" />
          <span><strong>Import Gmail Takeout</strong><small>Use a ZIP or MBOX file you already downloaded.</small></span>
          <CaretDown className="imap-import-caret" size={16} aria-hidden="true" />
        </button>
        <div id="imap-takeout-form" hidden={!importOpen} className="imap-import-body">
          <GmailTakeoutSettings onImported={onImported} />
        </div>
      </section>
    </div>
  );
}
