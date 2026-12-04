import { useEffect, useState, type FormEvent } from 'react';
import { ApiError, api, uploadGmailTakeout } from '../../api/client.ts';

interface ImportStatus {
  status: 'uploading' | 'importing' | 'done' | 'failed';
  imported: number;
  duplicates: number;
  error?: string;
}

const endpoint = '/api/accounts/gmail-takeout';

export default function GmailTakeoutSettings({ onImported }: { onImported: () => void }) {
  const [name, setName] = useState('Gmail Backup');
  const [email, setEmail] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [job, setJob] = useState<ImportStatus | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const busy = uploading || job?.status === 'uploading' || job?.status === 'importing';

  useEffect(() => {
    let mounted = true;
    let timer: ReturnType<typeof setTimeout>;
    const refresh = async () => {
      try {
        const status = await api.get<ImportStatus | null>(endpoint);
        if (!mounted) return;
        setJob(status);
        if (status?.status === 'uploading' || status?.status === 'importing') {
          timer = setTimeout(() => void refresh(), 1500);
        } else if (status) {
          onImported();
        }
      } catch {
        if (mounted) setError('Could not check import progress. Reopen Settings to retry.');
      }
    };
    if (!uploading) void refresh();
    return () => { mounted = false; clearTimeout(timer); };
  }, [uploading, onImported]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!file || busy) return;
    setError('');
    setUploading(true);
    try {
      setJob(await uploadGmailTakeout<ImportStatus>(name, email, file));
    } catch (e) {
      setError(e instanceof ApiError && e.status === 413
        ? 'The upload exceeded the server or proxy limit. Choose a smaller Takeout ZIP or MBOX file.'
        : e instanceof Error ? e.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <form onSubmit={(event) => void submit(event)}>
      <p className="settings-desc">
        Import a Google Takeout ZIP or Gmail MBOX into a local archive mailbox.
        For a multi-part export, import each file with the same mailbox name and Gmail address.
      </p>
      <div className="field-row">
        <label className="field">Archive mailbox name
          <input className="text-input" value={name} maxLength={150} required disabled={busy} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="field">Gmail address
          <input className="text-input" type="email" value={email} required disabled={busy} onChange={(e) => setEmail(e.target.value)} />
        </label>
      </div>
      <label className="field">Takeout ZIP or MBOX
        <input type="file" accept=".zip,.mbox" required disabled={busy} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </label>
      <button className="btn primary" disabled={busy || !file}>Import Gmail archive</button>
      <p role="status">
        {uploading || job?.status === 'uploading' ? 'Uploading. Keep this tab open until the upload finishes.'
          : job?.status === 'importing' ? `Importing… ${job.imported} saved, ${job.duplicates} already present.`
          : job?.status === 'done' ? `Import complete. ${job.imported} saved, ${job.duplicates} already present.`
          : job?.status === 'failed' ? `Import stopped after saving ${job.imported} messages. After fixing the issue, retry the same file, mailbox name, and Gmail address.` : ''}
      </p>
      {(error || job?.error) && <p role="alert" className="alert-error">{error || job?.error}</p>}
    </form>
  );
}
