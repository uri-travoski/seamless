import './reader.css';
import { displayLocale, displayZone, dayKey } from '../displayTime.ts';
import { createPortal } from 'react-dom';
import interLatin from '@fontsource-variable/inter/files/inter-latin-wght-normal.woff2?url';
import MessageDetails, { type MessageDetailSection } from './MessageDetails.tsx';
import { Suspense, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { stopReceivingMail, keepMessage, keepAllFrom } from './settings/DisposableSettings.tsx';
import type { ApiEmail, ApiEmailBody } from '@seamless/shared';
import { useMail } from '../state/mail.ts';
import { useNotifs } from '../state/notifications.ts';
import { AttachmentMatch } from './AttachmentMatch.tsx';
import { useSession } from '../state/session.ts';
import { useCompose } from '../state/compose.ts';
import { useTemplates } from '../state/templates.ts';
import { matchIdentity, fetchBody, api } from '../api/client.ts';
import { cache } from '../api/cache.ts';
import { toast } from '../toast.ts';
import SnoozeButton from './SnoozeMenu.tsx';
import { NewsletterPrompt } from './NewsletterPrompt.tsx';
import PgpBar from './PgpBar.tsx';
import { FollowupBanner } from './FollowupMenu.tsx';
import LabelPicker from './LabelPicker.tsx';
import { readableTextOn } from './LabelColorPicker.tsx';
import { EmailMenuItems } from './EmailMenu.tsx';
import { actions } from '../state/actions.ts';
import { ComposeWindow } from './ComposeDock.tsx';

import { MoveMenu } from './MessageList.tsx';
import {
  DownloadIcon, EyeIcon, ImageIcon, AttachIcon, PencilIcon, ReplyIcon, ReplyAllIcon, ForwardIcon,
  EnvelopeOpenIcon, BackIcon, ArchiveToolbarIcon, JunkIcon, TrashIcon, EnvelopeIcon, SparkleIcon, CloseIcon,
  KebabIcon, SourceIcon, NoteIcon, ScheduledIcon, RestoreMailIcon, StarIcon, ShieldWarnIcon, SidebarCollapseIcon,
  SnoozeIcon, CaretDownIcon,
} from '../icons.tsx';
import { IconContext } from '@phosphor-icons/react';
import SharedThread from './SharedThread.tsx';
import InviteCard from './InviteCard.tsx';
import ImageLightbox, { type ImagePreview } from './ImageLightbox.tsx';

function fmtSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function PlainBody({ text }: { text: string }) {
  const lines = text.split(/\r?\n/);
  const quote = lines.findIndex((line, i) => i > 0 && (/^On .+ wrote:\s*$/.test(line) || /^-{2,} Original Message -{2,}$/.test(line) || /^\s*>/.test(line)));
  const signature = lines.findIndex((line, i) => i > 0 && /^(?:-- |(?:kind regards|regards|sincerely|best regards|cheers),?\s*$)/i.test(line) && (quote < 0 || i < quote));
  const end = signature >= 0 ? signature : quote >= 0 ? quote : lines.length;
  return <div className="plain">
    <div>{lines.slice(0, end).join('\n').trimEnd()}</div>
    {signature >= 0 && <div className="read-fold">{lines.slice(signature, quote < 0 ? undefined : quote).join('\n')}</div>}
    {quote >= 0 && <details className="read-fold"><summary>Quoted text</summary>{lines.slice(quote).join('\n')}</details>}
  </div>;
}

/** Sandboxed iframe (no scripts) with auto-height for HTML mail. */
function HtmlBody({ html, fontSize, fontFamily, bundledInter, blockLinks = false, onPreview }: {
  html: string; fontSize: number; fontFamily: string; bundledInter: boolean; blockLinks?: boolean; onPreview: (image: ImagePreview) => void;
}) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(120);

  const fam = fontFamily.trim();
  const fontImport = bundledInter
    ? `@font-face { font-family: 'Inter Variable'; src: url('${interLatin}') format('woff2'); font-weight: 100 900; font-display: swap; }`
    : fam ? `@import url('https://fonts.googleapis.com/css2?family=${encodeURIComponent(fam).replace(/%20/g, '+')}:wght@400;500;600;700&display=swap');` : '';
  const stack = bundledInter ? "'Inter Variable', system-ui, sans-serif" : fam ? `'${fam.replace(/'/g, '')}', -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif` : '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';

  const doc = `<!doctype html><html><head><meta charset="utf-8"><base target="_blank"><style>
    ${fontImport}
    html { background: #ffffff; }
    body { margin: 0; padding: 2px 0; font-family: ${stack}; background: #ffffff;
      font-size: ${fontSize}px; line-height: 1.55; color: #23282e; word-wrap: break-word; }
    img { max-width: 100%; height: auto; }
    img[data-preview-filename] {
      width: auto !important; height: auto !important;
      max-width: min(100%, 240px) !important; max-height: 180px !important;
      cursor: zoom-in;
    }
    img[data-preview-filename]:focus-visible { outline: 2px solid #2563eb; outline-offset: 2px; }
    img.md-blocked-img { min-width: 60px; min-height: 24px; background: #f0f2f4 url('data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><text y="15" font-size="14">🖼</text></svg>') center no-repeat; border: 1px dashed #cdd4da; }
    blockquote { border-left: 3px solid #cdd4da; margin: 0.4em 0; padding-left: 12px; color: #5b6570; }
    pre { white-space: pre-wrap; }
    table { max-width: 100%; }
    ${blockLinks ? 'a { pointer-events: none; cursor: default; text-decoration: line-through; color: #8a8f98 !important; }' : ''}
  </style></head><body>${html}</body></html>`;

  useEffect(() => {
    const iframe = ref.current;
    if (!iframe) return;
    const observer = new ResizeObserver(() => {
      const body = iframe.contentDocument?.body;
      if (!body) return;
      const next = Math.min(Math.max(body.scrollHeight, Math.ceil(body.getBoundingClientRect().height)) + 8, 20000);
      setHeight((current) => Math.abs(next - current) > 4 ? next : current);
    });
    const observeBody = () => {
      observer.disconnect();
      const body = iframe.contentDocument?.body;
      if (body) observer.observe(body);
    };
    iframe.addEventListener('load', observeBody);
    observeBody();
    return () => { iframe.removeEventListener('load', observeBody); observer.disconnect(); };
  }, [doc]);

  const bindImagePreviews = () => {
    const frame = ref.current?.contentDocument;
    const quotes = frame?.querySelectorAll('blockquote[type="cite"], .gmail_quote, .yahoo_quoted, .gmail_signature');
    for (const quote of quotes ?? []) {
      if (!frame || quote.closest('details')) continue;
      const fold = frame.createElement('details');
      const summary = frame.createElement('summary');
      summary.textContent = quote.matches('.gmail_signature') ? 'Signature' : 'Quoted text';
      fold.append(summary);
      quote.before(fold);
      fold.append(quote);
    }
    const images = ref.current?.contentDocument?.querySelectorAll<HTMLImageElement>('img[data-preview-filename]');
    for (const image of images ?? []) {
      const thumbnail = image.getAttribute('src');
      if (!thumbnail || !/^\/api\/blob\/m\d+\/\d+\?thumbnail=1$/.test(thumbnail)) continue;
      const url = thumbnail.split('?')[0];
      const filename = image.dataset.previewFilename || 'Inline image';
      image.tabIndex = 0;
      image.setAttribute('role', 'button');
      image.setAttribute('aria-label', `Preview ${filename}`);
      if (image.complete && !image.naturalWidth) image.src = url;
      image.onerror = () => { if (image.getAttribute('src') === thumbnail) image.src = url; };
      const activate = (event: Event) => {
        event.preventDefault();
        event.stopPropagation();
        onPreview({ url, filename });
      };
      image.onclick = activate;
      image.onkeydown = (event) => { if (event.key === 'Enter' || event.key === ' ') activate(event); };
    }
  };

  return <iframe ref={ref} onLoad={bindImagePreviews} sandbox={blockLinks ? 'allow-same-origin' : 'allow-same-origin allow-popups'} srcDoc={doc} style={{ height }} title="Message" />;
}

/** Which disposable address this mail came in on: Stop / Start, and the one-week countdown with Keep. */
function DisposableChip({ email }: { email: ApiEmail }) {
  const refreshCurrent = useMail((s) => s.refreshCurrent);
  const viewing = useSession((s) => s.mode === 'viewing');
  const d = email.disposable;
  const after = () => { void refreshCurrent(); };
  if (!d) return !viewing && email.catchAllStopAddress ? (
    <div className="disposable-chip">
      <span className="chip">{email.catchAllStopAddress}</span>
      <button className="btn ghost danger" onClick={() => void stopReceivingMail(email, after)}>Permanently stop receiving emails at this address</button>
    </div>
  ) : null;
  const days = d.deleteAt ? Math.max(0, Math.ceil((d.deleteAt - Date.now()) / 86_400_000)) : null;
  return (
    <div className="disposable-chip" title={d.address}>
      <span className="chip">{d.label || d.address}</span>
      <span className="dim"> {d.status === 'active' ? d.address : `${d.address} (stopped)`}</span>{' '}
      {!viewing && (d.status === 'active'
        ? <button className="btn ghost danger" onClick={() => void stopReceivingMail(email, after)}>Permanently stop receiving emails at this address</button>
        : <button className="btn ghost" onClick={() => void api.post(`/api/disposable/${d.id}/start`).then(after)}>Start</button>)}
      {days !== null && !d.kept && <>
        {' '}<span className="dim">Deleted in {days === 0 ? 'less than a day' : `${days} day${days === 1 ? '' : 's'}`}</span>{' '}
        <button className="btn ghost" onClick={() => void keepMessage(email.id, after)}>Keep</button>
        <button className="btn ghost" onClick={() => void keepAllFrom(d.id, after)}>Keep all from this address</button>
      </>}
      {d.kept && <span className="dim"> Kept</span>}
    </div>
  );
}

/** Delivery failed for one or more recipients of this sent message (T3 F-22). */
function BounceBanner({ email }: { email: ApiEmail }) {
  if (!email.bounced?.length) return null;
  return (
    <div className="bounce-banner" role="alert">
      <strong>Not delivered</strong>
      <ul>{email.bounced.map((b) => <li key={b.recipient}><b>{b.recipient}</b>{b.status ? ` (${b.status})` : ''}{b.diagnostic ? ` — ${b.diagnostic}` : ''}</li>)}</ul>
    </div>
  );
}

/** Phishing / lookalike warning (T2 F-20). High risk also switches the links off until you say so. */
function RiskBanner({ email, linksOn, onEnableLinks }: { email: ApiEmail; linksOn: boolean; onEnableLinks: () => void }) {
  const r = email.risk;
  const refreshCurrent = useMail((s) => s.refreshCurrent);
  if (!r) return null;
  const similar = r.reasons.find(x => x.code === 'lookalike')?.text.match(/domain (\S+) looks very like ([^,]+),/);
  const high = r.level === 'high';
  const safe = async () => {
    try { await api.post(`/api/risk/${email.id}/safe`); toast(`${email.from[0]?.email ?? 'The sender'} is now trusted`); await refreshCurrent(); }
    catch { toast('Could not save', 'error'); }
  };
  const report = async () => {
    try { await api.post(`/api/risk/${email.id}/report`); toast('Reported and moved to Spam'); await refreshCurrent(); }
    catch { toast('Could not report', 'error'); }
  };
  return (
    <div className={`risk-banner ${r.level}`} role="alert">
      <div className="risk-head"><ShieldWarnIcon size={18} weight="fill" /> <strong>{high ? 'Be careful — this may be a scam' : 'Take care with this message'}</strong></div>
      <div className="risk-address">From <bdi>{email.from[0]?.email}</bdi>{high && !linksOn && ' · Links blocked'}</div>
      {similar && <details><summary>Compare domains</summary>
        {[similar[1], similar[2]].map((domain, index) => <div key={index}>{index ? 'Known domain' : 'This sender'} · <bdi dir="ltr">{[...domain].map((ch, j) =>
          ch === similar[2 - index][j] ? ch : <strong key={j} style={{ textDecoration: 'underline' }}>{ch}</strong>)}</bdi></div>)}
      </details>}
      <ul>{r.reasons.map((x) => <li key={x.code}>{x.text}</li>)}</ul>
      <div className="risk-actions">
        <button className="btn danger small" onClick={() => void report()}>Report phishing</button>
        <button className="btn small" onClick={() => { if (window.confirm("Trust this sender for future messages?")) void safe(); }}>This is safe</button>
        {high && !linksOn && <button className="btn ghost small" onClick={() => { if (window.confirm("Enable links in this suspicious message?")) onEnableLinks(); }}>Enable links anyway</button>}
        {high && linksOn && <span className="dim">Links are on — be careful.</span>}
      </div>
    </div>
  );
}

/** Review lane: one-tap decision for mail the cascade would not guess about. */
function ReviewBanner({ email }: { email: ApiEmail }) {
  const patchEmail = useMail((s) => s.patchEmail);
  const labels = useMail((s) => s.labels);
  const destroy = useMail((s) => s.destroy);
  const refreshMailboxes = useMail((s) => s.refreshMailboxes);
  const [picking, setPicking] = useState(false);

  const resolve = async (labelIds: number[] | null) => {
    try {
      await api.post(`/api/review/${email.id}/resolve`, labelIds ? { labelIds } : {});
      patchEmail(email.id, { needsReview: false, labelIds: labelIds ?? email.labelIds });
      void refreshMailboxes();
    } catch { toast('Could not resolve', 'error'); }
  };

  return (
    <div className="review-banner">
      <div className="review-q">This one needs your call — what should happen to mail like this?</div>
      <div className="review-actions">
        <button className="btn" onClick={() => void resolve(null)}>Keep as is</button>
        <button className="btn" onClick={() => setPicking((v) => !v)}>Label…</button>
        <button className="btn danger" onClick={() => { void resolve(null); destroy(email.id); }}>Move to Bin</button>
      </div>
      {picking && (
        <div className="review-labels">
          {labels.map((l) => (
            <button key={l.id} className="chip" style={{ background: l.color, color: readableTextOn(l.color), border: 'none', cursor: 'pointer' }}
              onClick={() => { setPicking(false); void resolve([...new Set([...email.labelIds, l.id])]); }}>
              {l.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

interface TeachParse {
  summary: string; label: string | null; retentionDays: number | null;
  autoRead: boolean; deleteIfUnread: boolean; existingMatches: { id: number; name: string }[];
}
type LabelChoice = { kind: 'existing'; id: number; name: string } | { kind: 'new'; name: string } | { kind: 'none' };

/** "Teach the AI": type plain English, AI parses it into directives and applies to future similar mail. */
function TeachPanel({ email, onClose }: { email: ApiEmail; onClose: () => void }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const labels = useMail(s => s.labels);
  const [samples, setSamples] = useState<{available:boolean; samples:{id:number;subject:string;matched:boolean}[]}>();
  const previewImpact = async () => {
    setBusy(true);
    try { setSamples(await api.post('/api/processor-notes/preview', {emailId: email.id})); }
    catch { toast('Could not compare indexed mail.', 'error'); }
    finally { setBusy(false); }
  };
  const [result, setResult] = useState<TeachParse | null>(null);
  const [choice, setChoice] = useState<LabelChoice>({ kind: 'none' });

  const parse = async () => {
    if (!note.trim()) return;
    setBusy(true);
    try {
      const r = await api.post<TeachParse>('/api/processor-notes/parse', { emailId: email.id, note });
      setResult(r);
      if (r.existingMatches?.length) setChoice({ kind: 'existing', id: r.existingMatches[0].id, name: r.existingMatches[0].name });
      else if (r.label) setChoice({ kind: 'new', name: r.label });
      else setChoice({ kind: 'none' });
    } catch (e: any) { toast(e?.message ?? 'Could not read that', 'error'); }
    finally { setBusy(false); }
  };

  const save = async () => {
    if (!result) return;
    setBusy(true);
    try {
      await api.post('/api/processor-notes', {
        emailId: email.id, note, summary: result.summary, label: choice,
        autoRead: result.autoRead, retentionDays: result.retentionDays, deleteIfUnread: result.deleteIfUnread,
      });
      toast('Learned — future emails like this will be handled the same way', 'info');
      onClose();
    } catch (e: any) { toast(e?.message ?? 'Could not save', 'error'); }
    finally { setBusy(false); }
  };

  return (
    <div className="note-box teach-box">
      <div className="note-head"><SparkleIcon size={14} /> Teach the AI
        <span className="note-hint">learns from this email and handles future ones like it</span>
      </div>
      {!result ? (
        <>
          <textarea className="note-text" value={note} autoFocus
            placeholder={'Say what this email is and how to handle emails like it — e.g. "This is a product warranty. Label these Warranties and keep them for 2 years."'}
            onChange={(e) => setNote(e.target.value)} />
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <button className="btn primary" disabled={busy || !note.trim()} onClick={() => void parse()}>{busy ? 'Reading…' : 'Continue'}</button>
            <button className="btn ghost" onClick={onClose}>Cancel</button>
          </div>
        </>
      ) : (
        <div className="teach-confirm">
          <p className="teach-summary"><b>Understood:</b> {result.summary}</p>
          <div className="teach-field">
            <span className="teach-label">File under</span>
            <div className="teach-choices">
              {result.existingMatches?.map((m) => (
                <button key={m.id} className={`chip-choice ${choice.kind === 'existing' && choice.id === m.id ? 'on' : ''}`}
                  onClick={() => setChoice({ kind: 'existing', id: m.id, name: m.name })}>{m.name} <span className="muted">existing</span></button>
              ))}
              {result.label && (
                <button className={`chip-choice ${choice.kind === 'new' ? 'on' : ''}`}
                  onClick={() => setChoice({ kind: 'new', name: result.label! })}>{result.label} <span className="muted">new label</span></button>
              )}
              <button className={`chip-choice ${choice.kind === 'none' ? 'on' : ''}`} onClick={() => setChoice({ kind: 'none' })}>No label</button>
            </div>
          </div>
          <section className="impact">
            <strong>Impact on future mail</strong>
            <p>{choice.kind === 'none' ? 'No label' : 'Label · ' + choice.name} · {result.autoRead ? 'Mark read' : 'Keep read status'}</p>
            {choice.kind === 'existing' && labels.filter(l => l.id === choice.id && l.retentionDays != null).map(l =>
              <p key={l.id}>Existing label retention · {l.retentionDays} days</p>)}
            <p>Compare this message using your configured embedding provider. Other messages stay on this server.</p>
            <button className="btn" disabled={busy} onClick={() => void previewImpact()}>Preview similar mail</button>
            {samples && <div role="status">
              {!samples.available ? 'No embedding provider configured.' : !samples.samples.length ? 'No comparable indexed messages in the last 30 days.' :
                'Estimated similarity · up to 200 indexed messages from the last 30 days. Other rules may take priority.'}
              {samples.samples.map(item => <div className="impact-row" key={item.id}><span>{item.subject || '(no subject)'}</span><b>{item.matched ? 'Likely match' : 'Unchanged'}</b></div>)}
            </div>}
          </section>
          {(result.retentionDays != null || result.autoRead || result.deleteIfUnread) && (
            <ul className="teach-actions">
              {result.retentionDays != null && <li>Delete after <b>{result.retentionDays} days</b>{result.deleteIfUnread ? ' (only if never read)' : ''}</li>}
              {result.autoRead && <li>Mark as read on arrival</li>}
            </ul>
          )}
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <button className="btn primary" disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save & apply to future mail'}</button>
            <button className="btn ghost" onClick={() => setResult(null)}>Back</button>
          </div>
        </div>
      )}
    </div>
  );
}


function EnvelopeDetails({ email, body, when }: { email: ApiEmail; body?: ApiEmailBody | null; when: string }) {
  const pop = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    if (!open) return;
    const panel = pop.current!;
    const anchor = trigger.current!.getBoundingClientRect();
    panel.style.left = Math.max(8, Math.min(anchor.left, innerWidth - panel.offsetWidth - 8)) + 'px';
    panel.style.top = Math.max(8, Math.min(anchor.bottom + 4, innerHeight - panel.offsetHeight - 8)) + 'px';
    const close = () => setOpen(false);
    const outside = (event: Event) => {
      const node = event.target as Node;
      if (!panel.contains(node) && !trigger.current?.contains(node)) close();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.stopPropagation(); close(); trigger.current?.focus(); }
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('scroll', outside, true);
    document.addEventListener('keydown', escape, true);
    window.addEventListener('blur', close);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('scroll', outside, true);
      document.removeEventListener('keydown', escape, true);
      window.removeEventListener('blur', close);
      window.removeEventListener('resize', close);
    };
  }, [open, body]);
  const addresses = (list: ApiEmail['from']) => list.map(a => a.name ? `${a.name} <${a.email}>` : a.email).join(', ');
  const h = body?.headers;
  const fields = [
    ['From', addresses(email.from)], ['Reply-to', addresses(email.replyTo)], ['To', addresses(email.to)],
    ['Cc', addresses(email.cc)], ['Delivered to', h?.deliveredTo || email.accountEmail],
    ['Date', when], ['Subject', email.subject], ['Mailed by', h?.mailedBy],
    ['Signed by', h?.signedBy], ['Transport', h?.transport],
  ];
  return <>
    <button className="icon-btn" ref={trigger} aria-expanded={open} aria-label="Delivery details" title="Delivery details"
      onClick={() => setOpen(!open)}><CaretDownIcon size={13} /></button>
    {open && createPortal(<div className="dropdown envelope-details" role="dialog" aria-label="Delivery details" ref={pop}>
      <dl>{fields.map(([key, value]) => value && <div key={key}><dt className="dim">{key}</dt><dd>{value}</dd></div>)}</dl>
      {(h?.mailedBy || h?.signedBy || h?.transport) && <small className="dim">Mail and signing domains and transport are reported by message headers and have not been verified.</small>}
    </div>, document.body)}
  </>;
}

function MessageCard({ heading, footer, multiple, email, expanded, onToggle, onInspect, detailsHost, request, teamNotesRef }: {
  heading?: React.ReactNode; footer?: React.ReactNode; multiple: boolean;
  email: ApiEmail;
  expanded: boolean;
  onToggle: () => void;
  onInspect: (section: MessageDetailSection, trigger: HTMLButtonElement) => void;
  detailsHost: HTMLDivElement | null;
  teamNotesRef: (node: HTMLDivElement | null) => void;
  request?: { section?: MessageDetailSection };
}) {
  const viewing = useSession((s) => s.mode === 'viewing');
  const settings = useSession((s) => s.settings);

  const openDraft = useCompose((s) => s.openDraft);
  const [body, setBody] = useState<ApiEmailBody | null>(null);
  const [remoteLoaded, setRemoteLoaded] = useState(false);
  const [imagePreview, setImagePreview] = useState<ImagePreview | null>(null);
  const [failedThumbnails, setFailedThumbnails] = useState<Set<string>>(() => new Set());
  const [linksOn, setLinksOn] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [discardingDraft, setDiscardingDraft] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => { if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false); };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [menuOpen]);

  const canAcknowledge = expanded && !email.keywords.$draft && email.mailboxRole !== 'drafts';
  useEffect(() => {
    if (!canAcknowledge) return;
    const mail = useMail.getState();
    if (mail.emails[email.id]?.keywords.$seen !== true) mail.markRead(email.id, true);
    acknowledgeMessageNotifications(email.id);
  }, [canAcknowledge, email.id]);

  const automaticImages = settings.allowRemoteImages && email.risk?.level !== 'high';
  const needsBody = expanded || !!detailsHost;
  useEffect(() => {
    if (!needsBody) return;
    let alive = true;
    setBody(null);
    setRemoteLoaded(automaticImages);
    // cache first, then network
    void cache.getBody(email.id).then((hit) => { if (alive && hit && !automaticImages) setBody(hit); });
    fetchBody(email.id, automaticImages)
      .then((b) => { if (alive) { setBody(b); if (!automaticImages && !b.pgp?.decrypted && !b.smime?.decrypted) void cache.putBody(email.id, b); } })
      .catch(() => {});
    return () => { alive = false; };
  }, [email.id, needsBody, automaticImages]);

  const loadRemote = async () => {
    if (email.risk?.level === 'high' && !window.confirm('This message looks suspicious. Loading remote images may tell the sender that you opened it. Load images?')) return;
    try {
      const b = await fetchBody(email.id, true);
      setBody(b);
      setRemoteLoaded(true);
    } catch { toast('Could not load remote images', 'error'); }
  };

  const inspect = (section: MessageDetailSection, event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    onInspect(section, menuRef.current?.querySelector('button') ?? event.currentTarget);
    setMenuOpen(false);
  };
  const from = email.from[0];
  const initials = (from?.name || from?.email || '?').trim().slice(0, 1).toUpperCase();
  const recipientHint = email.to.map((address) => address.name || address.email.split('@')[0]).join(', ');
  const receivedAt = new Date(email.receivedAt);
  const when = receivedAt.toLocaleString(displayLocale(), { timeZone: displayZone(), dateStyle: 'medium', timeStyle: 'short' });

  const [preview, setPreview] = useState<number>();
  return (
    <article className={`msg-card${detailsHost ? ' details-current' : ''}`} data-message-id={email.id} data-expanded={expanded}>
      {heading}
      <div className="card-head">
        <div className="card-sender">
          <span className="avatar" style={{ background: email.accountColor }} aria-hidden="true">{initials}</span>
          <div className="card-sender-copy">
            <button className="card-sender-line" aria-expanded={expanded} onClick={onToggle}>
              <strong className="card-sender-name">{from?.name || (expanded ? from?.email : from?.email?.split('@')[0]) || 'Unknown sender'}</strong>
              {expanded && from?.name && from.email && <span className="card-sender-address" title={from.email}>&lt;{from.email}&gt;</span>}
              {!expanded && recipientHint && <span className="card-recipient-hint">to {recipientHint}</span>}
            </button>
            {expanded && <div className="recipient-line">
              <span className="card-recipient-hint">To: {email.to.map(a => a.name?.replace(/\.+$/, '') || a.email).join(', ') || '—'} · via {email.accountEmail}</span>
              <EnvelopeDetails email={email} body={body} when={when} />
            </div>}
            {!expanded && <span className="card-collapsed-preview">{email.preview}</span>}
          </div>
          <time className="when" dateTime={email.receivedAt} title={when}>
            <span className="card-full-time">{when}</span>
            <span className="card-short-time">{receivedAt.toLocaleTimeString(displayLocale(), { timeZone: displayZone(), timeStyle: 'short' })}</span>
          </time>
        </div>
        <div className="card-context">
          {multiple && <button className="icon-btn" title="Star message" aria-label="Star message" aria-pressed={!!email.keywords.$flagged}
            onClick={() => actions.star(email.id)}><StarIcon weight={email.keywords.$flagged ? 'fill' : 'regular'} /></button>}

          {!expanded && email.hasAttachment && <button className="icon-btn" title="Open attachments" aria-label="Open attachments" onClick={onToggle}><AttachIcon /></button>}
          {expanded && !viewing && !email.keywords.$draft && <>
            <button className="icon-btn" title="Reply" aria-label="Reply" onClick={() => actions.reply(email.id)}><ReplyIcon /></button>
            <button className="icon-btn" title="Reply all" aria-label="Reply all" onClick={() => actions.replyAll(email.id)}><ReplyAllIcon /></button>
            <button className="icon-btn" title="Forward" aria-label="Forward" onClick={() => actions.forward(email.id)}><ForwardIcon /></button>
          </>}
        </div>
        <div className="card-kebab" ref={menuRef} onClick={(e) => e.stopPropagation()}>
          <button className={`icon-btn ${menuOpen ? 'active' : ''}`} aria-label="More message actions" title="More message actions" onClick={() => setMenuOpen((v) => !v)}><KebabIcon /></button>
          {menuOpen && (
            <div className="dropdown card-menu" role="menu">
              <button className="side-item" role="menuitem" onClick={(event) => inspect('metadata', event)}><SourceIcon /> Headers &amp; Technical Details</button>
              <button className="side-item" role="menuitem" onClick={(event) => inspect('note', event)}><NoteIcon /> Personal note</button>
              {!viewing && email.openCount >= 0 && <button className="side-item" role="menuitem" onClick={(event) => inspect('tracking', event)}><EyeIcon /> Message Open Info</button>}
              <button className="side-item" role="menuitem" onClick={(event) => inspect('activity', event)}><ScheduledIcon /> Message activity</button>
              <div className="menu-sep" />
              <EmailMenuItems email={email} close={() => setMenuOpen(false)} />
            </div>
          )}
        </div>
      </div>

      {detailsHost && createPortal(
        <MessageDetails email={email} viewing={viewing} size={fmtSize(email.size)}
          attachments={body?.attachments ?? []} request={request} teamNotesRef={teamNotesRef} />,
        detailsHost,
      )}

      {expanded && (
        <>
          <RiskBanner email={email} linksOn={linksOn} onEnableLinks={() => setLinksOn(true)} />
          <BounceBanner email={email} />
          {!viewing && <DisposableChip email={email} />}
          {body?.verificationCode
            ? <VerificationCodeCard key={body.verificationCode} code={body.verificationCode} />
            : body && !viewing && <NewsletterPrompt email={email} />}
          {email.needsReview && <ReviewBanner email={email} />}
          {!viewing && <FollowupBanner email={email} />}
          {body?.hasBlockedRemote && !remoteLoaded && (
            <div className="remote-banner">
              <ImageIcon size={15} /> Remote images are blocked for privacy.
              <button className="btn" onClick={loadRemote}>Load images</button>
            </div>
          )}
          {body && (body.pgp || body.smime || body.pgpKeys?.length) && (
            <PgpBar emailId={email.id} smime={body.smime ?? null} pgp={body.pgp ?? null} keys={body.pgpKeys ?? []} onUnlock={(pass) => fetchBody(email.id, remoteLoaded, pass).then(setBody).catch(() => toast('Could not open the message', 'error'))} onImported={() => fetchBody(email.id, remoteLoaded).then(setBody).catch(() => {})} />
          )}
          {!viewing && body?.invite && <InviteCard invite={body.invite} onChange={(invite) => setBody({ ...body, invite })} />}
          <div className="msg-body">
            {!body && <div style={{ color: 'var(--md-text-faint)', fontSize: 13 }}>Loading…</div>}
            {body && (body.html
              ? <HtmlBody html={body.html} fontSize={settings.fontSize === 16 ? 15 : settings.fontSize} fontFamily={settings.fontFamily} bundledInter={settings.theme === 'ansa' && (!settings.fontFamily || settings.fontFamily === 'Inter')} blockLinks={email.risk?.level === 'high' && !linksOn} onPreview={setImagePreview} />
              : <PlainBody text={body.text ?? '(empty message)'} />)}
          </div>
          {body && body.attachments.length > 0 && (
            <div className="att-strip">
              {body.attachments.map((a, index) => {
                const url = `/api/blob/${email.id}/${a.partId}`;
                const hasThumbnail = (a.imagePreview || a.pdfPreview) && !failedThumbnails.has(a.partId);
                const kind = a.contentType === 'application/pdf' ? 'PDF' : a.filename.split('.').pop()!.slice(0, 6).toUpperCase();
                const show = () => setPreview(index);
                return <div className="att-tile" key={a.partId}>
                  <button className="attachment-open" title={a.filename} onClick={show}>
                    <span className="att-preview">
                      {hasThumbnail
                        ? <img src={url + '?thumbnail=1'} alt="" loading="lazy"
                            onError={() => setFailedThumbnails((old) => new Set(old).add(a.partId))} />
                        : <AttachIcon size={27} aria-hidden="true" />}
                      <small className="mbx-chip">{kind}</small>
                    </span>
                    <span className="attachment-info">
                      <strong className="att-file-name">{a.filename}</strong>
                      <span className="size">{fmtSize(a.size)} · {kind}</span>
                    </span>
                  </button>
                  <button className="icon-btn" title="Preview" aria-label={`Preview ${a.filename}`} onClick={show}><EyeIcon /></button>
                  <a className="icon-btn" title="Download" aria-label={`Download ${a.filename}`} href={url + '?download=1'}><DownloadIcon /></a>
                </div>;
              })}
            </div>
          )}
          {body && preview !== undefined && body.attachments[preview] && <ImageLightbox
            image={{ url: `/api/blob/${email.id}/${body.attachments[preview].partId}`, filename: body.attachments[preview].filename }}
            file={body.attachments[preview]} sender={email.from[0]?.name || email.from[0]?.email} index={preview} count={body.attachments.length}
            onNavigate={setPreview} onClose={() => setPreview(undefined)} />}
          {imagePreview && <ImageLightbox image={imagePreview} onClose={() => setImagePreview(null)} />}
          {!viewing && !email.keywords.$draft && <QuickReplies email={email} />}
          {!viewing && email.keywords.$draft && <div className="card-actions">
              <>
                <button className="btn" disabled={!body || discardingDraft} onClick={() => body && void openDraft(email, body)}><PencilIcon /> Edit draft</button>
                {email.mailboxRole === 'drafts' && <button className="btn" disabled={discardingDraft} onClick={async () => {
                  setDiscardingDraft(true);
                  await actions.discardDraft(email.id);
                  setDiscardingDraft(false);
                }}><TrashIcon /> Discard</button>}
              </>

          </div>}

        </>
      )}
      {footer}
    </article>
  );
}

/** "More" in the reading toolbar: the full per-email menu. */
function ToolbarMore({ email, onTeach }: { email: ApiEmail; onTeach?: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [open]);
  return (
    <div className="label-menu more-menu" ref={ref}>
      <button className={`icon-btn ${open ? 'active' : ''}`} title="More actions" aria-label="More actions" aria-haspopup="menu" onClick={() => setOpen((v) => !v)}><KebabIcon /></button>
      {open && <div className="dropdown reader-overflow" role="menu">
        <EmailMenuItems email={email} close={() => setOpen(false)} reader onTeach={onTeach} />
        {onTeach && <ConnectorButtons emailId={email.id} />}
      </div>}
    </div>
  );
}

/** Pinned templates as one-click reply chips (F-31): this identity's business, or no business. */
function QuickReplies({ email }: { email: ApiEmail }) {
  const templates = useTemplates((st) => st.list);
  const openReply = useCompose((st) => st.openReply);
  const identities = useCompose((st) => st.identities);
  const [bizId, setBizId] = useState<number | null | undefined>(undefined);
  useEffect(() => { if (!useTemplates.getState().loaded) void useTemplates.getState().refresh(); }, []);
  useEffect(() => {
    let live = true;
    setBizId(undefined);
    matchIdentity(email.id).then((i) => { if (live) setBizId(i?.businessId ?? null); }).catch(() => { if (live) setBizId(null); });
    return () => { live = false; };
  }, [email.id, identities.length]);
  if (bizId === undefined) return null;
  const chips = templates
    .filter((t) => t.pinned && (t.kind ?? 'reply') === 'reply' && (t.businessId == null || t.businessId === bizId))
    .sort((a, b) => (a.pinOrder ?? 0) - (b.pinOrder ?? 0) || a.name.localeCompare(b.name))
    .slice(0, 5);
  if (chips.length === 0) return null;
  return (
    <div className="quick-replies" aria-label="Quick replies">
      <span className="dim">Quick reply:</span>
      {chips.map((t) => (
        <button key={t.id} className="chip-choice" title={t.sendDirect && !t.hasAi ? 'Sends straight away (you can undo)' : 'Opens a reply for you to review'}
          onClick={() => void openReply(email, 'reply', t)}>{t.name}{t.sendDirect && !t.hasAi ? ' ➤' : ''}</button>
      ))}
    </div>
  );
}

/** T5.2: "Send to DMS / BizBooks" and "Create task" — only for connectors the user has set up. */
function ConnectorButtons({ emailId }: { emailId: string }) {
  const [has, setHas] = useState<{ dms: boolean; bizbooks: boolean; tasks: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { let live = true; api.get<{ dms: boolean; bizbooks: boolean; tasks: boolean }>('/api/connectors').then((r) => { if (live) setHas(r); }).catch(() => {}); return () => { live = false; }; }, []);
  if (!has || !(has.dms || has.bizbooks || has.tasks)) return null;
  const send = async (kind: 'dms' | 'bizbooks' | 'tasks') => {
    setBusy(true);
    try {
      const r = await api.post<{ ok: boolean; message: string }>(`/api/messages/${emailId}/send-to/${kind}`, {});
      toast(r.message, r.ok ? undefined : 'error');
    } catch (e: any) { toast(e?.message ?? 'Could not send', 'error'); }
    finally { setBusy(false); }
  };
  return <>
    {has.dms && <button className="side-item" role="menuitem" disabled={busy} onClick={() => void send('dms')}>Send to DMS</button>}
    {has.bizbooks && <button className="side-item" role="menuitem" disabled={busy} onClick={() => void send('bizbooks')}>Send to BizBooks</button>}
    {has.tasks && <button className="side-item" role="menuitem" disabled={busy} onClick={() => void send('tasks')}>Create task</button>}
  </>;
}

function acknowledgeMessageNotifications(id: string) {
  void api.post<{ notificationsChanged: boolean }>(`/api/message/${id}/notifications/read`)
    .then((result) => { if (result.notificationsChanged) void useNotifs.getState().refresh(); })
    .catch(() => {});
}

function InlineReply({ email }: { email: ApiEmail }) {
  const thread = `${email.accountId}:${email.threadId}`;
  const draft = useCompose((state) => state.windows.find((entry) => entry.inlineThread === thread));
  const [opening, setOpening] = useState(false);

  const identities = useCompose((state) => state.identities);
  const own = new Set(identities.map((identity) => identity.email.toLowerCase()));
  const replyTo = email.replyTo.length ? email.replyTo : email.from;
  const recipient = replyTo.find((address) => !own.has(address.email.toLowerCase())) ?? email.to[0];
  const name = recipient?.name || recipient?.email || 'sender';
  const start = async () => {
    setOpening(true);
    try { await useCompose.getState().openReply(email, 'reply', undefined, thread); }
    finally { setOpening(false); }
  };

  return (
    <div className="inline-reply-dock">
      {draft ? <Suspense fallback={<p role="status">Opening reply…</p>}>
        <ComposeWindow key={draft.key} draft={draft} inline />
      </Suspense> : (
        <div className="inline-compose inline-reply-idle" aria-label="Quick reply" aria-busy={opening}>
          <ReplyIcon />
          <button className="inline-reply-start" onClick={() => void start()} disabled={opening}>{opening ? 'Opening reply…' : `Reply to ${name}…`}</button>
          <button className="btn ghost small" onClick={() => actions.replyAll(email.id)}>Reply all</button>
          <button className="btn ghost small" onClick={() => actions.forward(email.id)}>Forward</button>
        </div>
      )}
    </div>
  );
}

export default function ReadingPane() {
  const viewing = useSession((s) => s.mode === 'viewing');
  const selectedId = useMail((s) => s.selectedId);
  const threadIds = useMail((s) => s.threadIds);
  const initialExpandedIds = useMail((s) => s.initialExpandedIds);
  const emails = useMail((s) => s.emails);
  const select = useMail((s) => s.select);
  const markRead = useMail((s) => s.markRead);
  const applyLabels = useMail((s) => s.applyLabels);
  const labels = useMail((s) => s.labels);
  const collapsed = useSession(s => s.settings.sidebarCollapsed);
  const saveSettings = useSession(s => s.saveSettings);
  const mailboxes = useMail((s) => s.mailboxes);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [summary, setSummary] = useState<string | null>(null);
  const [summarizing, setSummarising] = useState(false);
  const [teachOpen, setTeachOpen] = useState(false);
  const readScroll = useRef<HTMLDivElement>(null);
  const detailsTrigger = useRef<HTMLButtonElement>(null);
  const lastDetailsTrigger = useRef<HTMLButtonElement | null>(null);
  const detailsId = useId();
  const [detailsClosed, setDetailsClosed] = useState(() => localStorage.getItem('reader.inspector.closed') !== 'false');
  const [inspectorWidth, setInspectorWidth] = useState(() => Math.max(260, Math.min(480, Number(localStorage.getItem('reader.inspector.width')) || 320)));
  const [detailsHost, setDetailsHost] = useState<HTMLDivElement | null>(null);
  const [teamNotesHost, setTeamNotesHost] = useState<HTMLDivElement | null>(null);
  const [inspection, setInspection] = useState<{ selectedId: string; emailId: string; section?: MessageDetailSection }>();
  const selected = selectedId ? emails[selectedId] : null;
  const detailsOpen = !detailsClosed;
  useEffect(() => { localStorage.setItem('reader.inspector.closed', String(detailsClosed)); }, [detailsClosed]);
  useEffect(() => { localStorage.setItem('reader.inspector.width', String(inspectorWidth)); }, [inspectorWidth]);
  const readingId = selectedId && (initialExpandedIds.includes(selectedId) ? selectedId : initialExpandedIds[0] ?? selectedId);
  const readingIndex = readingId ? threadIds.indexOf(readingId) : -1;

  useEffect(() => {
    setSummary(null);
    setTeachOpen(false);
  }, [selectedId]);

  useLayoutEffect(() => {
    setExpanded(new Set(initialExpandedIds));
  }, [initialExpandedIds]);

  useEffect(() => {
    setInspection(undefined);
    lastDetailsTrigger.current = null;
  }, [selectedId]);

  useEffect(() => {
    const container = readScroll.current;
    if (!container) return;
    if (readingIndex <= 0) container.scrollTop = 0;
    else container.querySelector(`[data-message-id="${CSS.escape(readingId ?? '')}"]`)?.scrollIntoView({ block: 'start' });
  }, [readingId, readingIndex]);

  if (!selected) {
    return (
      <section className="read-pane">
        <div className="read-empty">
          <div className="big"><EnvelopeOpenIcon size={42} /></div>
          <div>Select a message to read it here.</div>
          <div style={{ fontSize: 12 }}>j / k to navigate · Enter to open · e archive · # delete</div>
        </div>
      </section>
    );
  }

  const thread = (threadIds.length ? threadIds : [selected.id]).map((id) => emails[id]).filter(Boolean) as ApiEmail[];
  const request = inspection?.selectedId === selected.id ? inspection : undefined;
  const inspected = (request && thread.find((email) => email.id === request.emailId)) || (readingId && emails[readingId]) || selected;

  const inspect = (emailId: string, section: MessageDetailSection, trigger: HTMLButtonElement) => {
    lastDetailsTrigger.current = trigger;
    setInspection({ selectedId: selected.id, emailId, section });
    setExpanded((ids) => ids.has(emailId) ? ids : new Set([...ids, emailId]));
    setDetailsClosed(false);
  };
  const closeDetails = () => {
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && detailsHost?.contains(focused)) focused.blur();
    setDetailsClosed(true);
    setInspection(undefined);
    requestAnimationFrame(() => {
      const trigger = lastDetailsTrigger.current;
      (trigger?.isConnected ? trigger : detailsTrigger.current)?.focus();
    });
  };
  const followVisibleMessage = (event: React.UIEvent<HTMLDivElement>) => {
    if (!detailsOpen || thread.length < 2 || document.activeElement?.closest('.read-details')) return;
    const scroll = event.currentTarget;
    const viewport = scroll.getBoundingClientRect();
    const readingLine = viewport.top + Math.min(96, viewport.height / 4);
    const cards = Array.from(scroll.querySelectorAll<HTMLElement>('[data-message-id][data-expanded="true"]'));
    const atBottom = scroll.scrollTop > 0 && scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop <= 2;
    if (atBottom) cards.reverse();
    const currentCard = cards.find((card) => {
      const bounds = card.getBoundingClientRect();
      return bounds.bottom > (atBottom ? viewport.top : readingLine) && bounds.top < viewport.bottom;
    });
    const emailId = currentCard?.dataset.messageId;
    if (emailId && emailId !== inspected.id) setInspection({ selectedId: selected.id, emailId });
  };

  const messageCount = `${thread.length || 1} ${thread.length > 1 ? 'messages' : 'message'}`;
  const last = thread.at(-1) ?? selected;
  const replyMessage = [...thread].reverse().find((email) => !email.keywords.$draft) ?? selected;
  const lastAt = new Date(last.receivedAt);
  const today = dayKey(lastAt) === dayKey(new Date());
  const lastTime = today ? `Today, ${lastAt.toLocaleTimeString(displayLocale(), { timeZone: displayZone(), timeStyle: 'short' })}`
    : lastAt.toLocaleString(displayLocale(), { timeZone: displayZone(), dateStyle: 'medium', timeStyle: 'short' });

  const canFile = !selected.imapBackup;
  const canSnooze = !viewing && selected.mailboxRole === 'inbox';
  const markAsRead = selected.keywords.$seen !== true;
  const readAction = markAsRead ? 'Mark read' : 'Mark unread';

  const moveTargets: [string, string][] = [['u:inbox', 'Inbox'], ['u:archive', 'Archive'], ['u:junk', 'Spam'], ['u:trash', 'Bin'],
    ...mailboxes.filter((box) => box.accountId === selected.accountId && !box.role).map((box): [string, string] => [box.id, box.name])];
  const chips = selected.labelIds.map((id) => labels.find((l) => l.id === id)).filter(Boolean);

  const summarize = async () => {
    setSummarising(true);
    try {
      const res = await api.post<{ summary: string }>('/api/ai/summarize', { threadId: selected.threadId });
      setSummary(res.summary);
    } catch (e: any) {
      toast(e?.message ?? 'Summarise failed', 'error');
    } finally {
      setSummarising(false);
    }
  };

  const inBin = selected.mailboxRole === 'trash' || selected.mailboxRole === 'junk';

  return (
    <section className="read-pane">
      <IconContext.Provider value={{ weight: 'regular', size: 18 }}>
      <div className="read-toolbar">
        <div className="read-toolbar-main">
          <div className="read-toolbar-group" role="group" aria-label="Message navigation">
            <button className="icon-btn" title="Back to list (u)" aria-label="Back to list" onClick={() => void select(null)}><BackIcon /></button>
          </div>

          <div className="read-toolbar-group" role="group" aria-label="Read and file message">

            <button className="icon-btn" title={markAsRead ? 'Mark read (Shift+I)' : 'Mark unread (Shift+U)'} aria-label={readAction}
              onClick={() => {
                markRead(selected.id, markAsRead);
                if (!markAsRead) void select(null);
              }}>{markAsRead ? <EnvelopeOpenIcon /> : <EnvelopeIcon />}</button>
            {canFile && <>
              {selected.mailboxRole !== 'junk' && <button className="icon-btn read-toolbar-danger" title="Report spam (!)" aria-label="Report spam"
                onClick={() => actions.spam(selected.id)}><JunkIcon /></button>}
              {inBin && <button className="icon-btn" aria-label="Restore to Inbox" title={selected.mailboxRole === 'junk' ? 'Not spam' : 'Restore to Inbox'} onClick={() => selected.mailboxRole === 'junk' ? actions.notSpam(selected.id) : actions.restore(selected.id)}><RestoreMailIcon /></button>}
              {!inBin && <button className="icon-btn" title="Archive (e)" aria-label="Archive" onClick={() => actions.archive(selected.id)}><ArchiveToolbarIcon /></button>}
              <button className="icon-btn read-toolbar-danger" title={inBin ? 'Delete forever (#)' : 'Delete (#)'} aria-label={inBin ? 'Delete forever' : 'Delete'} onClick={() => actions.trash(selected.id)}><TrashIcon /></button>
            </>}
          </div>
          <div className="read-toolbar-group" role="group" aria-label="Organise message">
            <button className={`icon-btn ${selected.keywords.$flagged ? 'active' : ''}`} title="Star (s)" aria-label="Star" onClick={() => actions.star(selected.id)}><StarIcon weight={selected.keywords.$flagged ? 'fill' : 'regular'} /></button>
            <LabelPicker value={selected.labelIds} accountId={selected.accountId}
              onChange={(ids) => applyLabels(selected.id, ids)} />
          </div>
          {(canFile || canSnooze) && <div className="read-toolbar-group" role="group" aria-label="Move or snooze">
            {canFile && <MoveMenu targets={moveTargets} onPick={(target) => actions.move(selected.id, target, moveTargets.find(([id]) => id === target)?.[1] ?? 'folder')} />}
            {canSnooze && selected.snoozeAllowed === false && <button className="icon-btn" disabled title="Snoozing is off for this shared mailbox" aria-label="Snoozing is off for this shared mailbox"><SnoozeIcon /></button>}
            {canSnooze && selected.snoozeAllowed !== false && <SnoozeButton onPick={(at) => void actions.snooze(selected.id, at)} />}
          </div>}
          <div className="read-toolbar-group" role="group" aria-label="More message actions">
            <ToolbarMore email={selected} onTeach={viewing ? undefined : () => setTeachOpen((v) => !v)} />
          </div>
        </div>
        <div className="read-toolbar-group read-toolbar-tools" role="group" aria-label="Reading tools">
          <span className="thread-meta">{thread.length > 1 && messageCount}
            <time className="thread-recency" title="Last updated" dateTime={last.receivedAt}>{lastTime}</time>
          </span>
          {!viewing && <>
            <button className="btn primary read-summarize" aria-label={summarizing ? 'Summarising…' : 'Summarise with AI'} title="Summarise with AI"
              disabled={summarizing} onClick={summarize}><SparkleIcon /></button>
          </>}
          <button className="icon-btn desktop-only" title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} onClick={() => saveSettings({ sidebarCollapsed: !collapsed })}><SidebarCollapseIcon /></button>
          <button ref={detailsTrigger} className={`icon-btn read-details-toggle ${detailsOpen ? 'active' : ''}`}
            aria-label="Message details" title={detailsOpen ? 'Hide message details' : 'Show message details'}
            aria-expanded={detailsOpen} aria-controls={detailsOpen ? detailsId : undefined}
            onClick={() => {
              lastDetailsTrigger.current = detailsTrigger.current;
              if (detailsOpen) closeDetails();
              else {
                setInspection(undefined);
                setDetailsClosed(false);
              }
            }}><SidebarCollapseIcon mirrored weight={detailsOpen ? 'fill' : 'regular'} /></button>
        </div>
      </div>
      </IconContext.Provider>
      <div className={`read-layout${detailsOpen ? ' with-details' : ''}`}
        style={{ '--reader-inspector-width': `${inspectorWidth}px` } as React.CSSProperties}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && detailsOpen && event.target instanceof Node && document.getElementById(detailsId)?.contains(event.target)) {
            event.stopPropagation();
            closeDetails();
          }
        }}>
        <div className="read-main-column">
        <div className="read-scroll" ref={readScroll} onScroll={followVisibleMessage}>
          <div className="read-thread">
            {teachOpen && <div style={{ padding: '12px 16px 0' }}><TeachPanel key={selected.id} email={selected} onClose={() => setTeachOpen(false)} /></div>}

            {selected.snoozedUntil && selected.snoozedBy && <p className="read-snooze-status">Snoozed by {selected.snoozedBy} until {new Date(selected.snoozedUntil).toLocaleString(displayLocale(), { timeZone: displayZone() })}</p>}
            {summary && (
              <div className="summary-card">
                <div className="head"><span><SparkleIcon size={15} /> AI thread summary</span> <button className="icon-btn" title="Close summary" aria-label="Close summary" onClick={() => setSummary(null)}><CloseIcon /></button></div>
                {summary}
              </div>
            )}
            {!selected.keywords.$draft && <SharedThread key={`${selected.accountId}:${selected.threadId}`} email={selected} notesHost={detailsOpen ? teamNotesHost : null} />}
            {thread.map((e, index) => (
              <MessageCard
                key={e.id}
                email={e}
                multiple={thread.length > 1}
                heading={index === 0 && (
                  <>
                    <h1 className="read-subject">
                      {selected.subject || '(no subject)'}
                      {selected.sourceMissing && <span className="thread-count">Archived copy</span>}
                      <span className="thread-labels">{chips.map((l) => (
                        <span key={l!.id} className="chip" style={{ background: l!.color, color: readableTextOn(l!.color) }}>
                          {l!.name}
                          <button className="chip-x" title="Remove label" aria-label={`Remove label ${l!.name}`}
                            onClick={() => applyLabels(selected.id, selected.labelIds.filter((id) => id !== l!.id))}>×</button>
                        </span>
                      ))}</span>
                    </h1>
                    {thread.length > 1 && <div className="read-thread-controls">
                      <button className="btn ghost small" onClick={() => setExpanded(new Set(thread.map((email) => email.id)))}>Expand all</button>
                      <button className="btn ghost small" onClick={() => setExpanded(new Set())}>Collapse all</button>
                    </div>}
                    <AttachmentMatch email={selected} />
                  </>
                )}
                footer={index === thread.length - 1 && !viewing && !selected.keywords.$draft && <InlineReply key={`${selected.accountId}:${selected.threadId}`} email={replyMessage} />}
                expanded={expanded.has(e.id)}
                detailsHost={detailsOpen && inspected.id === e.id ? detailsHost : null}
                request={inspected.id === e.id ? request : undefined}
                teamNotesRef={setTeamNotesHost}
                onInspect={(section, trigger) => inspect(e.id, section, trigger)}
                onToggle={() => {
                  const next = new Set(expanded);
                  if (next.has(e.id)) next.delete(e.id);
                  else {
                    next.add(e.id);
                    if (detailsOpen) setInspection({ selectedId: selected.id, emailId: e.id });
                  }
                  setExpanded(next);
                }}
              />
            ))}

          </div>
        </div>

        </div>
        {detailsOpen && <div className="reader-resize" role="separator" tabIndex={0} aria-orientation="vertical"
          aria-label="Message details width" title="Drag to resize message details. Double-click to reset."
          aria-valuenow={inspectorWidth} aria-valuemin={260} aria-valuemax={480}
          onDoubleClick={() => setInspectorWidth(320)}
          onPointerDown={event => event.currentTarget.setPointerCapture(event.pointerId)}
          onPointerMove={event => {
            if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
            const edge = event.currentTarget.parentElement!.getBoundingClientRect().right;
            setInspectorWidth(Math.max(260, Math.min(480, Math.round(edge - event.clientX))));
          }}
          onKeyDown={event => {
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
            event.preventDefault();
            event.stopPropagation();
            setInspectorWidth(Math.max(260, Math.min(480, inspectorWidth + (event.key === 'ArrowLeft' ? 10 : -10))));
          }} />}
        {detailsOpen && (
          <aside className="read-details" id={detailsId} aria-label="Message details sidebar">
            <header className="read-details-head">
              <div>
                <h2>Message details</h2>
                <select className="inspect-message" aria-label="Message to inspect" value={inspected.id}
                  onChange={(event) => setInspection({ selectedId: selected.id, emailId: event.target.value })}>
                  {thread.map((email) => <option key={email.id} value={email.id}>{email.from[0]?.name || email.from[0]?.email || 'Unknown sender'} · {new Date(email.receivedAt).toLocaleString(displayLocale(), { timeZone: displayZone(), dateStyle: 'medium', timeStyle: 'short' })}</option>)}
                </select>
              </div>
              <button className="icon-btn" title="Close message details" aria-label="Close message details" onClick={closeDetails}><CloseIcon /></button>
            </header>
            <div className="read-details-sections" ref={setDetailsHost} />
          </aside>
        )}
      </div>
    </section>
  );
}

function VerificationCodeCard({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => { if (copied) { const id = setTimeout(() => setCopied(false), 2000); return () => clearTimeout(id); } }, [copied]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
    } catch {
      toast('Clipboard unavailable. Select the code and copy it manually.', 'error');
    }
  }
  return (
    <section className="verification-code" aria-label="Verification code">
      <div>Verification code<bdi dir="ltr">{code}</bdi></div>
      <button type="button" className="btn primary" onClick={copy} aria-live="polite">{copied ? 'Copied' : 'Copy code'}</button>
    </section>
  );
}
