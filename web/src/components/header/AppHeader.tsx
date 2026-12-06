/**
 * App header (T1 F-08 / theme track): brand on the left, search, the live-connection dot,
 * the scope switcher and — in the far top-right corner — the notification bell.
 * (Settings, refresh, log out and space used live in the sidebar footer; Help and shortcuts in Settings.)
 */
import { useEffect, useState } from 'react';
import { useSession } from '../../state/session.ts';
import { useMail, scopeToSlug } from '../../state/mail.ts';
import { useRouter, navigate } from '../../router.ts';
import { MenuIcon, SearchIcon, CloseIcon, MailLogo, SearchOptionsIcon } from '../../icons.tsx';
import AdvancedSearch from './AdvancedSearch.tsx';
import { NO_AUTOFILL } from '../../state/ui.ts';
import ScopeSwitcher from './ScopeSwitcher.tsx';
import NotificationBell from './NotificationBell.tsx';
import { AlertPill } from '../AlertItems.tsx';
import AppMenu from './AppMenu.tsx';
import { api } from '../../api/client.ts';
import { useViews } from '../../state/views.ts';
import { BookmarkSimple } from '@phosphor-icons/react';

export default function AppHeader({ onMenu, connected }: { onMenu: () => void; connected: boolean }) {
  const appName = useSession((s) => s.settings.appName) || 'Seamless';
  const online = useMail((s) => s.online);
  const route = useRouter((s) => s.route);
  const routeSearch = route.page === 'mail' ? route.q ?? '' : '';
  const [search, setSearch] = useState(routeSearch);
  useEffect(() => setSearch(routeSearch), [routeSearch, route]);

  // the dot: green = all well; amber = offline, or a mailbox is struggling; red = a mailbox has stopped working.
  // Mailboxes set to "ignore" (Settings → Health or the mailbox's own settings) don't count.
  const [mbHealth, setMbHealth] = useState<{ status: 'ok' | 'warn' | 'red'; problems: { email: string; status: string; error: string; paused: boolean }[] }>({ status: 'ok', problems: [] });
  useEffect(() => {
    let alive = true;
    const load = () => api.get<typeof mbHealth>('/api/health/mailboxes').then((r) => { if (alive) setMbHealth(r); }).catch(() => {});
    void load();
    const t = setInterval(load, 45_000);
    return () => { alive = false; clearInterval(t); };
  }, []);
  const live = connected && online;

  const slug = () => scopeToSlug(useMail.getState().scope, useMail.getState().overview);
  const runSearch = (q: string) => {
    if (route.page === 'mail' && route.folder !== 'templates') navigate({ ...route, scope: slug(), q });
    else navigate({ page: 'mail', scope: slug(), folder: 'search', q });
  };
  const [advOpen, setAdvOpen] = useState(false);
  const clear = () => {
    setSearch('');
    if (route.page === 'mail' && route.q) {
      navigate({ ...route, folder: route.folder === 'search' ? 'inbox' : route.folder, q: undefined });
    }
  };

  return (
    <header className="topbar">
      <div className="brand">
        <button className="icon-btn mobile-only" onClick={onMenu} aria-label="Menu"><MenuIcon /></button>
        <button className="brand-link" onClick={() => navigate({ page: 'mail', scope: slug(), folder: 'inbox' })} title={`${appName} — Inbox`}>
          <MailLogo size="1.65em" /><span className="app-name">{appName}</span>
        </button>
      </div>
      <div className="search">
        <SearchIcon aria-hidden />
        <input
          id="global-search" type="search" name="seamless-mail-search" {...NO_AUTOFILL}
          placeholder="Search mail  (from: to: label: category: is:unread …)"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { if (search.trim()) runSearch(search.trim()); else clear(); }
            if (e.key === 'Escape') { clear(); (e.target as HTMLInputElement).blur(); }
          }}
        />
        {!search && <kbd className="search-kbd" aria-hidden>/</kbd>}
        {search.trim() && <button className="icon-btn" onClick={() => useViews.getState().openSave(search.trim(), useMail.getState().scope)} aria-label="Save this search" title="Save this search as a smart view"><BookmarkSimple /></button>}
        {search && <button className="icon-btn" onClick={clear} aria-label="Clear search"><CloseIcon /></button>}
        <button className={`icon-btn adv-btn ${advOpen ? 'active' : ''}`} onClick={() => setAdvOpen((v) => !v)} aria-label="Search options and filters" aria-expanded={advOpen} title="Search options — and create a filter"><SearchOptionsIcon /></button>
        {advOpen && (
          <>
            <div className="adv-scrim" onMouseDown={() => setAdvOpen(false)} />
            <AdvancedSearch initial={search.trim()} onClose={() => setAdvOpen(false)}
              onSearch={(q) => { setSearch(q); setAdvOpen(false); navigate({ page: 'mail', scope: slug(), folder: 'search', q }); }} />
          </>
        )}
      </div>
      <div className="spacer" />
      <div className="topbar-actions">
        <ScopeSwitcher dot={
          <span className={`conn-dot ${!live || mbHealth.status === 'warn' ? 'offline' : ''} ${live && mbHealth.status === 'red' ? 'bad' : ''}`} role="status"
            title={!live ? 'Offline or reconnecting — changes will appear once the connection is back'
              : mbHealth.status === 'ok' ? 'Live, and all mailboxes are working'
                : mbHealth.problems.map((p) => `${p.email}: ${p.paused ? 'paused' : p.status === 'red' ? 'not working' : 'having trouble'}`).join('\n')}
            aria-label={live ? (mbHealth.status === 'ok' ? 'Live connection, all mailboxes working' : 'Live connection, a mailbox has a problem') : 'Offline, reconnecting'} />
        } />
        <AlertPill />
        <NotificationBell />
        <AppMenu />
      </div>
    </header>
  );
}
