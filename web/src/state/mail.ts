import { create } from 'zustand';
import type { ApiEmail, ApiLabel, ApiMailbox, EmailQueryFilter, ApiCategoryOverview, ScopeId } from '@seamless/shared';
import { api, fetchMailboxes, queryEmailPage, getEmailsByIds, getThread, emailSet } from '../api/client.ts';
import { navigate, type QuickFilter, type Route } from '../router.ts';
import { useSession } from './session.ts';
import { useNotifs } from './notifications.ts';
import { undoToast, toast } from '../toast.ts';
import { cache } from '../api/cache.ts';

/** An explicit folder or saved-view selection always returns to the list. */
export function goToMailList(route: Extract<Route, { page: 'mail' }>): void {
  const mail = useMail.getState();
  void mail.select(null);
  mail.clearChecked();
  navigate(route);
}

const labelWrites = new Map<string, Promise<void>>();

export function conversationKey(email: ApiEmail): string {
  return `${email.accountId}:${email.threadId}`;
}

export function toggleConversationPin(email: ApiEmail): void {
  const { settings, saveSettings } = useSession.getState();
  const current = settings.inboxPins ?? [];
  const key = conversationKey(email);
  saveSettings({ inboxPins: current.includes(key) ? current.filter((id) => id !== key) : [key, ...current].slice(0, 250) });
  void useMail.getState().refreshCurrent();
}

export const PAGE = 120;
/** Lists longer than this switch from one long scroll to real pages (a browser can't scroll millions of rows). */
export const PAGINATE_AT = 20_000;
/** One bulk action touches at most this many messages (the server caps it too). */
export const BULK_MAX = 20_000;

function mailboxContainsEmail(mailbox: ApiMailbox, email: ApiEmail): boolean {
  if (email.mailboxRoles) {
    return mailbox.role !== null && email.mailboxRoles.includes(mailbox.role)
      && (mailbox.accountId === null || mailbox.accountId === email.accountId);
  }
  return mailbox.id === email.mailboxId || (mailbox.accountId === null && mailbox.role === email.mailboxRole);
}

export interface View {
  kind: 'mailbox' | 'label' | 'search' | 'review' | 'snoozed' | 'waiting' | 'readlater';
  mailboxId?: string;
  labelId?: number;
  query?: string;
  title: string;
  search?: string;
  quick?: QuickFilter;
}

function baseFilter(view: View): EmailQueryFilter {
  const filter = baseFilter0(view);
  if (view.search) filter.text = [view.search, filter.text].filter(Boolean).join(' ');
  if (view.quick === 'unread') filter.notKeyword = '$seen';
  if (view.quick === 'attach') filter.hasAttachment = true;
  return filter;
}
function baseFilter0(view: View): EmailQueryFilter {
  if (view.kind === 'mailbox') return { inMailbox: view.mailboxId };
  if (view.kind === 'label') return { label: view.labelId };
  if (view.kind === 'review') return { needsReview: true };
  if (view.kind === 'snoozed') return { snoozed: true };
  if (view.kind === 'waiting') return { waiting: true };
  if (view.kind === 'readlater') return { readLater: true };
  return { text: view.query ?? '' };
}

/** The list filter for a view inside the current scope (T1 F-07). */
export function viewFilter(view: View, scope: ScopeId = useMail.getState().scope): EmailQueryFilter {
  const f = baseFilter(view);
  return scope && scope !== 'unified' ? { ...f, scope } : f;
}

function listFilter(view: View, scope: ScopeId): EmailQueryFilter {
  const filter = viewFilter(view, scope);
  const pinnedThreads = useSession.getState().settings.inboxPins;
  return !pinnedThreads?.length || view.kind === 'snoozed' || view.kind === 'readlater'
    ? filter : { ...filter, pinnedThreads };
}

function viewKey(view: View, scope: ScopeId = useMail.getState().scope): string {
  return JSON.stringify(listFilter(view, scope));
}

// ---- scope <-> URL slug ----

export function scopeToSlug(scope: ScopeId, overview: ApiCategoryOverview | null): string {
  const m = scope.match(/^(category|account|shared):(\d+)$/);
  if (!m) return 'unified';
  if (m[1] === 'account') return `mb-${m[2]}`;
  if (m[1] === 'shared') return `sh-${m[2]}`;
  return overview?.categories.find((c) => c.id === Number(m[2]))?.key ?? 'unified';
}

export function slugToScope(slug: string, overview: ApiCategoryOverview | null): ScopeId | null {
  if (!slug || slug === 'unified') return 'unified';
  const mb = slug.match(/^mb-(\d+)$/);
  if (mb) return `account:${mb[1]}`;
  const sh = slug.match(/^sh-(\d+)$/);
  if (sh) return `shared:${sh[1]}`;
  const cat = overview?.categories.find((c) => c.key === slug);
  return cat ? `category:${cat.id}` : null;
}

export function scopeName(scope: ScopeId, overview: ApiCategoryOverview | null): string {
  const m = scope.match(/^(category|account|shared):(\d+)$/);
  if (!m) return 'Unified';
  if (m[1] === 'shared') {
    const sh = overview?.shared?.find((x) => x.id === Number(m[2]));
    return sh ? (sh.name || sh.email) : 'Shared mailbox';
  }
  if (m[1] === 'account') {
    const mb = overview?.mailboxes.find((x) => x.id === Number(m[2]));
    return mb ? (mb.name || mb.email) : 'Mailbox';
  }
  return overview?.categories.find((c) => c.id === Number(m[2]))?.name ?? 'Category';
}

interface MailState {
  scope: ScopeId;                   // unified | category:<id> | account:<id>
  overview: ApiCategoryOverview | null;
  allMatching: boolean;             // bulk bar: "select all N matching" (server-side)
  mailboxes: ApiMailbox[];
  labels: ApiLabel[];
  reviewCount: number;
  view: View;
  total: number;
  ids: string[];                    // sparse: ids[i] may be undefined until page loads
  emails: Record<string, ApiEmail>;
  loadedPages: Set<number>;
  loadingPages: Set<number>;
  newMailPending: boolean;
  pageIndex: number;                // paged lists (> PAGINATE_AT): the page on screen; ids then holds ONLY that page
  selectedId: string | null;
  threadIds: string[];
  initialExpandedIds: string[];
  online: boolean;
  checked: Set<string>;             // ids selected via row checkboxes for bulk actions

  boot: () => Promise<void>;
  setScope: (scope: ScopeId) => void;
  /** Apply a route: scope + view together (one fetch, not two). */
  show: (scope: ScopeId, view: View) => void;
  refreshCategories: () => Promise<void>;
  setAllMatching: (on: boolean) => void;
  refreshMailboxes: () => Promise<void>;
  refreshLabels: () => Promise<void>;
  setView: (view: View) => void;
  loadPage: (page: number) => Promise<void>;
  goToPage: (page: number) => Promise<void>;
  refreshCurrent: (options?: { deferNewMail?: boolean; acceptNewMail?: boolean }) => Promise<void>;
  select: (id: string | null, options?: { preferUnread?: boolean }) => Promise<void>;
  patchEmail: (id: string, patch: Partial<ApiEmail>) => void;

  markRead: (id: string, read: boolean) => void;
  toggleStar: (id: string) => void;
  moveTo: (id: string, target: string) => void;
  destroy: (id: string) => void;
  applyLabels: (id: string, labelIds: number[]) => void;

  toggleChecked: (id: string, on?: boolean) => void;
  setAllChecked: (on: boolean) => void;
  clearChecked: () => void;
  bulkMarkRead: (read: boolean) => void;
  bulkMove: (target: string) => void;
  bulkDestroy: () => void;
  bulkAddLabel: (labelId: number) => void;
}

/** Paged lists keep only the page on screen (plus the open message/thread) in memory. */
function pagedEmails(cur: { emails: Record<string, ApiEmail>; selectedId: string | null; threadIds: string[] }, fresh: ApiEmail[]): Record<string, ApiEmail> {
  const out: Record<string, ApiEmail> = {};
  for (const k of [cur.selectedId, ...cur.threadIds]) if (k && cur.emails[k]) out[k] = cur.emails[k]!;
  for (const e of fresh) out[e.id] = e;
  return out;
}

export const useMail = create<MailState>((set, get) => ({
  scope: 'unified',
  overview: null,
  allMatching: false,
  mailboxes: [],
  labels: [],
  reviewCount: 0,
  view: { kind: 'mailbox', mailboxId: 'u:inbox', title: 'Inbox' },
  total: 0,
  ids: [],
  emails: {},
  loadedPages: new Set(),
  pageIndex: 0,
  newMailPending: false,
  loadingPages: new Set(),
  selectedId: null,
  threadIds: [],
  initialExpandedIds: [],
  online: true,
  checked: new Set(),

  boot: async () => {
    // instant paint from cache, then network truth
    const [cachedBoxes, cachedQuery] = await Promise.all([
      cache.getMailboxes(),
      cache.getQuery(viewKey(get().view)),
    ]);
    if (cachedBoxes) set({ mailboxes: cachedBoxes });
    if (cachedQuery) {
      const cachedEmails = await cache.getEmails(cachedQuery.ids);
      const emails: Record<string, ApiEmail> = {};
      for (const e of cachedEmails) if (e) emails[e.id] = e;
      set({ ids: cachedQuery.ids, total: cachedQuery.total, emails, loadedPages: new Set([0]) });
    }
    await Promise.all([get().refreshCategories(), get().refreshMailboxes(), get().refreshLabels(), get().refreshCurrent()]);
  },

  /** Switch Unified ⇄ category ⇄ single mailbox. Same folder, new account set. */
  setScope: (scope) => {
    if (scope === get().scope) return;
    set({ scope });
    void get().refreshMailboxes();
    void get().refreshLabels();
    get().setView({ ...get().view });
  },

  show: (scope, view) => {
    const scopeChanged = scope !== get().scope;
    if (scopeChanged) set({ scope });
    if (scopeChanged || viewKey(view, scope) !== viewKey(get().view, scope)) get().setView(view);
    else if (view.title !== get().view.title) set({ view });
    if (scopeChanged) { void get().refreshMailboxes(); void get().refreshLabels(); }
  },

  refreshCategories: async () => {
    try { set({ overview: await api.get<ApiCategoryOverview>('/api/categories') }); } catch { /* offline */ }
  },

  setAllMatching: (on) => set({ allMatching: on }),

  refreshMailboxes: async () => {
    try {
      const mailboxes = await fetchMailboxes(get().scope);
      set({ mailboxes, online: true });
      void cache.putMailboxes(mailboxes);
      void api.get<{ count: number }>('/api/review/count').then((r) => set({ reviewCount: r.count })).catch(() => {});
      void get().refreshCategories();
    } catch {
      set({ online: false });
    }
  },

  refreshLabels: async () => {
    try {
      const scope = get().scope;
      const labels = await api.get<ApiLabel[]>(`/api/labels${scope !== 'unified' ? `?scope=${encodeURIComponent(scope)}` : ''}`);
      if (get().scope === scope) set({ labels });
    } catch { /* offline */ }
  },

  setView: (view) => {
    set({ view, ids: [], total: 0, newMailPending: false, pageIndex: 0, loadedPages: new Set(), loadingPages: new Set(), selectedId: null, threadIds: [], checked: new Set(), allMatching: false });
    // cached page 0 first for instant switch
    void cache.getQuery(viewKey(view)).then(async (cached) => {
      if (!cached || viewKey(get().view) !== viewKey(view)) return;
      const cachedEmails = await cache.getEmails(cached.ids);
      if (viewKey(get().view) !== viewKey(view) || get().loadedPages.size > 0) return;
      const emails = { ...get().emails };
      for (const e of cachedEmails) if (e) emails[e.id] = e;
      set({ ids: cached.ids, total: cached.total, emails });
    });
    void get().loadPage(0);
  },

  loadPage: async (page) => {
    const state = get();
    if (state.loadedPages.has(page) || state.loadingPages.has(page)) return;
    const view = state.view;
    const key = viewKey(view, state.scope);
    set({ loadingPages: new Set(state.loadingPages).add(page) });
    try {
      const { query, emails } = await queryEmailPage(listFilter(view, state.scope), page * PAGE, PAGE);
      if (viewKey(get().view) !== key || get().newMailPending) return;
      const cur = get();
      if (query.total > PAGINATE_AT) {
        set({ ids: [...query.ids], total: query.total, emails: pagedEmails(cur, emails), online: true, loadedPages: new Set([page]), pageIndex: page });
        if (page === 0) {
          void cache.putQuery(key, { ids: query.ids, total: query.total, state: query.queryState, ts: Date.now() });
          void cache.putEmails(emails);
        }
        return;
      }
      const ids = [...cur.ids];
      ids.length = query.total;
      query.ids.forEach((id, i) => { ids[page * PAGE + i] = id; });
      const emailMap = { ...cur.emails };
      for (const e of emails) emailMap[e.id] = e;
      set({
        ids, total: query.total, emails: emailMap, online: true,
        loadedPages: new Set(cur.loadedPages).add(page),
      });
      if (page === 0) {
        void cache.putQuery(key, { ids: query.ids, total: query.total, state: query.queryState, ts: Date.now() });
        void cache.putEmails(emails);
      }
    } catch {
      set({ online: false });
    } finally {
      if (get().view === view && get().scope === state.scope) {
        const lp = new Set(get().loadingPages);
        lp.delete(page);
        set({ loadingPages: lp });
      }
    }
  },

  goToPage: async (page) => {
    const pages = Math.max(1, Math.ceil(get().total / PAGE));
    const p = Math.min(Math.max(0, Math.floor(page) || 0), pages - 1);
    set({ newMailPending: false, loadedPages: new Set(), selectedId: null, threadIds: [], checked: new Set(), allMatching: false });
    await get().loadPage(p);
  },

  refreshCurrent: async ({ deferNewMail = false, acceptNewMail = false } = {}) => {
    const state = get();
    const view = state.view;
    const key = viewKey(view, state.scope);
    const isInbox = view.kind === 'mailbox' && (view.mailboxId === 'u:inbox' ||
      state.mailboxes.some((mailbox) => mailbox.id === view.mailboxId && mailbox.role === 'inbox'));
    if (acceptNewMail || isInbox) set({ newMailPending: false });
    const latestId = state.ids.reduce((latest, id) => Math.max(latest, Number(id.slice(1)) || 0), 0);
    const pages = state.loadedPages.size > 0 ? [...state.loadedPages] : [0];
    try {
      for (const page of pages.sort((a, b) => a - b)) {
        const { query, emails } = await queryEmailPage(listFilter(view, state.scope), page * PAGE, PAGE);
        if (viewKey(get().view) !== key || get().pageIndex !== state.pageIndex) return;
        const cur = get();
        if (!acceptNewMail && !isInbox && (cur.newMailPending || (deferNewMail && page === 0 && state.loadedPages.has(0) && query.ids.some((id) => Number(id.slice(1)) > latestId)))) {
          const cachedIds = new Set(state.ids.slice(page * PAGE, (page + 1) * PAGE).filter(Boolean));
          const refreshed = emails.filter((email) => cachedIds.has(email.id));
          const fetchedIds = new Set(refreshed.map((email) => email.id));
          const missingIds = [...cachedIds].filter((id) => !fetchedIds.has(id));
          if (missingIds.length) refreshed.push(...await getEmailsByIds(missingIds));
          const latest = get();
          if (viewKey(latest.view) !== key || latest.pageIndex !== state.pageIndex) return;
          const emailMap = { ...latest.emails };
          for (const email of refreshed) emailMap[email.id] = email;
          set({ newMailPending: true, emails: emailMap, online: true });
          continue;
        }
        if (query.total > PAGINATE_AT) {
          set({ ids: [...query.ids], total: query.total, emails: pagedEmails(cur, emails), online: true, loadedPages: new Set([page]), pageIndex: page });
          break;
        }
        const ids = page === pages[0] ? new Array(query.total) : [...cur.ids];
        ids.length = query.total;
        query.ids.forEach((id, i) => { ids[page * PAGE + i] = id; });
        const emailMap = { ...cur.emails };
        for (const e of emails) emailMap[e.id] = e;
        set({ ids, total: query.total, emails: emailMap, online: true, loadedPages: new Set(pages.slice(0, pages.indexOf(page) + 1)) });
        if (page === 0) {
          void cache.putQuery(viewKey(view), { ids: query.ids, total: query.total, state: query.queryState, ts: Date.now() });
          void cache.putEmails(emails);
        }
      }
      await Promise.all([get().refreshMailboxes(), get().refreshLabels()]);
      // refresh open thread + selected email
      const sel = get().selectedId;
      if (sel && get().emails[sel]) {
        const thread = await getThread(get().emails[sel].threadId);
        const threadIds = thread.includes(sel) ? thread : [sel];
        const fresh = await getEmailsByIds(threadIds);
        if (get().selectedId !== sel) return;
        const emailMap = { ...get().emails };
        for (const e of fresh) emailMap[e.id] = e;
        set({ threadIds, emails: emailMap });
      }
    } catch {
      set({ online: false });
    }
  },

  select: async (id, { preferUnread = false } = {}) => {
    if (!id) { set({ selectedId: null, threadIds: [], initialExpandedIds: [] }); return; }
    const email = get().emails[id];
    const wasUnread = !!email && email.keywords.$seen !== true;
    const openingIds = email && (!preferUnread || wasUnread) ? [id] : [];
    set({ selectedId: id, threadIds: email ? [id] : [], initialExpandedIds: openingIds });
    if (!email) return;

    const stillOpening = () => get().selectedId === id && get().initialExpandedIds === openingIds;
    try {
      const thread = await getThread(email.threadId);
      if (!stillOpening()) return;
      const threadIds = thread.includes(id) ? thread : [id];
      const missing = threadIds.filter((tid) => !get().emails[tid]);
      const fetched = missing.length ? await getEmailsByIds(missing) : [];
      if (!stillOpening()) return;

      const emails = { ...get().emails };
      for (const message of fetched) emails[message.id] = message;
      // The selected message may already have been marked read by the optimistic update above.
      const unreadIds = preferUnread ? threadIds.filter((tid) =>
        tid === id ? wasUnread : emails[tid] && emails[tid].keywords.$seen !== true,
      ) : [];
      const initialExpandedIds = unreadIds.length ? unreadIds : [...new Set([id, threadIds[threadIds.length - 1]])];
      set({ emails, threadIds, initialExpandedIds });
    } catch {
      if (stillOpening()) set({ initialExpandedIds: [id] }); // Offline: show the selected message.
    }
  },

  patchEmail: (id, patch) => {
    const email = get().emails[id];
    if (!email) return;
    set({ emails: { ...get().emails, [id]: { ...email, ...patch } } });
  },

  markRead: (id, read) => {
    const email = get().emails[id];
    if (!email) return;
    get().patchEmail(id, { keywords: { ...email.keywords, $seen: read } });
    // optimistic unread count on mailboxes
    set({
      mailboxes: get().mailboxes.map((mb) =>
        mailboxContainsEmail(mb, email)
          ? { ...mb, unreadEmails: Math.max(0, mb.unreadEmails + (read ? -1 : 1)) }
          : mb),
    });
    void emailSet({ [id]: { 'keywords/$seen': read } })
      .then(() => { if (read) void useNotifs.getState().refresh(); })
      .catch(() => get().refreshCurrent());
  },

  toggleStar: (id) => {
    const email = get().emails[id];
    if (!email) return;
    const on = !email.keywords.$flagged;
    get().patchEmail(id, { keywords: { ...email.keywords, $flagged: on } });
    void emailSet({ [id]: { 'keywords/$flagged': on } }).catch(() => get().refreshCurrent());
  },

  moveTo: (id, target) => {
    const state = get();
    set({
      ids: state.ids.filter((x) => x !== id),
      total: Math.max(0, state.total - 1),
      selectedId: state.selectedId === id ? null : state.selectedId,
      threadIds: state.selectedId === id ? [] : state.threadIds,
    });
    void emailSet({ [id]: { mailboxIds: { [target]: true } } })
      .then(() => get().refreshMailboxes())
      .catch(() => get().refreshCurrent());
  },

  destroy: (id) => {
    const state = get();
    set({
      ids: state.ids.filter((x) => x !== id),
      total: Math.max(0, state.total - 1),
      selectedId: state.selectedId === id ? null : state.selectedId,
      threadIds: state.selectedId === id ? [] : state.threadIds,
    });
    void emailSet({}, [id]).then(() => get().refreshMailboxes()).catch(() => get().refreshCurrent());
  },

  applyLabels: (id, labelIds) => {
    const before = get().emails[id]?.labelIds;
    if (!before) return;
    const added = labelIds.filter(label => !before.includes(label));
    const removed = before.filter(label => !labelIds.includes(label));
    if (!added.length && !removed.length) return;
    const write = (next: number[], undoable: boolean) => {
      get().patchEmail(id, { labelIds: next });
      const previous = labelWrites.get(id) ?? Promise.resolve();
      const pending = previous.then(async () => {
        try {
          await emailSet({ [id]: { labelIds: next } });
          if (undoable) undoToast('Labels updated', () => {
            const current = get().emails[id]?.labelIds;
            if (!current) return void get().refreshCurrent();
            write([...new Set([...current.filter(label => !added.includes(label)), ...removed])], false);
          });
        } catch {
          toast('Could not update labels', 'error');
          await get().refreshCurrent();
        }
      });
      labelWrites.set(id, pending);
      void pending.finally(() => { if (labelWrites.get(id) === pending) labelWrites.delete(id); });
    };
    write(labelIds, true);
  },

  // ---- multi-select / bulk actions ----

  toggleChecked: (id, on) => {
    const next = new Set(get().checked);
    const shouldCheck = on ?? !next.has(id);
    if (shouldCheck) next.add(id); else next.delete(id);
    set({ checked: next });
  },

  setAllChecked: (on) => {
    if (!on) { set({ checked: new Set(), allMatching: false }); return; }
    set({ checked: new Set(get().ids.filter(Boolean)) });
  },

  clearChecked: () => set({ checked: new Set(), allMatching: false }),

  bulkMarkRead: (read) => {
    const ids = [...get().checked];
    const update: Record<string, Record<string, unknown>> = {};
    for (const id of ids) {
      const email = get().emails[id];
      if (email) get().patchEmail(id, { keywords: { ...email.keywords, $seen: read } });
      update[id] = { 'keywords/$seen': read };
    }
    // optimistic unread counts on the current mailbox rows
    set({
      mailboxes: get().mailboxes.map((mb) => {
        const delta = ids.filter((id) => {
          const e = get().emails[id];
          return e && mailboxContainsEmail(mb, e);
        }).length;
        return delta ? { ...mb, unreadEmails: Math.max(0, mb.unreadEmails + (read ? -delta : delta)) } : mb;
      }),
      checked: new Set(),
    });
    if (ids.length) void emailSet(update)
      .then(() => { if (read) void useNotifs.getState().refresh(); })
      .catch(() => get().refreshCurrent());
  },

  bulkMove: (target) => {
    const ids = new Set(get().checked);
    if (ids.size === 0) return;
    const state = get();
    const update: Record<string, Record<string, unknown>> = {};
    for (const id of ids) update[id] = { mailboxIds: { [target]: true } };
    set({
      ids: state.ids.filter((x) => !ids.has(x)),
      total: Math.max(0, state.total - ids.size),
      selectedId: state.selectedId && ids.has(state.selectedId) ? null : state.selectedId,
      checked: new Set(),
    });
    void emailSet(update).then(() => get().refreshMailboxes()).catch(() => get().refreshCurrent());
  },

  bulkDestroy: () => {
    const ids = new Set(get().checked);
    if (ids.size === 0) return;
    const state = get();
    set({
      ids: state.ids.filter((x) => !ids.has(x)),
      total: Math.max(0, state.total - ids.size),
      selectedId: state.selectedId && ids.has(state.selectedId) ? null : state.selectedId,
      checked: new Set(),
    });
    void emailSet({}, [...ids]).then(() => get().refreshMailboxes()).catch(() => get().refreshCurrent());
  },

  bulkAddLabel: (labelId) => {
    const ids = [...get().checked];
    const update: Record<string, Record<string, unknown>> = {};
    for (const id of ids) {
      const email = get().emails[id];
      if (!email) continue;
      const labelIds = email.labelIds.includes(labelId) ? email.labelIds : [...email.labelIds, labelId];
      get().patchEmail(id, { labelIds });
      update[id] = { labelIds };
    }
    set({ checked: new Set() });
    if (Object.keys(update).length) void emailSet(update).catch(() => get().refreshCurrent());
  },
}));
