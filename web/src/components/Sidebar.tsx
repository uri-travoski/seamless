/**
 * Sidebar (T1 F-10):
 *   [Compose]
 *   Inbox · (Review when there is something to decide) · Starred · Drafts · Scheduled · Sent
 *   Templates · Spam · Bin · More ▸ (Archive and anything moved there in Settings → Labels)
 *   ── Labels A–Z (nested, hidden ones left out) [+ New label]
 *   ── Folders (only when the scope is a single mailbox)
 */
import { useEffect, useMemo, useState } from 'react';
import type { ComponentType } from 'react';
import type { ApiLabel } from '@seamless/shared';
import { goToMailList, useMail, scopeToSlug } from '../state/mail.ts';
import { useCompose } from '../state/compose.ts';
import { useSession, normaliseSidebar, SIDEBAR_FOLDERS } from '../state/session.ts';
import { useRouter, FOLDER_ROLE, FOLDER_TITLE } from '../router.ts';
import {
  InboxIcon, DraftsIcon, SentIcon, ScheduledIcon, ArchiveSidebarIcon, ArchiveToolbarIcon, JunkIcon, TrashIcon, FolderIcon, ComposeIcon,
  CaretDownIcon, CaretRightIcon, StarIcon, ReviewIcon, TemplateIcon, MailLogo, SidebarCollapseIcon, TagIcon, SnoozeIcon, ReadLaterIcon, WaitingIcon,
} from '../icons.tsx';
import { IconContext } from '@phosphor-icons/react';
import { api } from '../api/client.ts';
import { toast } from '../toast.ts';
import { useViews } from '../state/views.ts';
import { ViewGlyph } from './viewIcons.tsx';
import { ArrowDown, ArrowUp, Paperclip, Newspaper, ChatCircle, PencilSimple, PushPin, SlidersHorizontal } from '@phosphor-icons/react';
import LabelColorPicker from './LabelColorPicker.tsx';
import './Inbox.css';

/** Sidebar spam icon: the filled octagon (the top bar uses the outline). */
const SpamFolderIcon = (p: { className?: string }) => <JunkIcon className={p.className} />;

const FOLDER_ICON: Record<string, ComponentType<{ className?: string }>> = {
  inbox: InboxIcon, starred: StarIcon, drafts: DraftsIcon, scheduled: ScheduledIcon, sent: SentIcon,
  templates: TemplateIcon, spam: SpamFolderIcon, bin: TrashIcon, archive: ArchiveSidebarIcon, review: ReviewIcon,
  snoozed: SnoozeIcon, readlater: ReadLaterIcon, waiting: WaitingIcon,
};

interface LabelNode { label: ApiLabel; children: LabelNode[] }

/** Tree of labels in the chosen order; hidden ones (and "only if unread" with none) dropped. */
export function labelTree(labels: ApiLabel[], sort: 'az' | 'manual' | 'count', forSidebar: boolean): LabelNode[] {
  const visible = forSidebar
    ? labels.filter((l) => l.sidebarVisibility !== 'hidden' && !(l.sidebarVisibility === 'unread' && !(l.unread ?? 0)))
    : labels;
  const ids = new Set(visible.map((l) => l.id));
  const cmp = (a: ApiLabel, b: ApiLabel) =>
    sort === 'manual' ? (a.sort ?? 0) - (b.sort ?? 0) || a.name.localeCompare(b.name)
      : sort === 'count' ? (b.total ?? 0) - (a.total ?? 0) || a.name.localeCompare(b.name)
        : a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true });
  const build = (parent: number | null): LabelNode[] => visible
    .filter((l) => (l.parentId && ids.has(l.parentId) ? l.parentId : null) === parent)
    .sort(cmp)
    .map((label) => ({ label, children: build(label.id) }));
  return build(null);
}

export default function Sidebar({ open, onNavigate, onAddLabel }: { open: boolean; onNavigate: () => void; onAddLabel: () => void }) {
  const mailboxes = useMail((s) => s.mailboxes);
  const labels = useMail((s) => s.labels);
  const reviewCount = useMail((s) => s.reviewCount);
  const scope = useMail((s) => s.scope);
  const overview = useMail((s) => s.overview);
  const route = useRouter((s) => s.route);
  const openBlank = useCompose((s) => s.openBlank);
  const viewingMode = useSession((s) => s.mode === 'viewing');
  const settings = useSession((s) => s.settings);
  const saveSettings = useSession((s) => s.saveSettings);
  const [organizing, setOrganizing] = useState(false);
  const favorites = settings.inboxFavorites ?? [];
  const sectionOpen = (id: string, fallback = true) => settings.inboxSections?.[id] ?? fallback;
  const flipSection = (id: string, fallback = true) => saveSettings({
    inboxSections: { ...settings.inboxSections, [id]: !sectionOpen(id, fallback) },
  });
  const moreOpen = sectionOpen('more', false);
  const sectionToggle = (id: string, title: string, fallback = true) => (
    <button className="side-section-toggle" title={title} aria-expanded={sectionOpen(id, fallback)} onClick={() => flipSection(id, fallback)}>
      {sectionOpen(id, fallback) ? <CaretDownIcon size={12} /> : <CaretRightIcon size={12} />}
      <span className="name">{title}</span>
    </button>
  );
  const toggleFavorite = (id: string) => saveSettings({
    inboxFavorites: favorites.includes(id) ? favorites.filter((entry) => entry !== id) : [...favorites, id],
  });
  const moveFavorite = (id: string, step: number) => {
    const ordered = [...favorites];
    const index = ordered.indexOf(id);
    const to = index + step;
    if (index < 0 || to < 0 || to >= ordered.length) return;
    ordered.splice(index, 1);
    ordered.splice(to, 0, id);
    saveSettings({ inboxFavorites: ordered });
  };
  const favoriteControl = (id: string, name: string) => organizing && (
    <button className="icon-btn" aria-label={`${favorites.includes(id) ? 'Remove from' : 'Add to'} favourites: ${name}`} aria-pressed={favorites.includes(id)}
      title={favorites.includes(id) ? 'Remove from favourites' : 'Add to favourites'} onClick={() => toggleFavorite(id)}>
      <PushPin size={15} weight={favorites.includes(id) ? 'fill' : 'regular'} />
    </button>
  );
  const [collapsedLabels, setCollapsedLabels] = useState<Set<number>>(new Set());
  const [labelGroupChoices, setLabelGroupChoices] = useState(new Map<string, boolean>());

  const saved = normaliseSidebar(settings.sidebar);
  // folders added after the user saved their layout (Snoozed, Waiting for reply) show up under "More"
  const sidebar = { order: saved.order, more: [...saved.more, ...SIDEBAR_FOLDERS.filter((f) => !saved.order.includes(f) && !saved.more.includes(f))] };
  const slug = scopeToSlug(scope, overview);
  const unifiedByRole = new Map(mailboxes.filter((m) => m.accountId === null).map((m) => [m.role, m]));
  const singleAccount = scope.startsWith('account:') ? Number(scope.slice(8)) : null;
  const ownFolders = singleAccount ? mailboxes.filter((m) => m.accountId === singleAccount && !m.role) : [];
  const tree = useMemo(() => labelTree(labels, settings.labelSort ?? 'az', true), [labels, settings.labelSort]);
  const labelGroups = useMemo(() => {
    const groups = new Map<string, LabelNode[]>();
    const namedParents = new Set(tree.filter((node) => !node.label.name.includes('/')).map((node) => node.label.name));
    for (const node of tree) {
      const slash = node.label.name.indexOf('/');
      if (slash <= 0 || slash === node.label.name.length - 1 || node.children.length) continue;
      const prefix = node.label.name.slice(0, slash);
      if (namedParents.has(prefix)) continue;
      const members = groups.get(prefix) ?? [];
      members.push(node);
      groups.set(prefix, members);
    }
    return groups;
  }, [tree]);

  const go = (folder: string, arg?: string) => { goToMailList({ page: 'mail', scope: slug, folder, arg }); onNavigate(); };
  const isActive = (folder: string, arg?: string) =>
    route.page === 'mail' && route.folder === folder && (arg === undefined || route.arg === arg);


  const views = useViews((st) => st.views);
  const counts = useViews((st) => st.counts);
  useEffect(() => { void useViews.getState().load(); }, [overview]);
  const builtIns = [
    { name: 'Attachments', query: 'has:attachment', icon: Paperclip },
    ...(!viewingMode ? [{ name: 'Newsletters', query: 'is:newsletter', icon: Newspaper }] : []),
    ...(!viewingMode && settings.inboxNeedsReply ? [{ name: 'Needs reply', query: 'is:needs-reply', icon: ChatCircle }] : []),
  ];
  const smartViews = views.filter((v) => !builtIns.some((builtIn) => builtIn.query === v.query && v.scope === scope)
    && !(v.query === 'is:waiting' && v.scope === scope));
  const openView = (v: { query: string; scope: string }) => { goToMailList({ page: 'mail', scope: scopeToSlug(v.scope, overview), folder: 'search', q: v.query }); onNavigate(); };
  const viewActive = (v: { query: string; scope: string }) =>
    route.page === 'mail' && route.folder === 'search' && route.q === v.query && route.scope === scopeToSlug(v.scope, overview);

  const showFolder = (folder: string) => !viewingMode || !['templates', 'scheduled', 'review', 'assigned', 'unassigned', 'waiting', 'snoozed', 'readlater', 'leads'].includes(folder);
  const folderVisible = (folder: string) => {
    if (!showFolder(folder)) return false;
    if (organizing || !settings.inboxHideEmptyFolders || favorites.includes(folder) || isActive(folder)
      || !['scheduled', 'spam', 'bin', 'archive'].includes(folder)) return true;
    const mailbox = unifiedByRole.get(FOLDER_ROLE[folder] as any);
    return !mailbox || mailbox.totalEmails > 0;
  };
  const extraFolders = sidebar.more.filter(folderVisible);
  const accountItems = [
    ...(overview?.mailboxes ?? []).map((mailbox) => ({ id: `mb-${mailbox.id}`, name: mailbox.name || mailbox.email, unread: mailbox.unread })),
    ...(overview?.shared ?? []).map((mailbox) => ({ id: `sh-${mailbox.id}`, name: mailbox.name || mailbox.email, unread: mailbox.unread })),
  ];
  const accountItem = (account: typeof accountItems[number]) => (
    <button className={`side-item ${slug === account.id ? 'active' : ''}`} title={account.name} onClick={() => {
      goToMailList({ page: 'mail', scope: account.id, folder: 'inbox' });
      onNavigate();
    }}>
      <InboxIcon className="glyph" /><span className="name">{account.name}</span>
      {!!account.unread && <span className="count muted">{account.unread}</span>}
    </button>
  );
  const folderItem = (folder: string, nested = false) => {
    const Icon = settings.theme === 'ansa' && folder === 'archive' ? ArchiveToolbarIcon : FOLDER_ICON[folder] ?? FolderIcon;
    const role = FOLDER_ROLE[folder];
    const mb = role ? unifiedByRole.get(role as any) : undefined;
    const title = FOLDER_TITLE[folder] ?? folder;
    let count: React.ReactNode = null;
    if (folder === 'inbox' && mb && mb.unreadEmails > 0) count = <span className="count">{mb.unreadEmails}</span>;
    if ((folder === 'drafts' || folder === 'scheduled') && mb && mb.totalEmails > 0) count = <span className="count muted">{mb.totalEmails}</span>;
    if (folder === 'spam' && mb && mb.unreadEmails > 0) count = <span className="count muted">{mb.unreadEmails}</span>;
    if (folder === 'review') count = <span className="count">{reviewCount}</span>;
    return (
      <button key={folder} className={`side-item ${nested ? 'sub' : ''} ${isActive(folder) ? 'active' : ''}`} onClick={() => go(folder)} title={title}>
        <Icon className="glyph" />
        <span className="name">{title}</span>
        {count}
      </button>
    );
  };

  // drag & drop nesting (one level): drop a label on another top-level label to nest it, or on the LABELS heading to move it back to top level
  const [dragId, setDragId] = useState<number | null>(null);
  const [overId, setOverId] = useState<number | 'top' | null>(null);
  const refreshLabels = useMail((st) => st.refreshLabels);
  const dragLabel = dragId ? labels.find((x) => x.id === dragId) : undefined;
  const canDropOn = (target: ApiLabel): boolean => !!dragLabel && dragLabel.id !== target.id && !target.parentId
    && dragLabel.parentId !== target.id && !labels.some((x) => x.parentId === dragLabel.id);
  const canDropTop = !!dragLabel && !!dragLabel.parentId;
  const nestLabel = async (id: number, parentId: number | null) => {
    setDragId(null); setOverId(null);
    try { await api.put(`/api/labels/${id}`, { parentId }); await refreshLabels(); }
    catch (e: any) { toast(e?.message ?? 'Could not move the label', 'error'); }
  };

  const labelNode = (n: LabelNode, depth: number, displayName = n.label.name): React.ReactNode => {
    const l = n.label;
    const collapsed = collapsedLabels.has(l.id);
    const active = isActive('label', String(l.id));
    const count = active ? l.unread ?? 0 : l.total ?? 0;
    return (
      <div key={l.id}>
        <div className={`side-item label-item ${active ? 'active' : ''} ${dragId === l.id ? 'dragging' : ''} ${overId === l.id ? 'drop-ok' : ''}`} style={{ paddingLeft: depth * 14 }}
          draggable
          onDragStart={(e) => { setDragId(l.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(l.id)); }}
          onDragEnd={() => { setDragId(null); setOverId(null); }}
          onDragOver={(e) => { if (canDropOn(l)) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (overId !== l.id) setOverId(l.id); } }}
          onDragLeave={() => { if (overId === l.id) setOverId(null); }}
          onDrop={(e) => { if (canDropOn(l) && dragId) { e.preventDefault(); const s2 = new Set(collapsedLabels); s2.delete(l.id); setCollapsedLabels(s2); void nestLabel(dragId, l.id); } }}>
          {n.children.length > 0 ? (
            <button className="label-caret" aria-label={`${collapsed ? 'Expand' : 'Collapse'} ${l.name}`} aria-expanded={!collapsed}
              onClick={() => { const s = new Set(collapsedLabels); if (collapsed) s.delete(l.id); else s.add(l.id); setCollapsedLabels(s); }}>
              {collapsed ? <CaretRightIcon size={11} /> : <CaretDownIcon size={11} />}
            </button>
          ) : <span className="label-caret" />}
          <LabelColorPicker label={l} dotSize={8.91} stop />
          <button className="label-name-btn" onClick={() => go('label', String(l.id))} title={l.name}>
            <span className="name">{displayName}</span>
            {count > 0 && (
              <span className="count muted" title={`${l.total ?? 0} messages · ${l.unread ?? 0} unread`}>{count.toLocaleString()}</span>
            )}
          </button>
        </div>
        {!collapsed && n.children.map((c) => labelNode(c, depth + 1))}
      </div>
    );
  };

  const renderLabel = (node: LabelNode) => {
    const prefix = node.label.name.split('/')[0];
    const members = labelGroups.get(prefix);
    if (!members || members.length < 2 || !members.includes(node)) return labelNode(node, 0);
    if (members[0] !== node) return null;
    const selectedInGroup = members.some((member) => isActive('label', String(member.label.id)));
    const open = labelGroupChoices.get(prefix) ?? selectedInGroup;
    return (
      <div key={`path:${prefix}`}>
        <button className={`side-item label-path-group${selectedInGroup ? ' active' : ''}`}
          aria-expanded={open} title={`${prefix} · ${members.length} labels`}
          onClick={() => setLabelGroupChoices((current) => new Map(current).set(prefix, !open))}>
          {open ? <CaretDownIcon size={12} /> : <CaretRightIcon size={12} />}
          <span className="name">{prefix}</span>
          <span className="count muted">{members.length}</span>
        </button>
        {open && members.map((member) => labelNode(member, 1, member.label.name.slice(prefix.length + 1)))}
      </div>
    );
  };

  // space used by what the switcher is showing (mailbox / category / everything)
  const [usage, setUsage] = useState<{ bytes: number; messages: number } | null>(null);
  useEffect(() => {
    let alive = true;
    api.get<{ bytes: number; messages: number }>(`/api/storage/usage?scope=${encodeURIComponent(scope)}`)
      .then((u) => { if (alive) setUsage(u); }).catch(() => {});
    return () => { alive = false; };
  }, [scope, overview]);   // overview refreshes after every sync/state change
  const [quota, setQuota] = useState<{ usedBytes: number; quotaBytes: number | null; percent: number | null } | null>(null);
  useEffect(() => {
    let current = true;
    void api.get<typeof quota>('/api/usage/mine').then((value) => { if (current) setQuota(value); }).catch(() => {});
    return () => { current = false; };
  }, [overview]);
  const sizeLabel = usage ? `${formatBytes(usage.bytes)} stored` : '';
  const sizeTitle = (() => {
    if (!usage) return '';
    const mb = scope.startsWith('account:') ? overview?.mailboxes.find((m) => `account:${m.id}` === scope) : null;
    return `${mb ? `${mb.name || mb.email}: ` : ''}${usage.messages.toLocaleString()} messages, ${formatBytes(usage.bytes)} stored`;
  })();

  return (
    <IconContext.Provider value={{ weight: ['simply', 'ansa'].includes(settings.theme) ? 'regular' : 'fill', size: 18 }}>
    <nav className={`sidebar ${open ? 'open' : ''} ${settings.sidebarCollapsed ? 'collapsed' : ''}`} aria-label="Folders">
      <div className="side-brand mobile-only"><MailLogo size="1.4em" /><span className="app-name">{settings.appName || 'Seamless'}</span></div>
      {!viewingMode && <div className="compose-actions">
        <button className="btn primary compose-btn" onClick={(e) => void openBlank(e.detail > 0)} title="Compose (c)"><ComposeIcon /> <span className="compose-label">Compose</span></button>
      </div>}

      <div className="side-sections">
        {(favorites.length > 0 || organizing) && <div className="side-section">
          {sectionToggle('favorites', 'Favourites')}
          {(sectionOpen('favorites') || settings.sidebarCollapsed) && favorites.map((id, index) => {
            const account = accountItems.find((item) => item.id === id);
            if (!account && !SIDEBAR_FOLDERS.includes(id)) return null;
            const title = account?.name ?? FOLDER_TITLE[id] ?? id;
            return <div className="side-config-row" key={id}>
              {account ? accountItem(account) : folderItem(id)}
              {organizing && <>
                <button className="icon-btn" title="Move up" aria-label={`Move ${title} up`} disabled={index === 0} onClick={() => moveFavorite(id, -1)}><ArrowUp size={15} /></button>
                <button className="icon-btn" title="Move down" aria-label={`Move ${title} down`} disabled={index === favorites.length - 1} onClick={() => moveFavorite(id, 1)}><ArrowDown size={15} /></button>
                {favoriteControl(id, title)}
              </>}
            </div>;
          })}
        </div>}
        <div className="side-section">
          <div className="side-header inbox-side-header">
            {sectionToggle('mailboxes', 'Mailboxes')}
            <button className="icon-btn" title="Organise sidebar" aria-label="Organise sidebar" aria-pressed={organizing} onClick={() => setOrganizing((current) => !current)}><SlidersHorizontal size={15} /></button>
          </div>
          {organizing && <label className="hide-empty-folders"><input type="checkbox" checked={settings.inboxHideEmptyFolders ?? false}
            onChange={(event) => saveSettings({ inboxHideEmptyFolders: event.target.checked })} /> Hide empty folders</label>}
          {organizing && !viewingMode && <label className="hide-empty-folders"><input type="checkbox" checked={settings.inboxNeedsReply ?? false}
            onChange={(event) => saveSettings({ inboxNeedsReply: event.target.checked })} /> Show AI Needs reply</label>}
          {(sectionOpen('mailboxes') || settings.sidebarCollapsed) && <>
          {sidebar.order.filter(folderVisible).map((folder) => (
            <div key={folder}>
              <div className="side-config-row">{folderItem(folder)}{favoriteControl(folder, FOLDER_TITLE[folder] ?? folder)}</div>
              {!viewingMode && folder === 'inbox' && (reviewCount > 0 || isActive('review')) && folderItem('review', true)}
            </div>
          ))}
          {extraFolders.length > 0 && (
            <>
              <button className="side-item more-toggle" onClick={() => flipSection('more', false)} aria-expanded={moreOpen} title="More folders">
                {moreOpen ? <CaretDownIcon className="glyph" size={14} /> : <CaretRightIcon className="glyph" size={14} />}
                <span className="name">{moreOpen ? 'Less' : 'More'}</span>
              </button>
              {(moreOpen || organizing || extraFolders.some((f) => isActive(f))) && extraFolders.map((f) => (
                <div className="side-config-row" key={f}>{folderItem(f, true)}{favoriteControl(f, FOLDER_TITLE[f] ?? f)}</div>
              ))}
            </>
          )}
          {accountItems.length > 0 && <div className="mailbox-account-list">
            {sectionToggle('accounts', 'Accounts', false)}
            {(sectionOpen('accounts', false) || organizing) && accountItems.map((account) => <div className="side-config-row" key={account.id}>
              {accountItem(account)}{favoriteControl(account.id, account.name)}
            </div>)}
          </div>}
          </>}
        </div>

        <div className="side-section">
          <div className="side-header inbox-side-header">
            {sectionToggle('smart', 'Smart views')}
            {!viewingMode && <button className="icon-btn side-add" title="New smart view" aria-label="New smart view"
              onClick={() => useViews.getState().openSave('', scope)}>+</button>}
          </div>
          {(sectionOpen('smart') || settings.sidebarCollapsed) && <>
            {!viewingMode && <>{folderItem('waiting')}{folderItem('readlater')}</>}
            {builtIns.map(({ name, query, icon: Icon }) => (
              <button className={`side-item ${viewActive({ query, scope }) ? 'active' : ''}`} key={query}
                title={name} onClick={() => openView({ query, scope })}><Icon className="glyph" /><span className="name">{name}</span></button>
            ))}
            {smartViews.map((view) => <div className="side-config-row" key={view.id}>
              <button className={`side-item ${viewActive(view) ? 'active' : ''}`} title={view.name} onClick={() => openView(view)}>
                <ViewGlyph icon={view.icon} className="glyph" /><span className="name">{view.name}</span>
                {view.showCount && !!counts[String(view.id)] && <span className="count muted">{counts[String(view.id)]}</span>}
              </button>
              {!viewingMode && !settings.sidebarCollapsed && <button className="icon-btn smart-edit" title={`Edit ${view.name}`} aria-label={`Edit ${view.name}`}
                onClick={() => useViews.getState().openEdit(view)}><PencilSimple size={14} /></button>}
            </div>)}
          </>}
        </div>

        <div className={`side-section labels-section ${overId === 'top' ? 'drop-top' : ''}`}
          onDragOver={(e) => { if (canDropTop) { e.preventDefault(); if (overId !== 'top') setOverId('top'); } }}
          onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOverId((v) => (v === 'top' ? null : v)); }}
          onDrop={(e) => { if (canDropTop && dragId) { e.preventDefault(); void nestLabel(dragId, null); } }}>
          <div className="side-header inbox-side-header">
            {sectionToggle('labels', 'Labels')}
            <button className="icon-btn side-add" title="New label" aria-label="New label" onClick={onAddLabel}>+</button>
          </div>
          {sectionOpen('labels') && !settings.sidebarCollapsed && tree.map(renderLabel)}
          {settings.sidebarCollapsed && labels.filter((label) => label.sidebarVisibility !== 'hidden'
            && (label.sidebarVisibility !== 'unread' || label.unread)).map((label) => (
            <button key={label.id} className={`side-item ${isActive('label', String(label.id)) ? 'active' : ''}`}
              title={label.name} aria-label={label.name} onClick={() => go('label', String(label.id))}>
              <span style={{ color: label.color }}><TagIcon className="glyph" /></span>
            </button>
          ))}
          {sectionOpen('labels') && labels.length === 0 && <button className="side-item side-hint" onClick={onAddLabel}><span className="name">+ New label</span></button>}
        </div>

        {ownFolders.length > 0 && (
          <div className="side-section">
            <div className="side-header inbox-side-header">{sectionToggle('folders', 'Folders')}</div>
            {(sectionOpen('folders') || settings.sidebarCollapsed) && ownFolders.filter((mb) => organizing || !settings.inboxHideEmptyFolders || mb.totalEmails > 0 || isActive('folder', mb.id.slice(3))).map((mb) => (
              <button key={mb.id} className={`side-item ${isActive('folder', mb.id.slice(3)) ? 'active' : ''}`} title={mb.name} onClick={() => go('folder', mb.id.slice(3))}>
                <FolderIcon className="glyph" />
                <span className="name">{mb.name}</span>
                {mb.unreadEmails > 0 && <span className="count muted">{mb.unreadEmails}</span>}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="side-foot">
        <div className="side-size" title={quota?.quotaBytes ? 'Storage for your own mailboxes' : sizeTitle}>
          {quota?.quotaBytes ? <>
            <progress className="side-storage-progress" aria-label="Mailbox storage used" max={quota.quotaBytes} value={Math.min(quota.usedBytes, quota.quotaBytes)} />
            <span>{formatBytes(quota.usedBytes)} of {formatBytes(quota.quotaBytes)} used</span>
          </> : sizeLabel}
        </div>
        <button className="icon-btn desktop-only" title={settings.sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-label={settings.sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          onClick={() => saveSettings({ sidebarCollapsed: !settings.sidebarCollapsed })}><SidebarCollapseIcon size={17} weight="regular" /></button>
      </div>
    </nav>
    </IconContext.Provider>
  );
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = n / 1024, i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${v >= 100 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}
