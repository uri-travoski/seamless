import { useEffect, useState } from 'react';
import { api } from '../../api/client';

interface Mailbox {
  id: number;
  email: string;
  attachment_ocr: boolean;
}

export default function AttachmentOcr() {
  const [mailboxes, setMailboxes] = useState<Mailbox[]>([]);
  const [busy, setBusy] = useState<number | null>(null);
  const [status, setStatus] = useState('');
  useEffect(() => {
    void api.get<Mailbox[]>('/api/health/attachment-ocr').then(setMailboxes)
      .catch(() => setStatus('Could not load mailbox OCR settings.'));
  }, []);

  const change = async (mailbox: Mailbox, enabled: boolean) => {
    setBusy(mailbox.id);
    setStatus('');
    try {
      await api.put(`/api/health/attachment-ocr/${mailbox.id}`, { enabled });
      setMailboxes((current) => current.map((row) => row.id === mailbox.id ? { ...row, attachment_ocr: enabled } : row));
      setStatus(enabled ? `Indexing existing attachments in ${mailbox.email}.` : `Removed OCR text for ${mailbox.email}.`);
    } catch {
      setStatus('Could not change the OCR setting.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="health-card">
      <h3>Scanned attachment search</h3>
      <p className="dim">Recognize English text in attached images and scanned PDFs on this server.</p>
      {mailboxes.map((mailbox) => (
        <label key={mailbox.id} className="checkbox-line">
          <input type="checkbox" checked={mailbox.attachment_ocr} disabled={busy !== null}
            onChange={(event) => void change(mailbox, event.target.checked)} /> {mailbox.email}
        </label>
      ))}
      {status && <p role="status">{status}</p>}
    </section>
  );
}
