import MonitorHistory from './MonitorHistory.tsx';
import ViewerSearchResults, { viewerSearchQuery } from './ViewerSearchResults.tsx';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import type { ApiEmail, ApiLabel } from '@seamless/shared';
import ArchiveHint from './ArchiveHint.tsx';
import { AttachmentMatch } from './AttachmentMatch.tsx';
import { AssigneeChip } from './SharedThread.tsx';
import { useMail, PAGE, PAGINATE_AT, BULK_MAX, scopeName, viewFilter, conversationKey, toggleConversationPin } from '../state/mail.ts';
import { actions, runBulk } from '../state/actions.ts';
import { useCompose } from '../state/compose.ts';
import { keepMessage } from './settings/DisposableSettings.tsx';
import LabelPicker from './LabelPicker.tsx';
import { readableTextOn } from './LabelColorPicker.tsx';
import { ContextMenu, type MenuPos } from './EmailMenu.tsx';
import { IconContext, DotsThree, PushPin } from '@phosphor-icons/react';
import {
  StarIcon, EyeIcon, AttachClipIcon, EnvelopeIcon, EnvelopeOpenIcon, ArchiveIcon, ArchiveToolbarIcon, JunkIcon, TrashIcon,
  TableViewIcon, SplitViewIcon, CompactIcon, ComfortableIcon, CloseIcon, NoteIcon, RestoreMailIcon, ReplyIcon, InboxIcon, SnoozeIcon,
} from '../icons.tsx';
import { useSession } from '../state/session.ts';
import { FOLDER_TITLE, navigate, useRouter } from '../router.ts';
import { useUi } from '../state/ui.ts';
import QuickStrip from './QuickStrip.tsx';
import SnoozeButton from './SnoozeMenu.tsx';
import { fmtSnoozeLong } from '../snoozeTimes.ts';
import { DENSITY } from '../theme/registry.ts';
import { dayKey, displayLocale, displayZone } from '../displayTime.ts';
import './Inbox.css';

const TOOLBAR_ICONS = { weight: 'regular' as const, size: 18 };

function fmtDate(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const options = { timeZone: displayZone() };
  const locale = displayLocale();
  if (dayKey(d) === dayKey(now)) return d.toLocaleTimeString(locale, { ...options, hour: 'numeric', minute: '2-digit' });
  return d.toLocaleDateString(locale, { ...options, month: 'short', day: 'numeric', ...(dayKey(d).slice(0, 4) === dayKey(now).slice(0, 4) ? {} : { year: 'numeric' }) });
}

/** Received date — or, in the Snoozed view, when the message comes back. */
function dateCell(email: ApiEmail): React.ReactNode {
  if (email.readLater && email.readMinutes) return <span className="read-time" title="Estimated reading time">{email.readMinutes} min read · {fmtDate(email.receivedAt)}</span>;
  if (!email.snoozedUntil) return fmtDate(email.receivedAt);
  return <span className="snooze-wake" title="Comes back to your Inbox then"><SnoozeIcon size={13} /> {email.snoozedBy ? `Snoozed by ${email.snoozedBy} until ` : ''}{fmtSnoozeLong(new Date(email.snoozedUntil).getTime())}</span>;
}

/** Countdown chip for mail the retention sweep will trash ("3d" = three days left). */
function TtlBadge({ email }: { email: ApiEmail }) {
  const dd = email.disposable;
  if (dd && !dd.kept && dd.deleteAt) {   // T10.2: one-week rule on a disposable address, with a Keep button
    const left = Math.max(0, Math.ceil((dd.deleteAt - Date.now()) / 86_400_000));
    return (
      <span className={`ttl-badge ${left <= 1 ? 'due' : ''}`} title={`Deleted ${new Date(dd.deleteAt).toLocaleDateString()} unless you keep it`}>
        <TrashIcon size={14} />{left}d{' '}
        <button className="btn ghost" onClick={(e) => { e.stopPropagation(); void keepMessage(email.id, () => { void useMail.getState().refreshCurrent(); }); }}>Keep</button>
      </span>
    );
  }
  if (email.disposition !== 'delete' || !email.deleteAt) return null;
  const days = Math.ceil((new Date(email.deleteAt).getTime() - Date.now()) / 86_400_000);
  return (
    <span className={`ttl-badge ${days <= 1 ? 'due' : ''}`}
      title={`Auto-deletes ${new Date(email.deleteAt).toLocaleDateString()} (recoverable from Bin for 30 days). Mark unread to keep.`}>
      <TrashIcon size={14} />{days <= 0 ? 'due' : `${days}d`}
    </span>
  );
}

/** 👁 3 on tracked sent mail; hover shows the last open, click opens the report. */
function OpenBadge({ email }: { email: ApiEmail }) {
  if (email.openCount >= 0) {
    const auto = email.autoOpenCount ?? 0;
    const title = email.openCount > 0
      ? `Opened ${email.openCount}× · last ${email.lastOpenAt ? new Date(email.lastOpenAt).toLocaleString() : ''}${auto ? ` · plus ${auto} probable automatic` : ''} — click for the open report`
      : `Tracked — not opened yet${auto ? ` (${auto} probable automatic open${auto === 1 ? '' : 's'})` : ''}`;
    return (
      <button className={`open-badge ${email.openCount > 0 ? 'opened' : ''}`} title={title}
        onClick={(e) => { e.stopPropagation(); actions.openReport(email.id); }}>
        <EyeIcon size={16} />{email.openCount > 0 ? ` ${email.openCount}` : ''}
      </button>
    );
  }
  if (email.threadOpenCount > 0) {
    return (
      <span className="open-badge opened reply-open"
        title={`Your reply in this thread was opened ${email.threadOpenCount}×${email.threadOpenAt ? `, last ${new Date(email.threadOpenAt).toLocaleString()}` : ''}`}>
        <ReplyIcon size={13} /><EyeIcon size={16} /> {email.threadOpenCount}
      </span>
    );
  }
  return null;
}

/** Red chip on a sent message whose delivery failed (T3 F-22). */
function BounceChip({ email }: { email: ApiEmail }) {
  if (!email.bounced?.length) return null;
  return <span className="bounce-chip" title={email.bounced.map((b) => `${b.recipient}: ${b.diagnostic || b.status}`).join('\n')}>Bounced</span>;
}

/** A filled star by the date identifies a VIP sender. */
function VipBadge({ email }: { email: ApiEmail }) {
  return email.vip ? <span title="VIP sender" role="img" aria-label="VIP sender"><StarIcon size={14} weight="fill" className="vip-badge" /></span> : null;
}

function RiskFlag({ email }: { email: ApiEmail }) {
  if (!email.risk) return null;
  return (
    <span className={`risk-flag ${email.risk.level}`} title={email.risk.reasons.map((r) => r.text).join('\n')}
      role="img" aria-label={email.risk.level === 'high' ? 'Possible phishing' : 'Be careful'}>!
    </span>
  );
}

function MessageIndicators({ email }: { email: ApiEmail }) {
  const viewing = useSession((s) => s.mode === 'viewing');
  return <>
    <VipBadge email={email} />
    <AssigneeChip email={email} />
    <BounceChip email={email} />
    <RiskFlag email={email} />
    {!viewing && <OpenBadge email={email} />}
    {email.hasNote && <span title="Personal note" role="img" aria-label="Has a private note"><NoteIcon size={18} weight="fill" className="note-flag" /></span>}
    {email.hasAttachment && <span className="row-attachments" title={email.attachmentCount ? `${email.attachmentCount} attachments` : 'Has attachment'}>
      <AttachClipIcon size={14} />{email.attachmentCount || null}
    </span>}
    {email.followupStatus && !viewing && <span className="followup-badge" title={email.followupStatus === 'due' ? 'Reminder due' : 'Waiting for reply'}><SnoozeIcon size={14} /></span>}
    <TtlBadge email={email} />
  </>;
}

/** Hover actions: archive, delete, read/unread, spam (T1 F-16). */
function RowActions({ email, onMenu }: { email: ApiEmail; onMenu: RowProps['onMenu'] }) {
  const viewing = useSession((s) => s.mode === 'viewing');
  const pins = useSession((s) => s.settings.inboxPins);
  const pinned = pins?.includes(conversationKey(email)) ?? false;
  const pinTitle = pinned ? 'Unpin conversation' : 'Pin conversation';
  const unread = email.keywords.$seen !== true;
  const inBin = email.mailboxRole === 'trash';
  const inSpam = email.mailboxRole === 'junk';
  const stop = (fn: () => void) => (e: React.MouseEvent) => { e.stopPropagation(); fn(); };
  return (
    <span className={`row-actions${pinned ? ' has-pin' : ''}`} onClick={(e) => e.stopPropagation()}>
      {!viewing && <button className="icon-btn row-pin" title={pinTitle} aria-label={pinTitle} aria-pressed={pinned} onClick={stop(() => toggleConversationPin(email))}>
        <PushPin size={16} weight={pinned ? 'fill' : 'regular'} />
      </button>}
      <LabelPicker accountId={email.accountId} value={email.labelIds} onChange={ids => actions.labels(email.id, ids)} floating />
      <button className="icon-btn row-more" title="More message actions" aria-label="More message actions" onClick={(event) => onMenu(event, email)}><DotsThree size={20} /></button>
      <button className="icon-btn row-read" title={unread ? 'Mark read (Shift+I)' : 'Mark unread (Shift+U)'} onClick={stop(() => actions.markRead(email.id, unread))}>
        {unread ? <EnvelopeOpenIcon size={17} /> : <EnvelopeIcon size={17} />}
      </button>
      {!viewing && email.mailboxRole === 'inbox' && email.snoozeAllowed === false && (
        <button className="icon-btn" title="Snoozing is off for this shared mailbox" aria-label="Snoozing is off for this shared mailbox" disabled><SnoozeIcon size={17} /></button>
      )}
      {!viewing && email.mailboxRole === 'inbox' && email.snoozeAllowed !== false && (
        <button className="icon-btn" title="Snooze (b)" aria-label="Snooze"
          onClick={(e) => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); useUi.getState().set({ snoozeFor: { id: email.id, x: r.left - 180, y: r.bottom + 4 } }); }}><SnoozeIcon size={17} /></button>
      )}
      {!email.imapBackup && <>{inBin || inSpam
        ? <button className="icon-btn" title={inSpam ? 'Not spam' : 'Restore to Inbox'} onClick={stop(() => (inSpam ? actions.notSpam(email.id) : actions.restore(email.id)))}><InboxIcon size={17} /></button>
        : <button className="icon-btn" title="Archive (e)" onClick={stop(() => actions.archive(email.id))}><ArchiveIcon size={17} /></button>}
      {!inSpam && <button className="icon-btn" title="Report spam (!)" onClick={stop(() => actions.spam(email.id))}><JunkIcon size={17} /></button>}
      <button className="icon-btn" title={inBin || inSpam ? 'Delete forever' : 'Delete (#)'} onClick={stop(() => actions.trash(email.id))}><TrashIcon size={17} /></button></>}
    </span>
  );
}

/** Touch swipe: left = archive, right = toggle read. */
function useSwipe(email: ApiEmail) {
  const start = useRef<{ x: number; y: number } | null>(null);
  const [dx, setDx] = useState(0);
  return {
    dx,
    handlers: {
      onTouchStart: (e: React.TouchEvent) => { start.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }; },
      onTouchMove: (e: React.TouchEvent) => {
        if (!start.current) return;
        const x = e.touches[0].clientX - start.current.x;
        const y = e.touches[0].clientY - start.current.y;
        if (Math.abs(x) > Math.abs(y) && Math.abs(x) > 10) setDx(Math.max(-140, Math.min(140, x)));
      },
      onTouchEnd: () => {
        if (dx < -90) actions.archive(email.id);
        else if (dx > 90) actions.toggleRead(email.id);
        start.current = null;
        setDx(0);
      },
    },
  };
}

function useRowBits(email: ApiEmail) {
  const labels = useMail((s) => s.labels);
  const isChecked = useMail((s) => s.checked.has(email.id) || s.allMatching);
  const chips = email.labelIds.map((id) => labels.find((l) => l.id === id)).filter((label): label is ApiLabel => !!label);
  const browsing = useMail((s) => s.view.quick === 'attach' || /(?:^|\s)(?:has:attachment|filetype:|filename:)/i.test(s.view.query ?? ''));
  const preview = browsing && email.attachmentNames?.length ? email.attachmentNames.join(', ') : email.preview;
  return { isChecked, chips, preview, unread: email.keywords.$seen !== true, from: email.from[0] };
}

interface RowProps {
  email: ApiEmail;
  selected: boolean;
  focused: boolean;
  onMenu: (event: React.MouseEvent, email: ApiEmail) => void;
}

function SenderAvatar({ email, who, delivery, checked }: { email: ApiEmail; who: string; delivery: string; checked: boolean }) {
  const toggleChecked = useMail((s) => s.toggleChecked);
  const showMailbox = useMail((s) => !s.scope.startsWith('account:'));
  const initials = who.replace(/^To: /, '').trim().split(/\s+/).slice(0, 2)
    .map((part) => [...part][0]?.toLocaleUpperCase()).join('');
  return <span className={'row-avatar tone-' + (who.codePointAt(0) ?? 0) % 6} title={delivery}>
    <span className="row-initials" aria-hidden="true">{initials || '·'}</span>
    <input type="checkbox" className="row-check" checked={checked} title={delivery} aria-label={`Select ${who} · ${delivery}`}
      onClick={(e) => e.stopPropagation()} onChange={(e) => toggleChecked(email.id, e.target.checked)} />
    {showMailbox && <span className="row-mailbox" style={{ background: email.accountColor }} title={delivery} role="img" aria-label={`Mailbox ${email.accountEmail}`} />}
  </span>;
}

function RowLabels({ labels }: { labels: ApiLabel[] }) {
  return <>
    {labels.slice(0, 2).map((label) => <span key={label.id} className="chip" title={label.name}
      style={{ '--label-color': label.color, background: label.color, color: readableTextOn(label.color) } as React.CSSProperties}>{label.name}</span>)}
    {labels.length > 2 && <span className="row-label-overflow" title={labels.slice(2).map((label) => label.name).join(', ')}>+{labels.length - 2}</span>}
  </>;
}

function useRowDelivery(email: ApiEmail): string {
  const mailbox = useMail((state) => state.mailboxes.find((folder) => folder.id === email.mailboxId)?.name);
  const recipients = email.to.map(({ name, email: address }) =>
    name && address && name !== address ? `${name} <${address}>` : address || name).filter(Boolean);
  const delivery = email.deliveredTo || email.disposable?.address || email.catchAllStopAddress;
  const showDelivery = delivery && !email.to.some((person) => person.email.toLowerCase() === delivery.toLowerCase());
  return [
    recipients.length ? `To: ${recipients.join(', ')}` : '',
    showDelivery ? `Delivered to: ${delivery}` : '',
    `Mailbox: ${email.accountEmail}${mailbox ? ` · ${mailbox}` : ''}`,
  ].filter(Boolean).join('\n');
}

function Row({ email, selected, focused, onMenu }: RowProps) {
  const select = useMail((s) => s.select);
  const { isChecked, chips, preview, unread, from } = useRowBits(email);
  const delivery = useRowDelivery(email);
  const swipe = useSwipe(email);
  const isSent = email.mailboxRole === 'sent';
  const who = isSent ? `To: ${email.to.map((a) => a.name || a.email).join(', ') || '—'}` : (from?.name || from?.email || '(unknown)');

  return (
    <div className="swipe-wrap" style={{ height: '100%' }}>
      {swipe.dx !== 0 && <div className={`swipe-under ${swipe.dx < 0 ? 'left' : 'right'}`}>{swipe.dx < 0 ? <ArchiveIcon /> : <EnvelopeOpenIcon />}</div>}
      <div className={`msg-row ${unread ? 'unread' : 'read'} ${selected ? 'selected' : ''} ${focused ? 'keyboard-focused' : ''} ${isChecked ? 'checked' : ''}`}
        style={{ height: '100%', transform: swipe.dx ? `translateX(${swipe.dx}px)` : undefined }}
        tabIndex={0} role="group" title={delivery} aria-description={delivery} aria-label={`${who}, ${email.subject || 'No subject'}`}
        onKeyDown={(event) => {
          if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
            event.preventDefault();
            void select(email.id, { preferUnread: true });
          }
        }}
      onClick={() => void select(email.id, { preferUnread: true })} onContextMenu={(e) => onMenu(e, email)} {...swipe.handlers}>
        <SenderAvatar email={email} who={who} delivery={delivery} checked={isChecked} />
        <div className="star-col">
          <button className={`star ${email.keywords.$flagged ? 'on' : ''}`} title="Star (s)" aria-label="Star" aria-pressed={!!email.keywords.$flagged}
            onClick={(e) => { e.stopPropagation(); actions.star(email.id); }}><StarIcon weight={email.keywords.$flagged ? 'fill' : 'regular'} size={18} /></button>
          {unread && <span className="unread-dot" title="Unread" role="img" aria-label="Unread" />}
        </div>
        <div className="rest">
          <div className="line1">
            <span className="from">{who}</span>
            <span className="meta-icons">
              <MessageIndicators email={email} />
            </span>
            <span className="date">{dateCell(email)}</span>
          </div>
          <div className="line2">
            <span className="subject">
              {email.subject || '(no subject)'}
              <span className="snippet">{preview ? ` · ${preview}` : ''}</span>
            </span>
          </div>
          <AttachmentMatch email={email} />
          {chips.length > 0 && (
            <div className="chips">
              <RowLabels labels={chips} />
            </div>
          )}
        </div>
        <RowActions email={email} onMenu={onMenu} />
      </div>
    </div>
  );
}

/** Gmail-style dense single-line row. */
function TableRow({ email, selected, focused, onMenu }: RowProps) {
  const select = useMail((s) => s.select);
  const { isChecked, chips, preview, unread, from } = useRowBits(email);
  const delivery = useRowDelivery(email);
  const isSent = email.mailboxRole === 'sent';
  const who = isSent ? `To: ${email.to.map((a) => a.name || a.email).join(', ') || '—'}` : (from?.name || from?.email || '(unknown)');

  return (
    <div className={`msg-row table ${unread ? 'unread' : 'read'} ${selected ? 'selected' : ''} ${focused ? 'keyboard-focused' : ''} ${isChecked ? 'checked' : ''}`} style={{ height: '100%' }}
      tabIndex={0} role="group" title={delivery} aria-description={delivery} aria-label={`${who}, ${email.subject || 'No subject'}`}
      onKeyDown={(event) => {
        if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
          event.preventDefault();
          void select(email.id, { preferUnread: true });
        }
      }}
      onClick={() => void select(email.id, { preferUnread: true })} onContextMenu={(e) => onMenu(e, email)}>
      <SenderAvatar email={email} who={who} delivery={delivery} checked={isChecked} />
      <button className={`star ${email.keywords.$flagged ? 'on' : ''}`} title="Star (s)" aria-label="Star" aria-pressed={!!email.keywords.$flagged}
        onClick={(e) => { e.stopPropagation(); actions.star(email.id); }}><StarIcon weight={email.keywords.$flagged ? 'fill' : 'regular'} size={18} /></button>
      <span className="tbl-from">{who}</span>
      <span className="tbl-main">
        <span className="tbl-subject">{email.subject || '(no subject)'}</span>
        {preview && <span className="tbl-snippet"> · {preview}</span>}
        <AttachmentMatch email={email} />
      </span>
      <span className="tbl-metas">
        <RowLabels labels={chips} />
        {unread && <span className="unread-dot" title="Unread" role="img" aria-label="Unread" />}
        <MessageIndicators email={email} />
        <span className="tbl-date">{dateCell(email)}</span>
      </span>
      <RowActions email={email} onMenu={onMenu} />
    </div>
  );
}

const scrollPositions = new Map<string, number>();

export default function MessageList() {
  const viewing = useSession((s) => s.mode === 'viewing');
  const view = useMail((s) => s.view);
  const total = useMail((s) => s.total);
  const newMailPending = useMail((s) => s.newMailPending);
  const online = useMail(s => s.online);
  const loading = useMail((s) => s.loadingPages.size > 0);
  const ids = useMail((s) => s.ids);
  const emails = useMail((s) => s.emails);
  const selectedId = useMail((s) => s.selectedId);
  const loadPage = useMail((s) => s.loadPage);
  const goToPage = useMail((s) => s.goToPage);
  const pageIndex = useMail((s) => s.pageIndex);
  const paged = total > PAGINATE_AT;
  const checkedCount = useMail((s) => s.checked.size);
  const allMatching = useMail((s) => s.allMatching);
  const setAllChecked = useMail((s) => s.setAllChecked);
  const setAllMatching = useMail((s) => s.setAllMatching);
  const clearChecked = useMail((s) => s.clearChecked);
  const mailboxes = useMail((s) => s.mailboxes);
  const scope = useMail((s) => s.scope);
  const overview = useMail((s) => s.overview);
  const mailboxScope = scope === 'unified' ? 'All mailboxes' : scopeName(scope, overview);
  const layout = useSession((s) => s.settings.layout);
  const density = useSession((s) => s.settings.density);
  const saveSettings = useSession((s) => s.saveSettings);
  const settings = useSession((s) => s.settings);
  const table = layout === 'table';
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const route = useRouter((state) => state.route);
  const [menu, setMenu] = useState<{ email: ApiEmail; pos: MenuPos } | null>(null);

  const viewMailbox = view.kind === 'mailbox' ? mailboxes.find((m) => m.id === view.mailboxId) : undefined;
  const inBin = viewMailbox?.role === 'trash' || viewMailbox?.role === 'junk';
  const deletesPermanently = inBin || viewMailbox?.role === 'scheduled';
  const inSpam = viewMailbox?.role === 'junk';

  const loadedCount = ids.filter(Boolean).length;
  const masterRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (masterRef.current) masterRef.current.indeterminate = !allMatching && checkedCount > 0 && checkedCount < loadedCount;
  }, [checkedCount, loadedCount, allMatching]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const rowH = Math.ceil(DENSITY[density ?? 'comfortable'][table ? 'table' : 'split'] * Math.max(1, settings.fontSize / 16));

  const virtualizer = useVirtualizer({
    count: paged ? ids.length : total,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => rowH,
    overscan: 12,
  });

  // re-measure when the layout mode or density changes
  useEffect(() => { virtualizer.measure(); }, [rowH, virtualizer]);

  const items = virtualizer.getVirtualItems();

  // request pages for whatever range is visible (server pages of 120)
  useEffect(() => {
    if (paged || newMailPending) return;    // Keep deferred arrivals from changing virtual page offsets.
    const needed = new Set<number>();
    for (const item of items) needed.add(Math.floor(item.index / PAGE));
    for (const p of needed) void loadPage(p);
  }, [items, loadPage, view, paged, newMailPending]);

  const scrollKey = JSON.stringify([viewFilter(view, scope), pageIndex, table, density]);
  const restoring = useRef<{ key: string; top: number } | null>(null);
  useLayoutEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    setFocusedId(null);
    const top = scrollPositions.get(scrollKey) ?? 0;
    restoring.current = { key: scrollKey, top };
    element.scrollTop = top;
  }, [scrollKey]);
  useLayoutEffect(() => {
    const element = scrollRef.current;
    const pending = restoring.current;
    if (!element || !pending || pending.key !== scrollKey || loading) return;
    element.scrollTop = pending.top;
    if (total > 0 || pending.top === 0) restoring.current = null;
  }, [scrollKey, total, loading]);

  useEffect(() => {
    const id = selectedId ?? focusedId;
    if (!id) return;
    const idx = ids.indexOf(id);
    if (idx >= 0) virtualizer.scrollToIndex(idx, { align: 'auto' });
  }, [selectedId, focusedId, virtualizer]);

  const openMenu = (e: React.MouseEvent, email: ApiEmail) => {
    e.preventDefault();
    const anchor = e.currentTarget.getBoundingClientRect();
    setMenu({ email, pos: e.clientX || e.clientY ? { x: e.clientX, y: e.clientY } : { x: anchor.left, y: anchor.bottom } });
  };

  // Gmail-compatible keyboard shortcuts (toggle in Settings / the "?" cheatsheet)
  useEffect(() => {
    let selectionPrefixAt = 0;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (e.defaultPrevented || !useSession.getState().settings.shortcuts || document.querySelector('[role="dialog"]')
        || target.closest('input, textarea, [contenteditable], select') || e.ctrlKey || e.metaKey || e.altKey) {
        selectionPrefixAt = 0;
        return;
      }
      const st = useMail.getState();
      const opened = st.selectedId;
      const sel = opened ?? focusedId;
      const idx = sel ? st.ids.indexOf(sel) : -1;
      const k = e.key;
      const handled = () => e.preventDefault();
      if (k === '*') { selectionPrefixAt = Date.now(); handled(); return; }
      if (Date.now() - selectionPrefixAt < 1200) {
        selectionPrefixAt = 0;
        if (k === 'a' || k === 'n') { handled(); st.setAllChecked(k === 'a'); return; }
        if (['r', 'u', 's', 't'].includes(k)) {
          handled();
          const keyword = k === 'r' || k === 'u' ? '$seen' : '$flagged';
          const value = k === 'r' || k === 's';
          useMail.setState({ allMatching: false, checked: new Set(st.ids.filter((id) => {
            const email = st.emails[id];
            return email && (email.keywords[keyword] === true) === value;
          })) });
          return;
        }
      }
      if (k === 'j' || k === 'k') {
        const next = st.ids[idx < 0 ? 0 : idx + (k === 'j' ? 1 : -1)];
        if (next) {
          handled();
          if (opened) void st.select(next, { preferUnread: true });
          else setFocusedId(next);
        }
      }
      else if ((k === 'o' || (k === 'Enter' && !target.closest('button, a, summary'))) && !opened) {
        const id = idx >= 0 ? st.ids[idx] : st.ids[0];
        if (id) { handled(); void st.select(id, { preferUnread: true }); }
      }
      else if (k === 'u' && opened) { handled(); setFocusedId(opened); void st.select(null); }
      else if (k === 'c') { handled(); void useCompose.getState().openBlank(); }
      else if (k === '/') { handled(); document.getElementById('global-search')?.focus(); }
      else if (!sel) return;
      else if (k === 'x') { handled(); st.toggleChecked(sel); }
      else if (k === 'e') { handled(); actions.archive(sel); }
      else if (k === '#') { handled(); actions.trash(sel); }
      else if (k === '!') { handled(); actions.spam(sel); }
      else if (k === 's') { handled(); actions.star(sel); }
      else if (k === 'I') { handled(); actions.markRead(sel, true); }
      else if (k === 'U') { handled(); actions.markRead(sel, false); if (opened) void st.select(null); }
      else if (k === 'r') {
        handled();
        const start = opened && document.querySelector<HTMLButtonElement>('.read-pane .inline-reply-start');
        if (start) start.click();
        else actions.reply(sel);
      }
      else if (k === 'a') { handled(); actions.replyAll(sel); }
      else if (k === 'f') { handled(); actions.forward(sel); }
      else if (k === 'b') {
        handled();
        const row = document.querySelector('.msg-row.selected') as HTMLElement | null;
        const r = row?.getBoundingClientRect();
        useUi.getState().set({ snoozeFor: { id: sel, x: (r?.left ?? 200) + 60, y: (r?.bottom ?? 200) } });
      }
      else if (k === 'l' || k === 'v') {
        handled();
        const em = st.emails[sel];
        const row = document.querySelector('.msg-row.selected') as HTMLElement | null;
        const r = row?.getBoundingClientRect();
        if (em) setMenu({ email: em, pos: { x: (r?.left ?? 200) + 60, y: (r?.bottom ?? 200) } });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [focusedId]);

  const pairedSearch = viewerSearchQuery(view.query ?? '');
  const monitorSearch = view.kind === 'search' || !!view.search;
  const monitorQuery = [view.search, view.kind === 'search' ? pairedSearch.text : '', view.quick === 'unread' ? 'is:unread' : '']
    .filter(Boolean).join(' ');
  const monitorFolders = viewing || scope === 'unified' || view.quick === 'attach' || (view.kind !== 'mailbox' && view.kind !== 'search')
    ? [] : mailboxes.filter((folder) => folder.monitorAccount && (view.kind === 'search'
      || folder.id === view.mailboxId || `u:${folder.role}` === view.mailboxId));
  const monitorStart = useRef<HTMLDivElement>(null);

  // one read/unread button: "Mark read" while any selected message is unread, otherwise "Mark unread"
  const anyUnreadSelected = useMail((st) => allMatching || [...st.checked].some((id) => st.emails[id]?.keywords.$seen !== true));
  const bulkTotal = Math.min(total, BULK_MAX);
  const selectedCount = allMatching ? bulkTotal : checkedCount;
  const selectPage = <input type="checkbox" className="row-check master always" title="Select all on this page" aria-label="Select all on this page"
    checked={false} disabled={total === 0} onChange={() => setAllChecked(true)} />;
  const pageAllChecked = loadedCount > 0 && checkedCount >= loadedCount;

  return (
    <section className={`list-pane ${table ? 'table-list' : ''}`}>
      <IconContext.Provider value={TOOLBAR_ICONS}>
      {selectedCount > 0 ? (
        <div className="list-toolbar bulk">
          <input ref={masterRef} type="checkbox" className="row-check master" title="Select all on this page"
            checked={allMatching || pageAllChecked} onChange={(e) => setAllChecked(e.target.checked)} />
          <span className="bulk-count">{selectedCount.toLocaleString()} selected</span>
          {anyUnreadSelected
            ? <button className="icon-btn" title="Mark read" onClick={() => void runBulk('read')}><EnvelopeOpenIcon /></button>
            : <button className="icon-btn" title="Mark unread" onClick={() => void runBulk('unread')}><EnvelopeIcon /></button>}
          {!viewing && <>
            {inBin && <button className="icon-btn" title={inSpam ? 'Not spam' : 'Restore to Inbox'} onClick={() => void runBulk('inbox')}><RestoreMailIcon /></button>}
            {!inSpam && <button className="icon-btn" title="Report spam" onClick={() => void runBulk('spam')}><JunkIcon /></button>}
            {!inBin && <button className="icon-btn" title="Archive" onClick={() => void runBulk('archive')}><ArchiveToolbarIcon /></button>}
            <button className="icon-btn" title={deletesPermanently ? 'Delete forever' : 'Move to Bin'} onClick={() => void runBulk('delete')}><TrashIcon /></button>
            <span className="sep" />
          </>}
          <button className="icon-btn" title="Star" onClick={() => void runBulk('star')}><StarIcon /></button>
          <LabelPicker value={[]} onChange={(ids2) => ids2.forEach((id) => void runBulk('label', id))} />
          <span className="sep" />
          {!viewing && <><MoveMenu onPick={(target) => void runBulk('move', target)} />
          <SnoozeButton title="Snooze" onPick={(at) => void runBulk('snooze', at)} /></>}
          <div style={{ flex: 1 }} />
          <button className="icon-btn" title="Clear selection" onClick={() => clearChecked()}><CloseIcon /></button>
        </div>
      ) : (
        <div className="list-toolbar">
          {selectPage}
          <span className="title">{route.page === 'mail' && route.q ? 'Search results' : view.title}<span className="total">{total.toLocaleString()} {total === 1 ? 'message' : 'messages'}</span></span>
          <span style={{ flex: 1 }} />
          <button className="icon-btn layout-toggle" title={table ? 'Split view' : 'Table view'}
            onClick={() => saveSettings({ layout: table ? 'split' : 'table' })}>
            {table ? <SplitViewIcon /> : <TableViewIcon />} <span>{table ? 'Table' : 'Split'}</span>
          </button>
          <button className="icon-btn" title={settings.density === 'compact' ? 'Comfortable rows' : 'Compact rows'}
            onClick={() => saveSettings({ density: settings.density === 'compact' ? 'comfortable' : 'compact' })}>
            {settings.density === 'compact' ? <ComfortableIcon /> : <CompactIcon />}
          </button>
        </div>
      )}
      {(scope !== 'unified' || view.kind === 'search' || view.search || selectedCount > 0) && (
        <div className="mail-list-scope">
          {selectedCount > 0 ? <strong role="status">{selectedCount.toLocaleString()} of {total.toLocaleString()} · {view.title} · {mailboxScope}</strong> : <span>{mailboxScope}</span>}
          {selectedCount === 0 && route.page === 'mail' && route.q && <select className="search-scope" aria-label="Search folder" value={route.folder}
            onChange={e => navigate({ ...route, folder: e.target.value, arg: undefined })}>
            {!['search','inbox','sent','drafts','archive','bin','spam'].includes(route.folder) && <option value={route.folder}>{view.title}</option>}
            {['search','inbox','sent','drafts','archive','bin','spam'].map(k => <option key={k} value={k}>{k === 'search' ? 'All folders' : FOLDER_TITLE[k]}</option>)}
          </select>}
          {view.kind === 'search' && pairedSearch.requested && <span>Local results below Viewer results</span>}
          {route.page === 'mail' && route.q && selectedCount === 0 && (
            <button className="btn-link" onClick={() => navigate({ ...route, q: undefined, folder: route.folder === 'search' ? 'inbox' : route.folder })}>Clear search</button>
          )}
        </div>
      )}
      {selectedCount === 0 && <div className="filter-host"><QuickStrip view={view} unread={viewMailbox?.unreadEmails ?? 0}>{selectPage}</QuickStrip></div>}
      {!allMatching && pageAllChecked && total > checkedCount && (
        <div className="select-all-banner">
          {paged ? `All ${checkedCount.toLocaleString()} messages on this page are selected.` : `All ${checkedCount.toLocaleString()} loaded messages are selected.`}{' '}
          <button className="linklike" onClick={() => setAllMatching(true)}>
            {total > BULK_MAX ? `Select the newest ${BULK_MAX.toLocaleString()} of ${total.toLocaleString()}` : `Select all ${total.toLocaleString()}`} in “{view.title}”
          </button>
          {total > BULK_MAX && <span className="dim"> (one action covers at most {BULK_MAX.toLocaleString()})</span>}
        </div>
      )}
      {allMatching && (
        <div className="select-all-banner">
          {total > BULK_MAX ? `The newest ${bulkTotal.toLocaleString()} of ${total.toLocaleString()} messages` : `All ${total.toLocaleString()} messages`} in “{view.title}” are selected.{' '}
          <button className="linklike" onClick={() => clearChecked()}>Clear selection</button>
        </div>
      )}
      </IconContext.Provider>
      {!viewing && pairedSearch.requested && pairedSearch.text &&
          <ViewerSearchResults key={pairedSearch.text} query={pairedSearch.text} />}
      {monitorSearch && monitorFolders.length > 0 && <button className="btn ghost small monitor-history-jump"
        onClick={() => monitorStart.current?.scrollIntoView({ block: 'start' })}>Search older mail on IMAP</button>}
      <div className="list-scroll" ref={scrollRef} onScroll={(event) => {
        if (!restoring.current) scrollPositions.set(scrollKey, event.currentTarget.scrollTop);
      }}>
        {newMailPending && <div className="incoming-mail" role="status">
          <button className="btn small" onClick={async () => {
            await useMail.getState().refreshCurrent({ acceptNewMail: true });
            scrollRef.current?.scrollTo({ top: 0 });
          }}>Show new mail</button>
        </div>}
        {total === 0 && !loading && <div className="list-empty">
          {!online ? <><h3>Couldn’t load mail</h3><button className="btn" onClick={() => void loadPage(pageIndex)}>Try again</button></> :
          route.page === 'mail' && (route.q || route.quick) ? <>
            <h3>No {route.quick === 'unread' ? 'unread ' : ''}matches in {route.folder === 'search' ? mailboxScope : view.title}</h3>
            <p>{route.q && <>“{route.q}” · </>}{route.quick === 'attach' && 'With attachments · '}Try a wider search.</p>
            {route.quick && <button className="btn primary" onClick={() => navigate({ ...route, quick: undefined })}>{route.quick === 'unread' ? 'Include read mail' : 'Include mail without attachments'}</button>}
            {route.folder !== 'search' && <button className="btn" onClick={() => navigate({ ...route, folder: 'search', arg: undefined })}>Search all folders</button>}
            {route.q && <button className="btn ghost" onClick={() => navigate({ ...route, folder: route.folder === 'search' ? 'inbox' : route.folder, q: undefined, quick: undefined })}>Clear filters</button>}
          </> : view.kind === 'search' || view.quick ? 'No messages match these filters.' : view.kind === 'waiting' ? 'No conversations are waiting for a reply.' : view.mailboxId === 'u:inbox' ? 'Your inbox is empty.' : 'No messages here.'}
          {viewing && view.kind === 'mailbox' && view.mailboxId === 'u:inbox' && <p>
            <a href="/settings/mailboxes">Set up IMAP backup</a> or <a href="/settings/archives">open an archive</a>.
          </p>}
        </div>}
        {total === 0 && view.kind === 'search' && view.query && !/^\s*(is|assigned|in):/.test(view.query) && <ArchiveHint query={view.query} />}
        <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
          {items.map((item) => {
            const id = ids[item.index];
            const email = id ? emails[id] : undefined;
            return (
              <div key={item.key} style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: item.size, transform: `translateY(${item.start}px)` }}>
                {email
                  ? (table ? <TableRow email={email} selected={id === selectedId} focused={!selectedId && id === focusedId} onMenu={openMenu} /> : <Row email={email} selected={id === selectedId} focused={!selectedId && id === focusedId} onMenu={openMenu} />)
                  : <div className="msg-row" style={{ height: '100%' }}><div className="rest"><div className="line1"><span className="from skeleton" /></div><div className="line2"><span className="subject skeleton wide" /></div></div></div>}
              </div>
            );
          })}
        </div>
        {monitorFolders.length > 0 && <div ref={monitorStart}>
          <MonitorHistory key={JSON.stringify([scope, view.mailboxId, monitorQuery, monitorFolders.map(({ id }) => id)])}
            folders={monitorFolders} query={monitorQuery} search={monitorSearch} scroll={scrollRef} />
        </div>}
      </div>
      {paged && <Pager total={total} pageIndex={pageIndex} onGo={(p) => void goToPage(p)} />}
      {menu && <ContextMenu email={menu.email} pos={menu.pos} onClose={() => setMenu(null)} />}
    </section>
  );
}

/** Gmail-style pager for very long lists: "1–120 of 2,000,000", Newer / Older, jump to a page. */
function Pager({ total, pageIndex, onGo }: { total: number; pageIndex: number; onGo: (page: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const from = pageIndex * PAGE + 1;
  const to = Math.min(total, (pageIndex + 1) * PAGE);
  const [jump, setJump] = useState('');
  const go = () => { const n = Number(jump.replace(/[, ]/g, '')); if (n >= 1) onGo(n - 1); setJump(''); };
  return (
    <div className="list-pager" role="navigation" aria-label="Pages">
      <button className="btn ghost small" disabled={pageIndex === 0} onClick={() => onGo(0)} title="Newest">« Newest</button>
      <button className="btn ghost small" disabled={pageIndex === 0} onClick={() => onGo(pageIndex - 1)}>‹ Newer</button>
      <span className="pager-range">{from.toLocaleString()}–{to.toLocaleString()} of {total.toLocaleString()}</span>
      <button className="btn ghost small" disabled={pageIndex >= pages - 1} onClick={() => onGo(pageIndex + 1)}>Older ›</button>
      <label className="pager-jump">Page
        <input className="text-input" inputMode="numeric" placeholder={`${(pageIndex + 1).toLocaleString()} / ${pages.toLocaleString()}`} value={jump}
          onChange={(e) => setJump(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') go(); }} aria-label="Go to page" />
        <button className="btn ghost small" onClick={go} disabled={!jump.trim()}>Go</button>
      </label>
    </div>
  );
}

/** "Move to" for the bulk bar: unified folders (per account target resolved server-side). */
export function MoveMenu({ onPick, targets = [['u:inbox', 'Inbox'], ['u:archive', 'Archive'], ['u:junk', 'Spam'], ['u:trash', 'Bin']] }: { onPick: (target: string) => void; targets?: [string, string][] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [open]);
  return (
    <div className="label-menu" ref={ref}>
      <button className={`icon-btn ${open ? 'active' : ''}`} aria-label="Move to" title="Move to" onClick={() => setOpen(!open)}><InboxIcon /></button>
      {open && (
        <div className="dropdown">
          <div className="switch-head">Move to</div>
          {targets.map(([t, name]) => (
            <button key={t} className="side-item" onClick={() => { setOpen(false); onPick(t); }}><span className="name">{name}</span></button>
          ))}
        </div>
      )}
    </div>
  );
}
