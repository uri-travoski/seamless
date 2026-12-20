import AutomationPreview from '../settings/AutomationPreview.tsx';
import { viewerSearchQuery } from '../ViewerSearchResults.tsx';
/** Gmail-style "show search options" panel: builds a search, or turns the same boxes into a filter. */
import { useEffect, useState } from 'react';
import type { FilterAction, FilterCondition } from '@seamless/shared';
import { api } from '../../api/client.ts';
import { toast } from '../../toast.ts';
import { useSession } from '../../state/session.ts';
import { useMail } from '../../state/mail.ts';

const WITHIN = [['', 'Any time'], ['1d', '1 day'], ['3d', '3 days'], ['1w', '1 week'], ['2w', '2 weeks'], ['1m', '1 month'], ['2m', '2 months'], ['6m', '6 months'], ['1y', '1 year']] as const;
const quote = (v: string) => (/\s/.test(v) ? `"${v.replace(/"/g, '')}"` : v);

interface Form { mailbox: string; label: string; after: string; before: string; filetype: string; filename: string; viewer: boolean; from: string; to: string; subject: string; words: string; sizeOp: '>' | '<'; sizeNum: string; sizeUnit: 'kb' | 'mb'; within: string; hasAttachment: boolean; unread: boolean }
const EMPTY: Form = { mailbox: '', label: '', after: '', before: '', filetype: '', filename: '', viewer: false, from: '', to: '', subject: '', words: '', sizeOp: '>', sizeNum: '', sizeUnit: 'mb', within: '', hasAttachment: false, unread: false };

const searchFields = {
  from: 'from', to: 'to', subject: 'subject', mailbox: 'mailbox', label: 'label',
  after: 'after', before: 'before', filetype: 'filetype', filename: 'filename', newer_than: 'within',
} as const;

export function searchTokens(query: string): string[] {
  return query.match(/\w+:"[^"]*"|"[^"]*"|[^\s]+/g) ?? [];
}

function parseForm(initial: string): Form {
  const query = viewerSearchQuery(initial);
  const form = { ...EMPTY, viewer: query.requested };
  const words: string[] = [];
  for (const token of searchTokens(query.text)) {
    const match = /^(\w+):("?)(.+?)\2$/.exec(token);
    const key = match?.[1].toLowerCase() ?? '';
    const field = searchFields[key as keyof typeof searchFields];
    if (match && Object.hasOwn(searchFields, key) && !form[field]) form[field] = match[3];
    else if (token === 'has:attachment') form.hasAttachment = true;
    else if (token === 'is:unread') form.unread = true;
    else {
      const size = /^size([<>])(\d+(?:\.\d+)?)(kb|mb)$/i.exec(token);
      if (size && !form.sizeNum) {
        form.sizeOp = size[1] as Form['sizeOp'];
        form.sizeNum = size[2];
        form.sizeUnit = size[3].toLowerCase() as Form['sizeUnit'];
      } else words.push(token);
    }
  }
  return { ...form, words: words.join(' ') };
}

export function buildQuery(f: Form): string {
  const p: string[] = [];
  if (f.from.trim()) p.push(`from:${quote(f.from.trim())}`);
  if (f.to.trim()) p.push(`to:${quote(f.to.trim())}`);
  if (f.subject.trim()) p.push(`subject:${quote(f.subject.trim())}`);
  if (f.words.trim()) p.push(f.words.trim());
  if (f.hasAttachment) p.push('has:attachment');
  if (f.mailbox) p.push(`mailbox:${quote(f.mailbox)}`);
  if (f.label) p.push(`label:${quote(f.label)}`);
  if (f.after) p.push(`after:${f.after}`);
  if (f.before) p.push(`before:${f.before}`);
  if (f.filetype) p.push(`filetype:${f.filetype}`);
  if (f.filename.trim()) p.push(`filename:${quote(f.filename.trim())}`);
  if (f.unread) p.push('is:unread');
  if (Number(f.sizeNum) > 0) p.push(`size${f.sizeOp}${Number(f.sizeNum)}${f.sizeUnit}`);
  if (f.within) p.push(`newer_than:${f.within}`);
  if (p.length && f.viewer) p.push('viewer:yes');
  return p.join(' ');
}

/** Conditions for a filter. Size and date can't be filter conditions (a filter runs on arrival), so they are left out. */
export function buildConditions(f: Form): FilterCondition[] {
  const c: FilterCondition[] = [];
  if (f.from.trim()) c.push({ field: 'from', op: 'contains', value: f.from.trim() });
  if (f.to.trim()) c.push({ field: 'to', op: 'contains', value: f.to.trim() });
  if (f.subject.trim()) c.push({ field: 'subject', op: 'contains', value: f.subject.trim() });
  if (f.words.trim()) c.push({ field: 'body', op: 'contains', value: f.words.trim() });
  if (f.hasAttachment) c.push({ field: 'has_attachment', op: 'equals', value: 'yes' });
  return c;
}

export default function AdvancedSearch({ initial, onSearch, onClose }: { initial?: string; onSearch: (q: string) => void; onClose: () => void }) {
  const viewing = useSession((s) => s.mode === 'viewing');
  const labels = useMail((s) => s.labels);
  const overview = useMail((s) => s.overview);
  const [paired, setPaired] = useState(false);
  useEffect(() => {
    if (viewing) return;
    void api.get<{ available: boolean; connected: boolean }>('/api/viewer-search')
      .then((r) => setPaired(r.available && r.connected)).catch(() => {});
  }, [viewing]);
  const [f, setF] = useState<Form>(() => parseForm(initial ?? ''));
  const [step, setStep] = useState<'search' | 'filter'>('search');
  const [skipInbox, setSkipInbox] = useState(false);
  const [markRead, setMarkRead] = useState(false);
  const [star, setStar] = useState(false);
  const [del, setDel] = useState(false);
  const [labelId, setLabelId] = useState('');
  const [applyExisting, setApplyExisting] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<Form>) => setF((x) => ({ ...x, ...patch }));
  const conditions = buildConditions(f);
  const query = buildQuery(f);
  const droppedForFilter = Number(f.sizeNum) > 0 || f.within || f.unread || f.after || f.before || f.mailbox || f.label || f.filetype || f.filename || f.viewer;

  const actions: FilterAction[] = [];
  if (skipInbox) actions.push({ type: 'move', value: 'archive' });
  if (markRead) actions.push({ type: 'markRead' });
  if (star) actions.push({ type: 'star' });
  if (labelId) actions.push({ type: 'label', value: labelId });
  if (del) actions.push({ type: 'delete' });

  const submitFilter = async () => {
    setBusy(true);
    try {
      const name = conditions.map((c) => `${c.field}: ${c.value}`).join(' · ').slice(0, 80) || 'New filter';
      const { id } = await api.post<{ id: number }>('/api/filters', { name, conditions, actions, match: 'all', stop: false });
      let n = 0;
      if (applyExisting) n = (await api.post<{ applied: number }>(`/api/filters/${id}/run`)).applied;
      toast(applyExisting ? `Filter created — ${n} existing message${n === 1 ? '' : 's'} in the Inbox updated` : 'Filter created');
      onClose();
    } catch (e: any) { toast(e?.message ?? 'Could not create the filter', 'error'); } finally { setBusy(false); }
  };

  const row = (label: string, el: React.ReactNode) => (<label className="adv-row"><span>{label}</span>{el}</label>);
  const txt = (k: 'from' | 'to' | 'subject' | 'words', ph = '') => (
    <input className="text-input" value={f[k]} placeholder={ph} onChange={(e) => set({ [k]: e.target.value } as any)}
      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (query) onSearch(query); } }} />
  );

  return (
    <div className="adv-search" role="dialog" aria-label="Search options">
      {step === 'search' ? (
        <>
          {row('From', txt('from'))}
          {row('To', txt('to'))}
          {row('Subject', txt('subject'))}
          {row('Has the words', txt('words'))}
          {row('Mailbox', <select className="text-input" value={f.mailbox} onChange={(e) => set({ mailbox: e.target.value })}>
            <option value="">Current scope</option>
            {[...new Set([...(overview?.mailboxes ?? []), ...(overview?.shared ?? [])].map((mailbox) => mailbox.email))]
              .map((email) => <option key={email}>{email}</option>)}
          </select>)}
          {row('Label', <select className="text-input" value={f.label} onChange={(e) => set({ label: e.target.value })}>
            <option value="">Any label</option>{labels.map((label) => <option key={label.id}>{label.name}</option>)}
          </select>)}
          {row('From date', <input className="text-input" type="date" value={f.after} onChange={(e) => set({ after: e.target.value })} />)}
          {row('Before date', <input className="text-input" type="date" value={f.before} onChange={(e) => set({ before: e.target.value })} />)}
          {row('Attachment type', <select className="text-input" value={f.filetype} onChange={(e) => set({ filetype: e.target.value })}>
            <option value="">Any type</option>
            {Object.entries({ pdf: 'PDF', image: 'Image', document: 'Document', spreadsheet: 'Spreadsheet', presentation: 'Presentation', archive: 'Compressed archive' })
              .map(([value, title]) => <option key={value} value={value}>{title}</option>)}
          </select>)}
          {row('Attachment filename', <input className="text-input" value={f.filename} onChange={(e) => set({ filename: e.target.value })} placeholder="invoice*.pdf" />)}
          {row('Size', (
            <span className="adv-inline">
              <select className="text-input" value={f.sizeOp} onChange={(e) => set({ sizeOp: e.target.value as any })}><option value=">">greater than</option><option value="<">less than</option></select>
              <input className="text-input" type="number" min={0} style={{ width: 80 }} value={f.sizeNum} onChange={(e) => set({ sizeNum: e.target.value })} />
              <select className="text-input" value={f.sizeUnit} onChange={(e) => set({ sizeUnit: e.target.value as any })}><option value="kb">KB</option><option value="mb">MB</option></select>
            </span>
          ))}
          {row('Date within', <select className="text-input" value={f.within} onChange={(e) => set({ within: e.target.value })}>{WITHIN.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select>)}
          <div className="adv-checks">
            <label><input type="checkbox" checked={f.hasAttachment} onChange={(e) => set({ hasAttachment: e.target.checked })} /> Has attachment</label>
            <label><input type="checkbox" checked={f.unread} onChange={(e) => set({ unread: e.target.checked })} /> Unread only</label>
          </div>
          {paired && <label className="checkbox-line"><input type="checkbox" checked={f.viewer} onChange={(e) => set({ viewer: e.target.checked })} /> Also search Seamless Viewer</label>}
          <div className="adv-foot">
            <button className="linklike" onClick={() => setF({ ...EMPTY })}>Reset</button>
            <span style={{ flex: 1 }} />
            {!viewing && <button className="btn ghost" disabled={conditions.length === 0} title={conditions.length === 0 ? 'Fill in at least one box first' : 'Make a filter from these boxes'} onClick={() => setStep('filter')}>Create filter</button>}
            <button className="btn primary" disabled={!query} onClick={() => onSearch(query)}>Search</button>
          </div>
        </>
      ) : (
        <>
          <p className="adv-note">When a message <strong>arrives</strong> that matches
            {' '}{conditions.map((c) => `${c.field === 'has_attachment' ? 'has an attachment' : `${c.field} contains “${c.value}”`}`).join(' and ')}, then:</p>
          {droppedForFilter && <p className="adv-warn">Only the sender, recipient, subject, words and attachment checkbox apply to incoming-mail filters.</p>}
          <div className="adv-checks col">
            <label><input type="checkbox" checked={skipInbox} onChange={(e) => setSkipInbox(e.target.checked)} /> Skip the Inbox (Archive it)</label>
            <label><input type="checkbox" checked={markRead} onChange={(e) => setMarkRead(e.target.checked)} /> Mark it as read</label>
            <label><input type="checkbox" checked={star} onChange={(e) => setStar(e.target.checked)} /> Star it</label>
            <label>Apply the label{' '}
              <select className="text-input" value={labelId} onChange={(e) => setLabelId(e.target.value)}>
                <option value="">Choose label…</option>{labels.map((l) => <option key={l.id} value={String(l.id)}>{l.name}</option>)}
              </select></label>
            <label><input type="checkbox" checked={del} onChange={(e) => setDel(e.target.checked)} /> Delete it (move to Bin)</label>
            <label><input type="checkbox" checked={applyExisting} onChange={(e) => setApplyExisting(e.target.checked)} /> Also apply to matching mail already in the Inbox</label>
          </div>
          <div className="adv-foot">
            <button className="linklike" onClick={() => setStep('search')}>‹ Back</button>
            <span style={{ flex: 1 }} />
            {!applyExisting && <button className="btn primary" disabled={busy || actions.length === 0} onClick={() => void submitFilter()}>Create filter</button>}
          </div>
          {applyExisting && <AutomationPreview kind="filters" filter={{ name: 'New filter', conditions, actions, match: 'all', stop: false }} bulkDraft
            disabled={busy || actions.length === 0} onApply={submitFilter} applyLabel="Create filter and apply to all Inbox matches" />}
        </>
      )}
    </div>
  );
}
