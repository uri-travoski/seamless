import { useEffect, useId, useState } from 'react';
import { api } from '../../api/client.ts';

export interface CatchAllSource {
  id: number;
  email: string;
  kind?: string;
  inboundKind?: string;
  gmailTakeout?: boolean;
  catchall?: boolean;
  enabled?: boolean;
}

export function canSetUpCatchAll(source: CatchAllSource) {
  return !source.gmailTakeout && !source.catchall && source.enabled !== false
    && (source.kind ?? 'imap') === 'imap' && ['imap', 'pop3'].includes(source.inboundKind ?? 'imap');
}

type Probe = { token: string; address: string; state: 'waiting' | 'verified' | 'recipient-mismatch' | 'expired' };

export default function AccountCatchAllSetup({ source, onDone, onCancel }: {
  source: CatchAllSource;
  onDone: () => void;
  onCancel: () => void;
}) {
  const domainId = useId();
  const afterId = useId();
  const [domain, setDomain] = useState(source.email.split('@').at(-1) ?? '');
  const [after, setAfter] = useState(source.inboundKind === 'pop3' ? 'leave' : 'move');
  const [probe, setProbe] = useState<Probe | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const url = `/api/catchall/${source.id}/verify`;

  useEffect(() => {
    if (!probe || probe.state !== 'waiting') return;
    let stopped = false;
    let timer: number;
    const check = async () => {
      try {
        const { state } = await api.get<{ state: Probe['state'] }>(`${url}/${probe.token}`);
        if (stopped) return;
        setError('');
        if (state !== 'waiting') {
          setProbe({ ...probe, state });
          return;
        }
      } catch (reason) {
        if (!stopped) setError(reason instanceof Error ? reason.message : 'Could not check delivery. Retrying…');
      }
      if (!stopped) timer = window.setTimeout(check, 6000);
    };
    timer = window.setTimeout(check, 2500);
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [probe, url]);

  async function sendTest() {
    setBusy(true);
    setError('');
    setProbe(null);
    try {
      const sent = await api.post<{ token: string; address: string }>(url, { domain: domain.trim() });
      setProbe({ ...sent, state: 'waiting' });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not send the test.');
    } finally {
      setBusy(false);
    }
  }

  async function enable() {
    if (probe?.state !== 'verified') return;
    setBusy(true);
    setError('');
    try {
      await api.post('/api/catchall/enable-verified', {
        accountId: source.id, domains: [domain.trim()], after, verificationToken: probe.token,
      });
      onDone();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not enable catch-all routing.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="wizard">
      <h2>Set up catch-all delivery</h2>
      <p className="settings-desc">Configure catch-all delivery for your domain at your mail provider first. It should deliver to <strong>{source.email}</strong>. Seamless sends a test to a random address and checks whether that mailbox receives it with the original recipient intact.</p>
      <p className="settings-desc">Use a dedicated mailbox. Enabling routing makes it an intake source and takes its ordinary inbox out of the mailbox switcher. Mail in the provider’s Inbox is routed by recipient, and mail to addresses you haven’t created is held under Unknown addresses for one week by default.</p>
      <div className="field">
        <label htmlFor={domainId}>Catch-all domain</label>
        <input id={domainId} className="text-input" value={domain} autoComplete="off" spellCheck={false} disabled={busy}
          onChange={(event) => { setDomain(event.target.value); setProbe(null); setError(''); }} />
      </div>
      <div className="field">
        <label htmlFor={afterId}>Provider copy after Seamless processes the message</label>
        <select id={afterId} className="text-input" value={after} disabled={busy} onChange={(event) => setAfter(event.target.value)}>
          {source.inboundKind !== 'pop3' && <option value="move">Move to Seamless processed, then remove after 14 days</option>}
          <option value="leave">Leave at the provider</option>
          <option value="delete">Delete from the provider after processing</option>
        </select>
      </div>
      {probe && <p role="status" className="settings-desc">
        {probe.state === 'waiting' && <>Waiting for <strong>{probe.address}</strong> to arrive. Check the provider setup if it doesn’t arrive.</>}
        {probe.state === 'verified' && <>Verified. Mail to <strong>{probe.address}</strong> reached {source.email}.</>}
        {probe.state === 'recipient-mismatch' && 'The test arrived, but the provider did not preserve the original recipient in a form Seamless can route. Check the catch-all forwarding settings and test again.'}
        {probe.state === 'expired' && 'The test expired. Send a new test to continue.'}
      </p>}
      {error && <p role="alert" className="settings-desc danger">{error}</p>}
      <div className="settings-actions">
        <button className="btn" disabled={busy || !domain.trim()} onClick={() => void sendTest()}>{probe ? 'Send another test' : 'Send test mail'}</button>
        <button className="btn primary" disabled={busy || probe?.state !== 'verified'} onClick={() => void enable()}>Enable catch-all routing</button>
        <button className="btn ghost" disabled={busy} onClick={onCancel}>Back to Accounts</button>
      </div>
    </div>
  );
}
