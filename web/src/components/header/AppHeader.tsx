import { BookmarkSimple, Command, Paperclip } from '@phosphor-icons/react';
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
import AdvancedSearch, { searchTokens } from './AdvancedSearch.tsx';
import { NO_AUTOFILL } from '../../state/ui.ts';
import ScopeSwitcher from './ScopeSwitcher.tsx';
import NotificationBell from './NotificationBell.tsx';
import { AlertPill } from '../AlertItems.tsx';
import AppMenu from './AppMenu.tsx';
import { api } from '../../api/client.ts';
import { useViews } from '../../state/views.ts';
import type { ApiContactSuggestion } from '@seamless/shared';
import './HeaderSearch.css';

const filterTitles: Record<string, string> = {
  is: 'Status', subject: 'Subject', label: 'Label', from: 'From', to: 'To', contact: 'Contact', after: 'After', before: 'Before',
  newer_than: 'Within', mailbox: 'Mailbox', in: 'Folder', filetype: 'File type', filename: 'Filename',
};

function chipText(token: string): string {
  if (token === 'has:note') return 'Has private note';
  if (token === 'has:attachment') return 'Has attachment';
  const match = /^(\w+):(.+)$/.exec(token);
  return match && Object.hasOwn(filterTitles, match[1]) ? `${filterTitles[match[1]]} · ${match[2].replace(/^"|"$/g, '')}` : '';
}

export default function AppHeader({ onMenu, connected }: { onMenu: () => void; connected: boolean }) {
  const appName = useSession((s) => s.settings.appName) || 'Seamless';
  const viewing = useSession((s) => s.mode === 'viewing');
  const userId = useSession((s) => s.user?.id);
  const savedSearches = useViews((s) => s.views);
  const online = useMail((s) => s.online);
  const route = useRouter((s) => s.route);
  const routeSearch = route.page === 'mail' ? route.q ?? '' : '';
  const [search, setSearch] = useState(routeSearch);
  const [focused, setFocused] = useState(false);
  const [editChip, setEditChip] = useState<{ index: number; key: string; value: string; label: string } | null>(null);
  const [recent, setRecent] = useState<string[]>([]);
  const [contacts, setContacts] = useState<ApiContactSuggestion[]>([]);
  const storageKey = userId == null ? null : `seamless-search-history:${userId}`;
  useEffect(() => setSearch(routeSearch), [routeSearch, route]);
  useEffect(() => {
    try {
      const saved = storageKey ? JSON.parse(localStorage.getItem(storageKey) ?? '[]') : [];
      setRecent(Array.isArray(saved) ? saved.filter((value): value is string => typeof value === 'string') : []);
    } catch { setRecent([]); }
  }, [storageKey]);
  useEffect(() => {
    setContacts([]);
    const term = search.trim();
    if (!focused || !userId || term.length === 1 || /[":]/.test(term)) return;
    let live = true;
    const timer = setTimeout(() => {
      void api.get<ApiContactSuggestion[]>(term ? `/api/contacts/suggest?q=${encodeURIComponent(term)}` : '/api/contacts/recent')
        .then((results) => { if (live) setContacts(results.filter((result) => result.type === 'contact').slice(0, 4)); }).catch(() => {});
    }, 180);
    return () => { live = false; clearTimeout(timer); };
  }, [focused, search, userId]);

  // the dot: green = all well; amber = offline, or a mailbox is struggling; red = a mailbox has stopped working.
  // Mailboxes set to "ignore" (Settings → Health or the mailbox's own settings) don't count.
  const [mbHealth, setMbHealth] = useState<{ status: 'ok' | 'warn' | 'red'; problems: { email: string; status: string; error: string; lastSyncAt?: number | null; paused: boolean }[] }>({ status: 'ok', problems: [] });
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
    setSearch(q);
    setFocused(false);
    setEditChip(null);
    if (storageKey && q) {
      const next = [q, ...recent.filter((value) => value !== q)].slice(0, 8);
      setRecent(next);
      try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* browser storage unavailable */ }
    }
    if (!viewing && route.page === 'mail' && route.folder !== 'templates') navigate({ ...route, scope: slug(), q });
    else navigate({ page: 'mail', scope: slug(), folder: 'search', q });
  };
  const [advOpen, setAdvOpen] = useState(false);
  const clear = () => {
    setSearch('');
    if (route.page === 'mail' && route.q) {
      navigate({ ...route, folder: route.folder === 'search' ? 'inbox' : route.folder, q: undefined });
    }
  };

  const saveSearch = () => {
    const parts = searchTokens(search.trim());
    if (route.page === 'mail') {
      if (['inbox', 'sent', 'drafts', 'archive', 'bin', 'spam'].includes(route.folder) && !parts.some(t => /^in:/i.test(t))) {
        parts.push('in:' + route.folder);
      }
      const quick = route.quick === 'unread' ? 'is:unread' : route.quick === 'attach' ? 'has:attachment' : '';
      if (quick && !parts.some(t => t.toLowerCase() === quick)) parts.push(quick);
    }
    useViews.getState().openSave(parts.join(' '), useMail.getState().scope);
  };
  const tokens = searchTokens(routeSearch);
  const browsingAttachments = viewing && tokens.includes('has:attachment');
  const chips = tokens.map((token, index) => ({ token, index, label: chipText(token) })).filter((chip) => chip.label);
  const matchingRecent = recent.filter((value) => value !== search && value.toLowerCase().includes(search.toLowerCase())).slice(0, 4);
  const matchingSaved = savedSearches.filter((view) => view.name.toLowerCase().includes(search.toLowerCase())).slice(0, 4);
  const showSuggestions = focused && !advOpen;
  const dateShortcut = (duration: string) => runSearch(
    [...searchTokens(search).filter((token) => !/^(after|before|newer_than):/i.test(token)), `newer_than:${duration}`].join(' '),
  );

  return (
    <header className={`topbar${viewing ? ' viewer-search-header' : ''}`}>
      <div className="brand">
        <button className="icon-btn mobile-only" onClick={onMenu} aria-label="Menu"><MenuIcon /></button>
        <button className="brand-link" onClick={() => navigate({ page: 'mail', scope: slug(), folder: 'inbox' })} title={`${appName} — Inbox`}>
          <MailLogo size="1.65em" /><span className="app-name">{appName}</span>
        </button>
      </div>
      <div className="header-search">
      <div className="search" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setFocused(false); }}>
        <SearchIcon aria-hidden />
        <input
          id="global-search" type="search" name="seamless-mail-search" {...NO_AUTOFILL}
          placeholder={viewing ? 'Search your archive' : 'Search mail'}
          aria-label={viewing ? 'Search your archive' : 'Search mail'}
          onFocus={() => setFocused(true)}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { if (search.trim()) runSearch(search.trim()); else clear(); }
            if (e.key === 'Escape') { setFocused(false); (e.target as HTMLInputElement).blur(); }
          }}
        />
        {!search && <kbd className="search-kbd" aria-hidden>/</kbd>}
        {search.trim() && <button className="icon-btn" onClick={saveSearch} aria-label="Save this search" title="Save this search as a smart view"><BookmarkSimple /></button>}
        {search && <button className="icon-btn" onClick={clear} aria-label="Clear search"><CloseIcon /></button>}
        <button className={`icon-btn adv-btn ${advOpen ? 'active' : ''}`} onClick={() => setAdvOpen((v) => !v)} aria-label="Search options and filters" aria-expanded={advOpen} title="Search options — and create a filter"><SearchOptionsIcon /></button>
        {showSuggestions && <div className="search-suggestions" aria-label="Search suggestions">
          {matchingRecent.length > 0 && <section><h3>Recent</h3>{matchingRecent.map((value) =>
            <button key={value} onClick={() => runSearch(value)}>{value}</button>)}</section>}
          {contacts.length > 0 && <section><h3>{search.trim() ? 'Contacts' : 'Recent contacts'}</h3>{contacts.map((contact) =>
            <button key={contact.email} onClick={() => runSearch(`contact:${contact.email}`)}>{contact.name || contact.email}
              {contact.name && <small>{contact.email}</small>}</button>)}</section>}
          {matchingSaved.length > 0 && <section><h3>Saved searches</h3>{matchingSaved.map((view) =>
            <button key={view.id} onClick={() => {
              setFocused(false);
              navigate({ page: 'mail', scope: scopeToSlug(view.scope, useMail.getState().overview), folder: 'search', q: view.query });
            }}>{view.name}</button>)}</section>}
          {!search.trim() && <section><h3>Browse</h3>
            <button onClick={() => dateShortcut('1w')}>Last 7 days</button>
            <button onClick={() => dateShortcut('1m')}>Last month</button>
            <button onClick={() => runSearch('has:attachment')}><Paperclip size={14} /> Attachments</button>
          </section>}
        </div>}
        {advOpen && (
          <>
            <div className="adv-scrim" onMouseDown={() => setAdvOpen(false)} />
            <AdvancedSearch initial={search.trim()} onClose={() => setAdvOpen(false)}
              onSearch={(q) => { setAdvOpen(false); runSearch(q); }} />
          </>
        )}
      </div>
      {(viewing || chips.length > 0) && <div className="search-chip-row" aria-label="Search filters">
        {viewing && <>
          <button className="search-chip" onClick={() => dateShortcut('1w')}>Last 7 days</button>
          <button className="search-chip" onClick={() => dateShortcut('1m')}>Last month</button>
          <button className="search-chip" aria-pressed={browsingAttachments} onClick={() => runSearch('has:attachment')}><Paperclip size={13} /> Attachments</button>
          {browsingAttachments && ([['pdf', 'PDFs'], ['image', 'Images'], ['document', 'Documents'], ['spreadsheet', 'Spreadsheets']] as const).map(([kind, title]) => (
            <button key={kind} className="search-chip" aria-pressed={tokens.includes(`filetype:${kind}`)}
              onClick={() => runSearch([...tokens.filter((token) => !token.startsWith('filetype:')), `filetype:${kind}`].join(' '))}>{title}</button>
          ))}
        </>}
        {chips.map((chip) => <span key={chip.index} className="search-chip applied">
          <button onClick={() => {
            const [key, ...parts] = chip.token.split(':');
            if (key === 'has' || key === 'is') { setAdvOpen(true); return; }
            setFocused(false);
            setEditChip({ index: chip.index, key, value: parts.join(':').replace(/^"|"$/g, ''), label: filterTitles[key] });
          }} aria-label={`Edit ${chip.label}`}>{chip.label}</button>
          <button aria-label={`Remove ${chip.label}`} onClick={() => {
            const next = tokens.filter((_, index) => index !== chip.index).join(' ');
            if (next) runSearch(next); else clear();
          }}><CloseIcon size={12} /></button>
        </span>)}
      </div>}
      {editChip && <form className="search-suggestions search-chip-editor" aria-label={`Edit ${editChip.label}`}
        onKeyDown={(event) => { if (event.key === 'Escape') setEditChip(null); }}
        onSubmit={(event) => {
          event.preventDefault();
          const value = editChip.value.trim().replace(/"/g, '');
          const next = [...tokens];
          if (value) next[editChip.index] = `${editChip.key}:${/\s/.test(value) ? `"${value}"` : value}`;
          else next.splice(editChip.index, 1);
          setEditChip(null);
          if (next.length) runSearch(next.join(' ')); else clear();
        }}>
        <label>{editChip.label}<input className="text-input" autoFocus type={['before', 'after'].includes(editChip.key) ? 'date' : 'text'}
          value={editChip.value} onChange={(event) => setEditChip({ ...editChip, value: event.target.value })} /></label>
        <button type="submit">Apply</button>
        <button type="button" onClick={() => setEditChip(null)}>Cancel</button>
      </form>}
      </div>
      <div className="spacer" />
      <div className="topbar-actions">
        <ScopeSwitcher dot={
          <span hidden={live && mbHealth.status === 'ok'} className={`conn-dot ${!live || mbHealth.status === 'warn' ? 'offline' : ''} ${live && mbHealth.status === 'red' ? 'bad' : ''}`} role="status"
            title={!live ? 'Offline or reconnecting — changes will appear once the connection is back'
              : mbHealth.status === 'ok' ? 'Live, and all mailboxes are working'
                : mbHealth.problems.map((p) => `${p.email}: ${p.paused ? 'paused' : p.status === 'red' ? 'not working' : 'having trouble'}`).join('\n')}
            aria-label={live ? (mbHealth.status === 'ok' ? 'Live connection, all mailboxes working' : 'Live connection, a mailbox has a problem') : 'Offline, reconnecting'} />
        } />
        <button className="icon-btn" aria-label="Open command palette" title="Open command palette" onClick={() => window.dispatchEvent(new Event('seamless-commands'))}><Command size={18} /></button>
        {!viewing && <><AlertPill /><NotificationBell connected={live} problems={mbHealth.problems} /></>}
        <AppMenu />
      </div>
    </header>
  );
}
