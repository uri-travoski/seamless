import { useEffect, useRef, useState } from 'react';
import type { ApiContactSuggestion, ApiEmail, ScopeId } from '@seamless/shared';
import { queryEmailPage, api } from '../api/client.ts';
import { navigate } from '../router.ts';
import { useSession } from '../state/session.ts';
import { useCompose } from '../state/compose.ts';
import { goToMailList, scopeToSlug, useMail } from '../state/mail.ts';
import { SETTINGS_TABS, VIEWER_TABS } from './settings/Settings.tsx';
import { ENTRIES } from './settings/SettingsSearch.tsx';
import { CloseIcon, SearchIcon } from '../icons.tsx';

interface Command { title: string; detail: string; run: () => void; words?: string }

export default function CommandPalette({ close }: { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const [mail, setMail] = useState<ApiEmail[]>([]);
  const [contacts, setContacts] = useState<ApiContactSuggestion[]>([]);
  const [status, setStatus] = useState('');
  const scope = useMail(s => s.scope);
  const overview = useMail(s => s.overview);
  const viewing = useSession(s => s.mode === 'viewing');
  const admin = useSession(s => s.user?.role === 'admin');
  const text = query.trim();
  const terms = text.toLowerCase().split(/\s+/);

  useEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    modal.querySelector('input')?.focus();
    return () => modal.close();
  }, []);

  useEffect(() => {
    setContacts([]);
    setMail([]);
    setStatus('');
    if (text.length < 2) return;
    let active = true;
    setStatus('Searching…');
    const timer = setTimeout(async () => {
      const [messages, people] = await Promise.allSettled([
        queryEmailPage({ scope, text }, 0, 5),
        api.get<ApiContactSuggestion[]>('/api/contacts/suggest?q=' + encodeURIComponent(text)),
      ]);
      if (!active) return;
      if (messages.status === 'fulfilled') setMail(messages.value.emails);
      if (people.status === 'fulfilled') setContacts(people.value.filter(c => c.type === 'contact').slice(0, 4));
      setStatus(messages.status === 'rejected' ? 'Could not search mail.' : people.status === 'rejected' ? 'Contacts unavailable.' : '');
    }, 220);
    return () => { active = false; clearTimeout(timer); };
  }, [text, scope]);

  const folder = (name: string, target: ScopeId = scope, q?: string) =>
    goToMailList({ page: 'mail', scope: scopeToSlug(target, overview), folder: name, q });
  const commands: Command[] = [
    { title: 'Inbox', detail: 'Mail', run: () => folder('inbox') },
    { title: 'Contacts', detail: 'Directory', run: () => navigate('/contacts') },
    { title: 'Attachments', detail: 'Mail', run: () => folder('search', scope, 'has:attachment') },
    { title: 'Notifications', detail: 'Activity', run: () => navigate('/notifications') },
  ];
  if (!viewing) commands.unshift({ title: 'Compose email', detail: 'New message', run: () => void useCompose.getState().openBlank(true) });
  for (const box of overview?.mailboxes ?? []) {
    commands.push({ title: box.name || box.email, detail: 'Mailbox · ' + box.email, run: () => folder('inbox', `account:${box.id}`) });
  }
  for (const box of overview?.shared ?? []) {
    commands.push({ title: box.name || box.email, detail: 'Shared · ' + box.email, run: () => folder('inbox', `shared:${box.id}`) });
  }
  const tabs = SETTINGS_TABS.filter(tab => (!viewing || VIEWER_TABS.has(tab.id)) && (!tab.admin || admin));
  for (const tab of tabs) {
    commands.push({ title: viewing && tab.id === 'mailboxes' ? 'IMAP backup' : tab.name, detail: 'Settings · ' + tab.group, run: () => navigate('/settings/' + tab.id) });
  }
  for (const entry of ENTRIES) {
    if ((entry.admin && !admin) || (entry.liveOnly && viewing) || !tabs.some(t => t.id === entry.tab)) continue;
    const url = '/settings/' + entry.tab + (entry.section ? '?section=' + entry.section : '') + (entry.target ? '#' + entry.target : '');
    commands.push({ title: entry.label, detail: 'Settings', words: entry.words, run: () => navigate(url) });
  }
  const results = commands.filter(c => terms.every(term => [c.title, c.detail, c.words].join(' ').toLowerCase().includes(term))).slice(0, 9);
  for (const c of contacts) results.push({ title: c.name || c.email, detail: 'Contact · ' + c.email, run: () => navigate({ page: 'contacts', q: c.email }) });
  for (const m of mail) results.push({ title: m.subject || '(no subject)', detail: m.from[0]?.name || m.from[0]?.email || 'Message', run: () => navigate({ page: 'message', emailId: m.id }) });
  if (text) results.push({ title: 'Search mail for “' + text + '”', detail: 'All results', run: () => folder('search', scope, text) });

  const selected = Math.min(index, results.length - 1);
  const choose = (command: Command) => { close(); command.run(); };
  useEffect(() => {
    document.getElementById('command-' + selected)?.scrollIntoView({ block: 'nearest' });
  }, [selected]);
  return <dialog ref={dialog} role="dialog" aria-label="Commands" className="command-palette"
    onCancel={close} onClick={event => { if (event.target === event.currentTarget) close(); }}>
    <div className="command-field">
      <SearchIcon />
      <input role="combobox" aria-expanded="true" aria-controls="commands" aria-activedescendant={'command-' + selected}
        aria-label="Find mail, contacts, settings and actions" placeholder="Find mail, contacts, settings and actions…"
        value={query} onChange={event => { setQuery(event.target.value); setIndex(0); }}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Enter') choose(results[selected]);
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            setIndex((selected + (event.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length);
          }
        }} />
      <button className="icon-btn" aria-label="Close commands" onClick={close}><CloseIcon /></button>
    </div>
    <div id="commands" role="listbox" aria-label="Results">
      {results.map((item, i) => <button id={'command-' + i} key={i} tabIndex={-1} role="option" aria-selected={i === selected} onClick={() => choose(item)}>
        <span>{item.title}</span><small>{item.detail}</small>
      </button>)}
    </div>
    {status && <p role="status">{status}</p>}
  </dialog>;
}
