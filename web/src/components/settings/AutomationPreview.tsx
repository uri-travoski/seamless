import { useState } from 'react';
import type { ApiFilter, ApiRule } from '@seamless/shared';
import { api } from '../../api/client';
import { useMail } from '../../state/mail';

interface PreviewResult {
  sampled: number;
  matched: number;
  results: {
    id: string;
    subject: string;
    mailbox: string;
    steps: { name: string; stop: boolean; actions: string[] }[];
    outcome: string[];
    warnings: string[];
  }[];
}

interface Props {
  kind: 'filters' | 'rules';
  filter?: Partial<ApiFilter>;
  rule?: Partial<ApiRule>;
  bulkFilterId?: number;
  bulkDraft?: boolean;
  onApply?: () => Promise<void>;
  applyLabel?: string;
  onCancel?: () => void;
  disabled?: boolean;
}

export default function AutomationPreview({ kind, filter, rule, bulkFilterId, bulkDraft, onApply, applyLabel, onCancel, disabled }: Props) {
  const mailboxes = useMail((state) => state.overview?.mailboxes);
  const [accountId, setAccountId] = useState('');
  const [subject, setSubject] = useState('');
  const [status, setStatus] = useState('');
  const [pending, setPending] = useState(false);
  const [preview, setPreview] = useState<{ signature: string; result: PreviewResult }>();
  const payload = { filter, rule, bulkFilterId, bulkDraft, accountId: accountId ? Number(accountId) : undefined, subject: subject.trim() };
  const signature = JSON.stringify(payload);
  const result = preview?.signature === signature ? preview.result : undefined;
  const run = async () => {
    setStatus('');
    setPending(true);
    try {
      const data = await api.post<PreviewResult>(`/api/${kind}/preview`, payload);
      setPreview({ signature, result: data });
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not preview automation.');
    } finally {
      setPending(false);
    }
  };
  const apply = async () => {
    if (!onApply) return;
    setStatus('');
    setPending(true);
    try { await onApply(); }
    catch (error) { setStatus(error instanceof Error ? error.message : 'Could not apply automation.'); }
    finally { setPending(false); }
  };

  return (
    <section className="automation-preview" aria-label="Automation preview">
      <h3>Preview on existing mail</h3>
      <p className="settings-desc">
        Test the latest 40 eligible messages. The preview leaves messages, hit counts and jobs unchanged.
        {kind === 'rules' || (bulkFilterId === undefined && !bulkDraft) ? ' AI and processor notes can change the eventual classification.' : ''}
      </p>
      {(rule || filter) && <p className="dim">The preview treats this draft as enabled.</p>}
      <div className="field-row">
        <label className="field">Sample mailbox
          <select className="text-input" value={accountId} onChange={(event) => setAccountId(event.target.value)}>
            <option value="">All my mailboxes</option>
            {mailboxes?.map((mailbox) => <option key={mailbox.id} value={mailbox.id}>{mailbox.email}</option>)}
          </select>
        </label>
        <label className="field">Subject contains
          <input className="text-input" value={subject} maxLength={200} onChange={(event) => setSubject(event.target.value)} />
        </label>
      </div>
      <button type="button" className="btn" disabled={disabled || pending} onClick={() => void run()}>{pending ? 'Working…' : 'Run preview'}</button>
      {onCancel && <button type="button" className="btn ghost" disabled={pending} onClick={onCancel}>Close preview</button>}
      {status && <p role="status">{status}</p>}
      {result && <>
        <p role="status">{result.matched} of {result.sampled} sampled messages matched.</p>
        {result.results.map((row) => (
          <details key={row.id} className="automation-preview-result" open={row.warnings.length > 0 || undefined}>
            <summary>{row.subject || '(no subject)'} <span className="dim">· {row.mailbox}</span></summary>
            <ol>
              {row.steps.map((step, index) => (
                <li key={index}><strong>{step.name}</strong> · {step.actions.join(', ')}{step.stop ? ' · stops further matches in this stage' : ''}</li>
              ))}
            </ol>
            {row.outcome.length > 0 && <p>{row.outcome.join(' · ')}</p>}
            {row.warnings.map((warning) => <p className="health-note" key={warning}>{warning}</p>)}
          </details>
        ))}
        {onApply && <button type="button" className="btn primary" disabled={disabled || pending} onClick={() => void apply()}>{applyLabel}</button>}
      </>}
    </section>
  );
}
