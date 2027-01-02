/** Notification bell with unread count, recent entries and a link to the full list. */
import { useEffect, useRef, useState } from 'react';
import type { ApiNotification, EventType } from '@seamless/shared';
import { useNotifs, relTime } from '../../state/notifications.ts';
import { navigate } from '../../router.ts';
import { AlertList } from '../AlertItems.tsx';
import { useAlerts } from '../../state/alerts.ts';
import {
  BellIcon, SettingsIcon, EnvelopeIcon, EyeIcon, WarningIcon, BackupIcon, ShieldIcon, ScheduledIcon, ChecksIcon,
} from '../../icons.tsx';

export function NotifIcon({ type, size = 16 }: { type: EventType; size?: number }) {
  if (type === 'mail.opened') return <EyeIcon size={size} weight="fill" />;
  if (type.startsWith('mail.') || type === 'disposable.received') return <EnvelopeIcon size={size} />;
  if (type.startsWith('send.') || type === 'sync.failed' || type === 'oauth.expiring') return <WarningIcon size={size} />;
  if (type.startsWith('backup.') || type.startsWith('storage.')) return <BackupIcon size={size} />;
  if (type.startsWith('security.')) return <ShieldIcon size={size} />;
  
  return <ScheduledIcon size={size} />;
}

export function openNotification(n: ApiNotification): void {
  if (!n.read) void useNotifs.getState().markRead([n.id]);
  if (n.link) navigate(n.type === 'mail.opened' ? n.link.replace(/^(\/mail\/msg\/m\d+)\/opens$/, '$1') : n.link);
}

export function NotifRow({ n, onOpen }: { n: ApiNotification; onOpen: () => void }) {
  const isWarn = n.type === 'send.failed' || n.type === 'sync.failed' || n.type === 'backup.failed';
  return (
    <button className={`notif-row ${n.read ? '' : 'unread'} ${isWarn ? 'warn' : ''}`} onClick={onOpen}>
      <span className={`notif-icon${n.type === 'mail.opened' ? ' opened' : ''}`}><NotifIcon type={n.type} /></span>
      <span className="notif-text">
        <span className="notif-title">{n.title}{n.count > 1 && <span className="notif-count">{n.type === 'mail.opened' ? `Opened ${n.count}×` : `×${n.count}`}</span>}</span>
        {n.body && <span className="notif-body">{n.body}</span>}
      </span>
      <span className="notif-meta">
        {n.accountColor && <span className="acct-dot" style={{ background: n.accountColor }} />}
        <span className="notif-time">{relTime(n.updatedAt)}</span>
        {!n.read && <span className="unread-dot" aria-label="unread" />}
      </span>
    </button>
  );
}

export default function NotificationBell({ connected, problems }: {
  connected: boolean;
  problems: { email: string; paused: boolean; lastSyncAt?: number | null; status: string; error: string }[];
}) {
  const unread = useNotifs((s) => s.unread);
  const latest = useNotifs((s) => s.latest);
  const refresh = useNotifs((s) => s.refresh);
  const markRead = useNotifs((s) => s.markRead);
  const alertCount = useAlerts((s) => s.status.active);
  const [open, setOpen] = useState<false | 'keyboard' | 'pointer'>(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => { void refresh(); void useAlerts.getState().refresh(); void useNotifs.getState().loadPrefs(); }, [refresh]);
  useEffect(() => {
    if (!open) return;
    void refresh(); void useAlerts.getState().refresh();
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('mousedown', onDown); window.removeEventListener('keydown', onKey); };
  }, [open, refresh]);

  return (
    <div className="notif-bell" ref={ref}>
      <button className="icon-btn bell-btn" onClick={(e) => setOpen(open ? false : e.detail === 0 ? 'keyboard' : 'pointer')} aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`} title="Notifications">
        <BellIcon size={20} />
        {unread > 0 && <span className="bell-badge">{unread > 99 ? '99+' : unread}</span>}
      </button>
      {open && (
        <div className="dropdown notif-pop" data-open-input={open} role="dialog" aria-label="Notifications">
          <div className="notif-head">
            <span className="notif-head-title">Notifications</span>
            <button className="btn ghost small" disabled={unread === 0} onClick={() => void markRead('all')}><ChecksIcon size={14} /> Mark all read</button>
            <button className="icon-btn" title="Notification settings" onClick={() => { setOpen(false); navigate({ page: 'settings', tab: 'notifications' }); }}><SettingsIcon size={16} /></button>
          </div>
          <div className="notif-list">
            {!connected && <p className="draft-warning" role="status">Browser disconnected. Showing the last known mailbox status.</p>}
            {problems.map(p => <div className="mail-issue" key={p.email}>
              <strong>{p.email} · {p.paused ? 'Paused' : p.status === 'red' ? 'Sync stopped' : 'Sync delayed'}</strong>
              <small>Last sync · {p.lastSyncAt ? new Date(p.lastSyncAt).toLocaleString() : 'No confirmed sync'}</small>
              {p.error && <details><summary>Connection details</summary>{p.error}</details>}
              <button className="btn small" onClick={() => { setOpen(false); navigate({page:'settings',tab:'mailboxes'}); }}>Review mailbox</button>
            </div>)}
            <AlertList onOpen={() => setOpen(false)} />
            {connected && !problems.length && latest.length === 0 && alertCount === 0 && <div className="menu-empty">You're all caught up.</div>}
            {latest.map((n) => <NotifRow key={n.id} n={n} onOpen={() => { setOpen(false); openNotification(n); }} />)}
          </div>
          <button className="switch-foot" onClick={() => { setOpen(false); navigate({ page: 'notifications', params: {} }); }}>See all notifications</button>
        </div>
      )}
    </div>
  );
}
