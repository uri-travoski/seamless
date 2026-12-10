import { useEffect, useState } from 'react';
import { api } from '../../api/client';

interface FolderCoverage {
  account_id: number;
  email: string;
  path: string;
  reported: number | null;
  saved: number | null;
  last_error: string;
  checked_at: number;
  monitored: boolean;
}

export default function ArchiveCoverage({ isAdmin, resync }: { isAdmin: boolean; resync: (id: number) => Promise<void> }) {
  const [folders, setFolders] = useState<FolderCoverage[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState('');
  useEffect(() => {
    let active = true;
    const refresh = () => void api.get<FolderCoverage[]>('/api/health/archive-coverage').then((rows) => {
      if (active) { setFolders(rows); setFailed(false); }
    }).catch(() => { if (active) setFailed(true); });
    refresh();
    const timer = setInterval(refresh, 30_000);
    return () => { active = false; clearInterval(timer); };
  }, []);
  const check = async (drill: boolean) => {
    setChecking(true);
    setResult('');
    try {
      const r = await api.post<{ createdAt: number; rows: number; checked: number; includesEmails: boolean; missing: number; restored?: number; skippedColumns?: string[] }>('/api/health/recovery-check', { drill });
      setResult(`Backup from ${new Date(r.createdAt).toLocaleString()} read successfully. ${r.rows.toLocaleString()} database rows. ${r.includesEmails
        ? `${r.checked} sampled originals passed checksum verification. ${r.missing} originals were missing when the backup ran.`
        : 'This backup contains database rows only.'}${r.restored === undefined ? '' : ` Restored ${r.restored.toLocaleString()} rows into a temporary database.`}${r.skippedColumns?.length ? ` Skipped ${r.skippedColumns.length} columns or tables from an older schema.` : ''}`);
    } catch (error) {
      setResult(error instanceof Error ? error.message : 'Recovery check failed.');
    } finally {
      setChecking(false);
    }
  };

  return (
    <section className="health-card">
      <h3>Archive coverage</h3>
      <p className="dim">Folder counts reflect the last IMAP scan. Saved counts refer to messages recorded in Seamless.</p>
      {failed && <p role="status">Could not refresh folder coverage.</p>}
      {!failed && !folders?.length && <p>{folders ? 'Coverage will appear after the first IMAP sync.' : 'Loading coverage…'}</p>}
      {folders?.map((folder) => (
        <div className="health-row" key={`${folder.account_id}/${folder.path}`}>
          <div className="grow">
            <strong>{folder.path}</strong> <span className="dim">{folder.email}</span>
            <div>{folder.reported == null || folder.saved == null ? 'Coverage unavailable' : `${folder.saved.toLocaleString()} ${folder.monitored ? 'cached' : 'saved'} of ${folder.reported.toLocaleString()} reported`} · {new Date(Number(folder.checked_at)).toLocaleString()}</div>
            {folder.monitored && <div className="dim">Monitor keeps a recent local cache.</div>}
            {folder.last_error && <div className="health-note">{folder.last_error}</div>}
          </div>
          {(folder.last_error || (!folder.monitored && folder.reported !== folder.saved)) && <button className="btn small" onClick={() => void resync(folder.account_id)}>Retry sync</button>}
        </div>
      ))}
      {isAdmin && <>
        <button className="btn small" disabled={checking} onClick={() => void check(false)}>{checking ? 'Checking backup…' : 'Check latest backup recovery'}</button>
        {' '}<button className="btn small" disabled={checking} onClick={() => void check(true)}>Run isolated restore drill</button>
        {result && <p role="status">{result}</p>}
      </>}
    </section>
  );
}
