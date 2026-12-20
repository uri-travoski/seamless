/**
 * Tiny history router (T0 AD-6 / T1 F-08). The URL is the source of truth for which page
 * shows and which scope/folder the mail view is on, so a reload or a notification deep
 * link lands in the same place.
 *
 *   /mail/<scope>/<folder>              scope = unified | <category key> | mb-<accountId>
 *   /mail/<scope>/label/<id>            folder = inbox starred drafts scheduled sent templates
 *   /mail/<scope>/folder/<mailboxId>             spam bin archive review search
 *   /mail/<scope>/search?q=...
 *   /mail/msg/<emailId>                 open one message (from a notification)
 *   /mail/msg/<emailId>/opens           open report
 *   /notifications?status=&types=&...
 *   /leads?business=&status=&service=&tab=stats&lead=<id>
 *   /contacts
 *   /settings/<tab>
 *   /help/<chapter>
 */
import { create } from 'zustand';

export type QuickFilter = 'unread' | 'attach';

export type Route =
  | { page: 'mail'; scope: string; folder: string; arg?: string; q?: string; quick?: QuickFilter }
  | { page: 'message'; emailId: string }
  | { page: 'opens'; emailId: string }
  | { page: 'notifications'; params: Record<string, string> }
  | { page: 'leads'; params: Record<string, string> }
  | { page: 'contacts'; q?: string }
  | { page: 'settings'; tab: string; section?: 'disposable' }
  | { page: 'help'; chapter?: string };

export function parsePath(pathname: string, search: string): Route {
  const parts = pathname.split('/').filter(Boolean).map(decodeURIComponent);
  const qs = Object.fromEntries(new URLSearchParams(search));
  if (parts[0] === 'help') return { page: 'help', chapter: parts[1] };
  if (parts[0] === 'contacts') return { page: 'contacts', q: qs.q };
  if (parts[0] === 'settings') {
    if (parts[1] === 'disposable') return { page: 'settings', tab: 'mailboxes', section: 'disposable' };
    return { page: 'settings', tab: parts[1] || 'general', ...(qs.section === 'disposable' ? { section: 'disposable' } : {}) };
  }
  if (parts[0] === 'notifications') return { page: 'notifications', params: qs };
  if (parts[0] === 'leads') return { page: 'leads', params: qs };
  if (parts[0] === 'mail' && parts[1] === 'msg' && parts[2]) {
    return parts[3] === 'opens' ? { page: 'opens', emailId: parts[2] } : { page: 'message', emailId: parts[2] };
  }
  if (parts[0] === 'mail') {
    const scope = parts[1] || 'unified';
    const folder = parts[2] || 'inbox';
    const arg = folder === 'label' || folder === 'folder' ? parts[3] : undefined;
    const quick = qs.quick === 'unread' || qs.quick === 'attach' ? qs.quick : undefined;
    return { page: 'mail', scope, folder, arg, q: qs.q, quick };
  }
  return { page: 'mail', scope: '', folder: 'inbox' };      // "" = use the remembered scope
}

export function routePath(r: Route): string {
  switch (r.page) {
    case 'help': return r.chapter ? `/help/${encodeURIComponent(r.chapter)}` : '/help';
    case 'contacts': return r.q ? '/contacts?q=' + encodeURIComponent(r.q) : '/contacts';
    case 'settings': return `/settings/${r.tab}${r.section ? `?section=${r.section}` : ''}`;
    case 'notifications': {
      const qs = new URLSearchParams(Object.entries(r.params).filter(([, v]) => v !== '' && v != null)).toString();
      return `/notifications${qs ? `?${qs}` : ''}`;
    }
    case 'leads': {
      const qs = new URLSearchParams(Object.entries(r.params).filter(([, v]) => v !== '' && v != null)).toString();
      return `/leads${qs ? `?${qs}` : ''}`;
    }
    case 'message': return `/mail/msg/${r.emailId}`;
    case 'opens': return `/mail/msg/${r.emailId}/opens`;
    case 'mail': {
      const base = `/mail/${encodeURIComponent(r.scope || 'unified')}/${r.folder}`;
      const path = r.folder === 'label' || r.folder === 'folder' ? `${base}/${encodeURIComponent(r.arg ?? '')}` : base;
      const params = new URLSearchParams();
      if (r.q) params.set('q', r.q);
      if (r.quick) params.set('quick', r.quick);
      return params.size ? `${path}?${params}` : path;
    }
  }
}

interface RouterState {
  route: Route;
  navigate: (to: Route | string, opts?: { replace?: boolean }) => void;
}

export const useRouter = create<RouterState>((set) => ({
  route: parsePath(location.pathname, location.search),
  navigate: (to, opts) => {
    const path = typeof to === 'string' ? to : routePath(to);
    const url = new URL(path, location.origin);
    if (url.pathname + url.search + url.hash !== location.pathname + location.search + location.hash) {
      if (opts?.replace) history.replaceState(null, '', path); else history.pushState(null, '', path);
    }
    set({ route: parsePath(url.pathname, url.search) });
  },
}));

window.addEventListener('popstate', () => {
  useRouter.setState({ route: parsePath(location.pathname, location.search) });
});

export const navigate = (to: Route | string, opts?: { replace?: boolean }) => useRouter.getState().navigate(to, opts);

/** Folder slug → what the mail list shows. */
export const FOLDER_ROLE: Record<string, string> = {
  inbox: 'inbox', drafts: 'drafts', scheduled: 'scheduled', sent: 'sent', archive: 'archive', spam: 'junk', bin: 'trash',
};
export const ROLE_FOLDER: Record<string, string> = Object.fromEntries(Object.entries(FOLDER_ROLE).map(([k, v]) => [v, k]));
export const FOLDER_TITLE: Record<string, string> = {
  inbox: 'Inbox', starred: 'Starred', drafts: 'Drafts', scheduled: 'Scheduled', sent: 'Sent', templates: 'Templates',
  spam: 'Spam', bin: 'Bin', archive: 'Archive', review: 'Review', search: 'Search', snoozed: 'Snoozed', readlater: 'Read later', waiting: 'Waiting for reply', assigned: 'Assigned to me', unassigned: 'Unassigned',
};
