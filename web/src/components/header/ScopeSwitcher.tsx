import { useSession } from '../../state/session.ts';
/**
 * Top-right scope switcher (T1 F-08): categories first (Unified, Work, Personal,
 * Disposable, custom), then every mailbox A–Z. Keyboard: g u / g w / g p / g x,
 * Ctrl/Cmd+Shift+K to open with type-to-filter, arrows + Enter. Mobile: bottom sheet.
 */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { goToMailList, useMail, scopeToSlug, scopeName } from '../../state/mail.ts';
import { useRouter, navigate, type Route } from '../../router.ts';
import { CaretDownIcon, CategoryGlyph, SettingsIcon, TimerIcon } from '../../icons.tsx';
import { NO_AUTOFILL } from '../../state/ui.ts';

interface Row { kind: 'category' | 'mailbox' | 'shared'; scope: string; name: string; sub?: string; unread: number; icon?: string; color: string; tags?: string }
type ListItem = { heading: string } | { row: Row };

const UNIFIED_COLOUR = '#39A1FF';
const MONITOR_NOTE = 'Excluded from Unified Mailbox view';
const RECENT_LIMIT = 5;
const accountScope = /^(account|shared):\d+$/;

function readRecent(key: string): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && accountScope.test(item)).slice(0, RECENT_LIMIT) : [];
  } catch { return []; }
}

export default function ScopeSwitcher({ dot }: { dot?: React.ReactNode }) {
  const overview = useMail((s) => s.overview);
  const scope = useMail((s) => s.scope);
  const viewing = useSession((s) => s.mode === 'viewing');
  const route = useRouter((s) => s.route);
  const [open, setOpen] = useState<false | 'keyboard' | 'pointer'>(false);
  const [filter, setFilter] = useState('');
  const [hi, setHi] = useState(-1);
  const ref = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const userId = useSession((s) => s.user?.id);
  const recentKey = `seamless.recent-mailboxes.${userId ?? 'guest'}`;
  const [recent, setRecent] = useState<string[]>([]);

  useEffect(() => { setRecent(readRecent(recentKey)); }, [recentKey]);

  const items = useMemo<ListItem[]>(() => {
    if (!overview) return [];
    const cats: Row[] = [
      { kind: 'category', scope: 'unified', name: 'Unified Mailbox', unread: overview.unifiedUnread, icon: 'unified', color: UNIFIED_COLOUR },
      ...overview.categories.map((c) => ({
        kind: 'category' as const, scope: `category:${c.id}`, name: `${c.name} Mailbox`,
        sub: c.key === 'monitor' ? MONITOR_NOTE : undefined, unread: c.unread, icon: c.icon, color: c.color,
      })),
    ];
    const categoryNames = new Map(overview.categories.map(({ id, name }) => [id, name]));
    const order = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
    const boxes: Row[] = [...overview.mailboxes]
      .sort((a, b) => order.compare(a.name || a.email, b.name || b.email) || order.compare(a.email, b.email))
      .map((m) => ({
        kind: 'mailbox', scope: `account:${m.id}`, name: m.name || m.email, sub: m.email, unread: m.unread, color: m.color,
        tags: m.categoryIds.map((id) => categoryNames.get(id)).join(' '),
      }));
    const shared: Row[] = (overview.shared ?? []).map((m) => ({
      kind: 'shared' as const, scope: `shared:${m.id}`, name: m.name || m.email, sub: `${m.email} · ${m.role}`, unread: m.unread, color: m.color,
    })).sort((a, b) => order.compare(a.name, b.name));
    const terms = filter.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const accounts = new Map([...boxes, ...shared].map((row) => [row.scope, row]));
    const recentRows = terms.length ? [] : recent.flatMap((id) => accounts.get(id) ?? []);
    const list: ListItem[] = [];
    const section = (heading: string, rows: Row[]) => {
      const matches = rows.filter((r) => {
        const text = `${r.name} ${r.sub ?? ''} ${r.tags ?? ''}`.toLowerCase();
        return terms.every((term) => text.includes(term));
      });
      if (matches.length) list.push({ heading }, ...matches.map((row) => ({ row })));
    };
    section('Categories', cats);
    section('Recently used', recentRows);
    section('Mailboxes', boxes);
    section('Shared', shared);
    return list;
  }, [overview, filter, recent]);

  const options = useMemo(() => items.flatMap((item, index) => 'row' in item ? [index] : []), [items]);
  const virtual = useVirtualizer({
    count: open ? items.length : 0,
    getScrollElement: () => scrollRef.current,
    estimateSize: (index) => ('heading' in items[index] ? 28 : 46),
    overscan: 5,
  });

  const current = useMemo(() => {
    const unread = !overview ? 0 : scope === 'unified' ? overview.unifiedUnread
      : scope.startsWith('category:') ? overview.categories.find((c) => `category:${c.id}` === scope)?.unread ?? 0
        : scope.startsWith('shared:') ? overview.shared?.find((m) => `shared:${m.id}` === scope)?.unread ?? 0
          : overview.mailboxes.find((m) => `account:${m.id}` === scope)?.unread ?? 0;
    const cat = overview?.categories.find((c) => `category:${c.id}` === scope);
    const mb = overview?.mailboxes.find((m) => `account:${m.id}` === scope) ?? overview?.shared?.find((m) => `shared:${m.id}` === scope);
    return { name: scopeName(scope, overview), unread, icon: scope === 'unified' ? 'unified' : cat?.icon, color: scope === 'unified' ? UNIFIED_COLOUR : cat?.color ?? mb?.color };
  }, [overview, scope]);

  const pick = (s: string) => {
    setOpen(false);
    setFilter('');
    buttonRef.current?.focus();
    if (accountScope.test(s)) {
      const next = [s, ...recent.filter((id) => id !== s)].slice(0, RECENT_LIMIT);
      setRecent(next);
      try { localStorage.setItem(recentKey, JSON.stringify(next)); } catch { /* storage unavailable */ }
    }
    const slug = scopeToSlug(s, overview);
    const r: Route = route.page === 'mail'
      ? { ...route, scope: slug, ...(route.folder === 'folder' ? { folder: 'inbox', arg: undefined } : {}) }
      : { page: 'mail', scope: slug, folder: 'inbox' };
    goToMailList(r);
  };

  // close on outside click
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener('mousedown', onDown);
    const frame = requestAnimationFrame(() => inputRef.current?.focus());
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('mousedown', onDown);
    };
  }, [open]);

  useEffect(() => { setHi(-1); }, [open]);

  // Handle two-key jumps before the message list sees the second keystroke.
  useEffect(() => {
    let gAt = 0;
    const folders: Record<string, string> = { i: 'inbox', s: 'starred', b: 'snoozed', t: 'sent', d: 'drafts' };
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen('keyboard'); return; }
      const t = e.target as HTMLElement;
      if (!useSession.getState().settings.shortcuts || t.closest('input, textarea, select, [contenteditable], [role="dialog"]')
        || document.querySelector('[role="dialog"]') || e.ctrlKey || e.metaKey || e.altKey || e.repeat) { gAt = 0; return; }
      if (e.key === 'g') { gAt = Date.now(); return; }
      if (Date.now() - gAt > 1200) return;
      gAt = 0;
      const { overview: ov, scope: currentScope } = useMail.getState();
      const folder = folders[e.key];
      if (folder && (folder !== 'snoozed' || !viewing)) {
        e.preventDefault();
        goToMailList({ page: 'mail', scope: scopeToSlug(currentScope, ov), folder });
        return;
      }
      const categoryKey = ({ w: 'work', p: 'personal', x: 'disposable' } as Record<string, string>)[e.key];
      const category = ov?.categories.find((c) => c.key === categoryKey);
      if (e.key !== 'u' && !category) return;
      e.preventDefault();
      pick(category ? `category:${category.id}` : 'unified');
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  const onListKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
      buttonRef.current?.focus();
      return;
    }
    if (e.target !== inputRef.current || !options.length) return;
    if (['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp'].includes(e.key)) {
      e.preventDefault();
      const delta = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[e.key] ?? 0;
      const current = options.indexOf(hi);
      const index = options[current < 0 ? (delta < 0 ? options.length - 1 : 0) : Math.min(options.length - 1, Math.max(0, current + delta))];
      setHi(index);
      virtual.scrollToIndex(index);
    } else if (e.key === 'Enter') {
      const item = items[hi] ?? items[options[0]];
      if (item && 'row' in item) { e.preventDefault(); pick(item.row.scope); }
    }
  };

  const rowEl = (r: Row, i: number) => (
    <button id={`${listId}-${i}`} className={`switch-row ${r.scope === scope ? 'current' : ''} ${i === hi ? 'hi' : ''}`}
      onMouseEnter={() => setHi(i)} onClick={() => pick(r.scope)} role="option" aria-selected={r.scope === scope} tabIndex={-1}>
      {r.kind === 'category'
        ? <span className="switch-icon" style={{ color: r.color }}><CategoryGlyph icon={r.icon ?? 'folder'} size={17} /></span>
        : <span className="acct-dot" style={{ background: r.color }} />}
      <span className="switch-text">
        <span className="switch-name" title={r.name}>{r.name}</span>
        {r.sub && r.sub !== r.name && <span className="switch-sub" title={r.sub}>{r.sub}</span>}
      </span>
      {r.unread > 0 && <span className="switch-count">{r.unread}</span>}
    </button>
  );

  const visible = virtual.getVirtualItems();
  return (
    <div className="scope-switcher" ref={ref}>
      <button ref={buttonRef} className="scope-btn" onClick={(e) => setOpen(open ? false : e.detail === 0 ? 'keyboard' : 'pointer')} aria-haspopup="listbox" aria-expanded={!!open} title="Switch mailbox (Ctrl+Shift+K)">
        {scope === 'unified' || scope.startsWith('category:')
          ? <CategoryGlyph icon={current.icon ?? 'folder'} color="#fff" size={19} />
          : <span className="acct-dot" style={{ background: current.color }} />}
        <span className="scope-name">{current.name}</span>
        {current.unread > 0 && <span className="switch-count">{current.unread}</span>}
        <CaretDownIcon size={13} />
      </button>
      {dot}
      {open && (
        <>
          <div className="sheet-scrim" onClick={() => setOpen(false)} />
          <div className="dropdown switcher-pop" data-open-input={open} onKeyDown={onListKey}>
            <input ref={inputRef} type="search" name="seamless-mailbox-filter" role="combobox" {...NO_AUTOFILL}
              className="text-input switch-filter" placeholder="Search name, email or category" value={filter}
              onChange={(e) => { setFilter(e.target.value); setHi(-1); if (scrollRef.current) scrollRef.current.scrollTop = 0; }}
              aria-label="Filter mailboxes" aria-autocomplete="list" aria-expanded={!!open} aria-controls={listId}
              aria-activedescendant={visible.some((item) => item.index === hi) ? `${listId}-${hi}` : undefined} />
            {filter.trim() && <span className="switch-results" aria-live="polite">{options.length === 1 ? '1 result' : `${options.length} results`}</span>}
            <div className="switch-scroll" ref={scrollRef} id={listId} role="listbox" aria-label="Mailboxes">
              <div className="switch-options" style={{ height: virtual.getTotalSize() }}>
                {visible.map(({ index, start, size }) => {
                  const item = items[index];
                  return <div key={index} className="switch-option" style={{ height: size, transform: `translateY(${start}px)` }}>
                    {'heading' in item ? <div className="switch-head" aria-hidden="true">{item.heading}</div> : rowEl(item.row, index)}
                  </div>;
                })}
              </div>
              {items.length === 0 && <div className="menu-empty">No mailboxes match “{filter}”</div>}
            </div>
            {!viewing && <button className="switch-foot" onClick={() => { setOpen(false); navigate({ page: 'settings', tab: 'mailboxes', section: 'disposable' }); }}>
              <TimerIcon size={15} /> Disposable addresses… + New address
            </button>}
            <button className="switch-foot" onClick={() => { setOpen(false); navigate({ page: 'settings', tab: 'mailboxes' }); }}>
              <SettingsIcon size={15} /> {viewing ? 'Manage IMAP backups…' : 'Manage mailboxes…'}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
