import { useEffect, useState } from 'react';
import { api } from '../../api/client';

type Settings = { mode: 'viewing'; tokens: { id: number; revoked: boolean; prefix: string }[] }
  | { mode: 'live'; available: boolean; connected: boolean };

export default function ViewerSearchSettings() {
  const [settings, setSettings] = useState<Settings>();
  const [token, setToken] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const load = () => api.get<Settings>('/api/viewer-search').then(setSettings);
  useEffect(() => { void load().catch(() => {}); }, []);

  const change = async (action: () => Promise<unknown>) => {
    setBusy(true); setNotice('');
    try { await action(); await load(); }
    catch (error) { setNotice(error instanceof Error ? error.message : 'Could not update Viewer search.'); }
    finally { setBusy(false); }
  };

  if (!settings) return null;
  return (
    <section>
      <h3>Search Seamless Viewer</h3>
      {settings.mode === 'viewing' ? <>
        <p className="settings-desc">Create a token for your Seamless account to search the Viewer mailboxes you can access.</p>
        <button className="btn" disabled={busy} onClick={() => void change(async () => {
          const result = await api.post<{ token: string }>('/api/viewer-search/token');
          setToken(result.token);
        })}>Create search token</button>
        {token && <div className="field">
          <label>Copy this token into Seamless. It is shown once.
            <input className="text-input" readOnly value={token} onFocus={(event) => event.target.select()} />
          </label>
          <button className="btn ghost" onClick={() => setToken('')}>Hide token</button>
        </div>}
        {settings.tokens.filter((entry) => !entry.revoked).map((entry) => (
          <p key={entry.id}><code>{entry.prefix}</code>{' '}
            <button className="btn ghost small" disabled={busy} onClick={() => void change(async () => {
              await api.del(`/api/viewer-search/token/${entry.id}`);
              if (token.startsWith(entry.prefix)) setToken('');
            })}>Revoke</button>
          </p>
        ))}
      </> : !settings.available ? (
        <p className="settings-desc">Set SEAMLESS_VIEWER_URL on the Seamless server to enable pairing.</p>
      ) : settings.connected ? (
        <p>Viewer connected.{' '}
          <button className="btn ghost" disabled={busy} onClick={() => void change(() => api.del('/api/viewer-search'))}>Disconnect</button>
        </p>
      ) : (
        <form onSubmit={(event) => {
          event.preventDefault();
          void change(async () => { await api.put('/api/viewer-search', { token: token.trim() }); setToken(''); });
        }}>
          <label className="field">Search token from Viewer
            <input className="text-input" type="password" autoComplete="off" value={token} onChange={(event) => setToken(event.target.value)} />
          </label>
          <button className="btn" disabled={busy || !token.trim()}>Connect Viewer</button>
        </form>
      )}
      {notice && <p role="status">{notice}</p>}
    </section>
  );
}
