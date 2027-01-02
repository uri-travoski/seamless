/** One scrolling row above the message list: quick filters (All / Unread / Attachments), smart views, then Leads. */
import { searchTokens } from './header/AdvancedSearch.tsx';
import { CaretDown, Paperclip, SquaresFour } from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';
import { useMail, scopeToSlug, type View } from '../state/mail.ts';
import { useSession } from '../state/session.ts';
import { useViews } from '../state/views.ts';
import { useRouter, navigate } from '../router.ts';
import { api } from '../api/client.ts';
import { ViewGlyph } from './viewIcons.tsx';
import { ChatCircle, BookmarkSimple, EnvelopeSimple, Hourglass, PencilSimple, UserPlus } from '@phosphor-icons/react';

export default function QuickStrip({ view, unread, children }: { view: View; unread: number; children: React.ReactNode }) {
  const [panel, setPanel] = useState<'views' | 'filters'>();
  const root = useRef<HTMLDivElement>(null);
  const showNeedsReply = useSession((s) => s.settings.inboxNeedsReply);
  const viewing = useSession((s) => s.mode === 'viewing');
  const route = useRouter((s) => s.route);
  const scope = useMail((s) => s.scope);
  const overview = useMail((s) => s.overview);
  const views = useViews((s) => s.views);
  const counts = useViews((s) => s.counts);
  const destinations = [...views.filter(v => v.pinned), ...views.filter(v => !v.pinned)];
  const currentSlug = scopeToSlug(scope, overview);
  const builtIns = [
    { name: 'Waiting for reply', folder: 'waiting', query: 'is:waiting', icon: Hourglass },
    { name: 'Read later', folder: 'readlater', query: '', icon: BookmarkSimple },
    { name: 'Newsletters', folder: 'search', query: 'is:newsletter', icon: EnvelopeSimple },
    ...(showNeedsReply ? [{ name: 'Needs reply', folder: 'search', query: 'is:needs-reply', icon: ChatCircle }] : []),
  ].filter(({ query }) => !query || !destinations.some((view) => view.query === query && view.scope === scope));
  const [newLeads, setNewLeads] = useState(0);
  useEffect(() => { void useViews.getState().load(); }, [overview]);
  useEffect(() => { if (!viewing) void api.get<{ total: number }>('/api/leads?status=new&limit=1').then((r) => setNewLeads(r.total)).catch(() => {}); }, [overview, viewing]);

  useEffect(() => setPanel(undefined), [route]);
  useEffect(() => {
    if (!panel) return;
    const outside = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setPanel(undefined); };
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') setPanel(undefined); };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); };
  }, [panel]);
  const tokens = searchTokens(route.page === 'mail' ? route.q ?? '' : '');
  const choices = [['is:starred', 'Starred'], ['has:note', 'Has private note'], ['has:attachment', 'Has attachment']];
  const period = tokens.find(t => /^newer_than:/.test(t));
  const extra = tokens.filter(t => t === period || choices.some(([k]) => t === k));
  const apply = (next: string[]) => {
    if (route.page !== 'mail') return;
    navigate({ ...route, q: next.join(' ') || undefined });
    setPanel(undefined);
  };
  const open = (v: { query: string; scope: string }) => navigate({ page: 'mail', scope: scopeToSlug(v.scope, overview), folder: 'search', q: v.query });
  const active = (v: { query: string; scope: string }) =>
    route.page === 'mail' && route.folder === 'search' && route.q === v.query && route.scope === scopeToSlug(v.scope, overview);

  return (
    <div ref={root} className="quick-strip inbox-quick-strip" role="group" aria-label="Quick filters and smart views">
      {children}
      {([[undefined, 'All'], ['unread', 'Unread'], ['attach', 'Attachments']] as const).map(([q, name]) => (
        <button key={name} className={`quick-pill ${view.quick === q ? 'on' : ''}`}
          aria-label={name} aria-pressed={view.quick === q} onClick={() => { if (route.page === 'mail') navigate({ ...route, quick: q }); }}>{q === 'attach' && <Paperclip size={16} />}<span className={q === 'attach' ? 'attachment-word' : undefined}>{name}</span>{q === 'unread' && unread > 0 ? ` (${unread})` : ''}</button>
      ))}
      <button className="quick-pill" aria-expanded={panel === 'filters'} onClick={() => setPanel(panel === 'filters' ? undefined : 'filters')}>
        <span className="filter-word">More </span>filters {extra.length || ''}<CaretDown size={13} />
      </button>
      <button className="quick-pill views-button" aria-label="Views" aria-expanded={panel === 'views'} onClick={() => setPanel(panel === 'views' ? undefined : 'views')}><SquaresFour size={17}/> <span>Views</span></button>
      {panel === 'filters' && <form className="dropdown quick-pop" onSubmit={e => {
        e.preventDefault();
        const fields = new FormData(e.currentTarget);
        apply([...tokens.filter(t => !extra.includes(t)), ...fields.getAll('filter').map(String).filter(Boolean)]);
      }}>
        <b>More filters</b>
        {choices.map(([key, text]) => <label key={key}><input type="checkbox" name="filter" value={key} defaultChecked={tokens.includes(key) || key === 'has:attachment' && view.quick === 'attach'} disabled={key === 'has:attachment' && view.quick === 'attach'} /> {text}</label>)}
        <label>Received <select className="text-input" name="filter" defaultValue={period ?? ''}>
          <option value="">Any time</option>
          {period && !['newer_than:7d','newer_than:30d','newer_than:90d'].includes(period) && <option value={period}>{period.slice(11)}</option>}
          {[7,30,90].map(days => <option key={days} value={'newer_than:'+days+'d'}>Last {days} days</option>)}
        </select></label>
        <div><button type="button" className="btn ghost" onClick={() => apply(tokens.filter(t => !extra.includes(t)))}>Reset</button> <button className="btn primary">Show messages</button></div>
      </form>}
      {panel === 'views' && <div className="dropdown quick-pop view-pop">
      {destinations.map((v) => (
        <span key={v.id} className={`quick-pill view-pill ${active(v) ? 'on' : ''}`}>
          <button className="view-pill-open" aria-pressed={active(v)} onClick={() => open(v)} title={v.query}>
            <ViewGlyph icon={v.icon} className="glyph" />{v.name}
            {v.showCount && counts[String(v.id)] !== undefined && <span className="pill-count">{counts[String(v.id)]}</span>}
          </button>
          {active(v) && <button className="view-pill-edit" aria-label={`Edit ${v.name}`} title="Edit this view" onClick={() => useViews.getState().openEdit(v)}><PencilSimple size={12} /></button>}
        </span>
      ))}
      {!viewing && builtIns.length > 0 && <>
        <span className="strip-sep" aria-hidden="true" />
        {builtIns.map(({ name, folder, query, icon: Icon }) => {
          const selected = route.page === 'mail' && route.folder === folder && (route.q ?? '') === (folder === 'search' ? query : '');
          return <button key={name} className={`quick-pill ${selected ? 'on' : ''}`} aria-pressed={selected}
            onClick={() => navigate({ page: 'mail', scope: currentSlug, folder, q: folder === 'search' ? query : undefined })}>
            <Icon className="glyph" />{name}
          </button>;
        })}
      </>}
      {!viewing && <><span className="strip-sep" aria-hidden="true" />
      <button className={`quick-pill ${route.page === 'leads' ? 'on' : ''}`} onClick={() => navigate({ page: 'leads', params: {} })} title="Leads captured from web forms" aria-pressed={route.page === 'leads'}>
        <UserPlus size={14} className="glyph" />Leads{newLeads > 0 && <span className="pill-count">{newLeads}</span>}
      </button></>}
      </div>}
    </div>
  );
}
