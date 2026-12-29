import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ApiContact, ApiContactGroup, ApiContactMailbox } from '@seamless/shared';
import { api } from '../../api/client.ts';
import { toast } from '../../toast.ts';
import { navigate } from '../../router.ts';
import { ContactsIcon, CopyIcon, DownloadIcon, MoreToolsIcon, PencilIcon, SearchIcon } from '../../icons.tsx';
import { useSession } from '../../state/session.ts';
import ContactImport from './ContactImport.tsx';
import ContactEditor, { contactPayload, toContactDraft, type ContactDetail, type ContactDraft } from './ContactEditor.tsx';

type Filter = 'all' | 'mine' | 'auto' | 'business';
const PAGE_SIZE = 60;
type Sort = 'name' | 'recent' | 'used';
interface DupPair { reason: string; a: ApiContact; b: ApiContact }
const toDraft = (contact: ApiContact) => toContactDraft(contact.accountId, contact);
const contactDate = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
const when = (value: string | number | null) => value == null ? '—' : contactDate.format(new Date(value));
const FORMATS = [['vcf', 'vCard (.vcf)'], ['google', 'Google Contacts CSV'], ['outlook', 'Outlook CSV'], ['csv', 'Generic CSV'], ['json', 'JSON']];
const nameOf = (contact: ApiContact) => contact.displayName || contact.emails[0] || 'Unnamed contact';

function ContactAvatar({ text, id }: { text: string; id: number }) {
  const name = text.trim().split('@')[0];
  const words = name.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2').split(/[^\p{L}\p{M}\p{N}]+/u).filter((word) => /^\p{L}/u.test(word));
  const first = [...(words[0] ?? name)].slice(0, 2);
  const last = words.at(-1);
  const initials = words.length > 1 && last ? first[0] + [...last][0] : first.join('') || '?';
  return <span className="contacts-avatar" data-tone={id % 6} aria-hidden="true">{initials.toUpperCase()}</span>;
}

function ContactActions({ contact, busy, onView, onAction }: {
  contact: ApiContact; busy: boolean; onView: () => void; onAction: (action: string) => void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const first = useRef<HTMLButtonElement>(null);
  const [anchor, setAnchor] = useState<{ right: number; edge: number; above: boolean } | null>(null);
  const close = () => { setAnchor(null); trigger.current?.focus(); };

  useEffect(() => {
    if (!anchor) return;
    first.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') close(); };
    const onResize = () => setAnchor(null);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
    };
  }, [anchor]);

  const run = (action: string) => { close(); onAction(action); };
  return <>
    <button ref={trigger} className="icon-btn contacts-more" aria-label={`More actions for ${nameOf(contact)}`}
      aria-expanded={Boolean(anchor)} disabled={busy} onClick={(event) => {
        const rect = event.currentTarget.getBoundingClientRect();
        const above = rect.bottom + 205 > window.innerHeight;
        setAnchor(anchor ? null : { right: Math.max(8, window.innerWidth - rect.right), edge: above ? window.innerHeight - rect.top + 4 : rect.bottom + 4, above });
      }}><MoreToolsIcon size={19} weight="bold" /></button>
    {anchor && createPortal(<>
      <div className="contacts-menu-backdrop" onClick={close} />
      <div className="contacts-row-menu" role="group" aria-label="Contact actions"
        style={{ right: anchor.right, [anchor.above ? 'bottom' : 'top']: anchor.edge }}
        onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setAnchor(null); }}>
        <button ref={first} className="btn ghost" onClick={() => { close(); onView(); }}>View contact</button>
        {contact.sentCount < 3 && <button className="btn ghost" onClick={() => run(contact.trusted ? 'untrust' : 'trust')}>
          {contact.trusted ? 'Remove trust' : 'Mark as trusted'}</button>}
        {contact.autoCreated && <button className="btn ghost" onClick={() => run('promote')}>Keep contact</button>}
        <button className="btn ghost" onClick={() => run(contact.hidden ? 'unhide' : 'hide')}>{contact.hidden ? 'Make active' : 'Make inactive'}</button>
        <button className="btn ghost danger" onClick={() => run('delete')}>Delete contact</button>
      </div>
    </>, document.body)}
  </>;
}

export default function ContactsSettings({ standalone = false, initialSearch = '' }: { standalone?: boolean; initialSearch?: string }) {
  const viewing = useSession((state) => state.mode === 'viewing');
  const [mailboxes, setMailboxes] = useState<ApiContactMailbox[]>([]);
  const [mailbox, setMailbox] = useState('');
  const [status, setStatus] = useState('');
  const [revision, setRevision] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [mergeChoice, setMergeChoice] = useState<ApiContact[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [contacts, setContacts] = useState<ApiContact[]>([]);
  const [groups, setGroups] = useState<ApiContactGroup[]>([]);
  const [settings, setSettings] = useState({ autoSave: true, saveRepliers: true });
  const [filter, setFilter] = useState<Filter>('mine');
  const [sort, setSort] = useState<Sort>('name');
  const [groupId, setGroupId] = useState(0);
  const [term, setTerm] = useState(initialSearch);
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [edit, setEdit] = useState<ContactDraft | null>(null);
  const panelHeading = useRef<HTMLHeadingElement>(null);
  const [detail, setDetail] = useState<ContactDetail | null>(null);
  const [dups, setDups] = useState<DupPair[] | null>(null);
  const [importing, setImporting] = useState(false);
  const [exportFmt, setExportFmt] = useState('vcf');
  const [newGroup, setNewGroup] = useState('');

  const params = new URLSearchParams({ filter, sort });
  if (term.trim()) params.set('q', term.trim());
  if (groupId) params.set('group', String(groupId));
  if (mailbox) params.set('mailbox', mailbox);
  if (status) params.set('status', status);
  const query = params.toString();
  const refresh = () => setRevision((value) => value + 1);
  const failure = (error: unknown) => toast(error instanceof Error ? error.message : 'Could not update contacts', 'error');

  useEffect(() => {
    let live = true;
    void Promise.all([
      api.get<typeof settings>('/api/contacts/settings'),
      api.get<ApiContactGroup[]>('/api/contact-groups'),
      api.get<ApiContactMailbox[]>('/api/contacts/mailboxes'),
    ]).then(([preferences, contactGroups, accounts]) => {
      if (!live) return;
      setSettings(preferences);
      setGroups(contactGroups);
      setMailboxes(accounts);
    }).catch(failure);
    return () => { live = false; };
  }, [revision]);
  useEffect(() => {
    let live = true;
    setLoading(true);
    setFailed(false);
    const timer = setTimeout(() => {
      void api.get<ApiContact[]>(`/api/contacts?${query}`).then((rows) => {
        if (!live) return;
        setContacts(rows);
        const visible = new Set(rows.map((contact) => contact.id));
        setSel((current) => new Set([...current].filter((id) => visible.has(id))));
      }).catch(() => { if (live) { setContacts([]); setSel(new Set()); setFailed(true); } })
        .finally(() => { if (live) setLoading(false); });
    }, 150);
    return () => { live = false; clearTimeout(timer); };
  }, [query, revision]);
  useEffect(() => { setPage(1); setSel(new Set()); setMergeChoice(null); }, [query]);

  const panel = !edit ? detail?.contact.id : undefined;
  useEffect(() => {
    if (!panel) return;
    panelHeading.current?.focus({ preventScroll: true });
    panelHeading.current?.scrollIntoView({ block: 'nearest' });
  }, [panel]);

  const selected = contacts.filter((contact) => sel.has(contact.id));
  const pageCount = Math.max(1, Math.ceil(contacts.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const visible = contacts.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const pageSelected = visible.length > 0 && visible.every((contact) => sel.has(contact.id));
  const togglePage = () => setSel((current) => {
    const next = new Set(current);
    for (const contact of visible) {
      if (pageSelected) next.delete(contact.id);
      else next.add(contact.id);
    }
    return next;
  });
  const defaultMailbox = mailbox === 'unassigned' ? null : Number(mailbox) || mailboxes.find((account) => account.enabled)?.id || mailboxes[0]?.id || null;
  const mailboxName = (id: number | null) => mailboxes.find((account) => account.id === id)?.email ?? 'Unassigned';
  const mailboxOptions = mailboxes.map((account) => (
    <option key={account.id} value={account.id}>{account.name && account.name !== account.email ? `${account.name} · ` : ''}{account.email}</option>
  ));

  const saveSettings = async (patch: Partial<typeof settings>) => {
    try { setSettings(await api.put<typeof settings>('/api/contacts/settings', patch)); }
    catch (error) { failure(error); }
  };

  const save = async () => {
    if (!edit || busy) return;
    setBusy(true);
    try {
      const body = contactPayload(edit);
      if (edit.id) await api.put(`/api/contacts/${edit.id}`, body); else await api.post('/api/contacts', body);
      setEdit(null);
      if (detail && detail.contact.id === edit.id) void open(detail.contact);
      refresh();
    } catch (error) { failure(error); }
    finally { setBusy(false); }
  };

  const bulk = async (action: string, extra: Record<string, unknown> = {}, ids = [...sel]) => {
    if (action === 'delete' && !window.confirm(`Delete ${ids.length} contact${ids.length === 1 ? '' : 's'}?`)) return;
    if (busy) return;
    setBusy(true);
    try {
      const result = await api.post<{ changed: number }>('/api/contacts/bulk', { ids, action, ...extra });
      if (action === 'move') toast(`Moved ${result.changed} contact${result.changed === 1 ? '' : 's'}`);
      setDetail(null);
      setEdit(null);
      setSel(new Set());
      refresh();
    } catch (error) { failure(error); }
    finally { setBusy(false); }
  };

  const open = async (c: ApiContact) => {
    setEdit(null);
    try { setDetail(await api.get<ContactDetail>(`/api/contacts/${c.id}/detail`)); }
    catch (error) { failure(error); }
  };
  const toggle = (id: number) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const exportParams = new URLSearchParams(params);
  exportParams.set('format', exportFmt);
  if (selected.length) exportParams.set('ids', selected.map((c) => c.id).join(','));
  const showDuplicates = async () => {
    try { setDups(await api.get<DupPair[]>('/api/contacts/duplicates')); }
    catch (error) { failure(error); }
  };
  const merge = async (keep: ApiContact, other: ApiContact) => {
    if (busy) return;
    setBusy(true);
    try {
      await api.post('/api/contacts/merge', { keepId: keep.id, mergeId: other.id });
      setMergeChoice(null);
      setDetail(null);
      setEdit(null);
      setSel(new Set());
      refresh();
      if (dups) await showDuplicates();
      toast('Contacts merged');
    } catch (error) { failure(error); }
    finally { setBusy(false); }
  };
  const search = (q: string) => navigate(`/mail/unified/search?q=${encodeURIComponent(q)}`);

  return (
    <section className={standalone ? 'contacts-page' : 'contacts-settings'} aria-labelledby="contacts-title">
      <header className="contacts-heading">
        <h2 id="contacts-title"><ContactsIcon size={23} /> Contacts</h2>
        <div className="contacts-controls">
          <button className="btn" disabled={busy} onClick={showDuplicates}><CopyIcon size={15} /> Find duplicates</button>
          <button className="btn" onClick={() => setImporting(true)}><DownloadIcon size={15} /> Import…</button>
          <button className="btn primary contacts-add" onClick={() => { setDetail(null); setEdit(toContactDraft(defaultMailbox)); }}><span aria-hidden="true">+</span> Add contact</button>
        </div>
      </header>

      <div className="contacts-controls contacts-filters">
        <label className="contacts-search"><SearchIcon size={16} />
          <input className="text-input" type="search" aria-label="Search contacts" placeholder="Search contacts…" value={term} onChange={(e) => setTerm(e.target.value)} />
        </label>
        <select className="text-input" value={mailbox} onChange={(e) => setMailbox(e.target.value)} aria-label="Mailbox">
          <option value="">All mailboxes</option><option value="unassigned">Unassigned</option>{mailboxOptions}
        </select>
        <select className="text-input" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Contact status">
          <option value="">Any status</option><option value="active">Active</option><option value="inactive">Inactive</option>
        </select>
        <select className="text-input" value={filter} onChange={(e) => setFilter(e.target.value as Filter)} aria-label="Contact source">
          <option value="all">All contacts</option><option value="mine">My Contacts</option><option value="auto">Collected Contacts</option><option value="business">With organisation</option>
        </select>
        <select className="text-input" value={groupId} onChange={(e) => setGroupId(Number(e.target.value))} aria-label="Group">
          <option value={0}>All groups</option>{groups.map((g) => <option key={g.id} value={g.id}>{g.name} ({g.memberCount})</option>)}
        </select>
        <select className="text-input" value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort contacts">
          <option value="name">Name</option><option value="used">Most used</option><option value="recent">Recent</option>
        </select>
      </div>

      <div className="contacts-controls contacts-list-tools">
        <span role="status">{loading ? 'Loading contacts…' : `${contacts.length} contact${contacts.length === 1 ? '' : 's'}`}</span>
        <div className="contacts-controls contacts-export">
          <select className="text-input" value={exportFmt} onChange={(e) => setExportFmt(e.target.value)} aria-label="Export format">
            {FORMATS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          <a className="btn" href={`/api/contacts/export?${exportParams}`}>{selected.length ? `Export ${selected.length} selected` : 'Export filtered results'}</a>
        </div>
      </div>

      {selected.length > 0 && (
        <div className="contacts-controls contacts-selection">
          <b>{selected.length} selected</b>
          {selected.length === 2 && <button className="btn ghost" onClick={() => setMergeChoice(selected)}>Merge selected…</button>}
          <select className="text-input" value="" disabled={busy || !mailboxes.length} onChange={(e) => {
            if (e.target.value) void bulk('move', { accountId: Number(e.target.value) });
          }} aria-label="Move selected to mailbox">
            <option value="">Move to mailbox…</option>{mailboxOptions}
          </select>
          <button className="btn ghost" disabled={busy} onClick={() => void bulk('promote')}>Keep contacts</button>
          <button className="btn ghost" disabled={busy} onClick={() => void bulk('hide')}>Make inactive</button>
          <button className="btn ghost" disabled={busy} onClick={() => void bulk('unhide')}>Make active</button>
          <select className="text-input" value="" disabled={busy || !groups.length} onChange={(e) => { if (e.target.value) void bulk('addToGroup', { groupId: Number(e.target.value) }); }} aria-label="Add to group">
            <option value="">Add to group…</option>{groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
          {groupId > 0 && <button className="btn ghost" disabled={busy} onClick={() => void bulk('removeFromGroup', { groupId })}>Remove from group</button>}
          <button className="btn ghost danger" disabled={busy} onClick={() => void bulk('delete')}>Delete</button>
          <button className="btn ghost" onClick={() => { setSel(new Set()); setMergeChoice(null); }}>Clear</button>
        </div>
      )}

      {mergeChoice && <div className="contact-drawer" role="dialog" aria-label="Merge contacts">
        <h3>Merge contacts</h3>
        <p>Choose the contact to keep. Its mailbox takes priority, and emails, phone numbers, notes and groups are combined.</p>
        <div className="contacts-controls">
          {mergeChoice.map((contact, i) => <button key={contact.id} className="btn ghost" disabled={busy}
            onClick={() => void merge(contact, mergeChoice[1 - i])}>Keep {nameOf(contact)} · {contact.emails[0] || mailboxName(contact.accountId)}</button>)}
          <button className="btn ghost" onClick={() => setMergeChoice(null)}>Cancel</button>
        </div>
      </div>}

      {importing && <ContactImport mailboxes={mailboxes} initialMailbox={defaultMailbox} onClose={() => setImporting(false)} onDone={refresh} />}

      {dups && (
        <div className="contact-drawer">
          <h3 style={{ marginTop: 0 }}>Possible duplicates</h3>
          {dups.length === 0 && <p style={{ margin: 0 }}>No duplicates found.</p>}
          {dups.map((d) => (
            <div key={`${d.a.id}-${d.b.id}`} className="contact-row">
              <span style={{ flex: 1, fontSize: 12.5 }}>
                <b>{d.a.displayName || d.a.emails[0]}</b> ({d.a.emails.join(', ')}) · {mailboxName(d.a.accountId)} + <b>{d.b.displayName || d.b.emails[0]}</b> ({d.b.emails.join(', ')}) · {mailboxName(d.b.accountId)}
                <span className="contact-tag" style={{ marginLeft: 6 }}>same {d.reason}</span>
              </span>
              <button className="btn ghost" onClick={() => setMergeChoice([d.a, d.b])}>Review merge</button>
            </div>
          ))}
          <button className="btn ghost" style={{ marginTop: 8 }} onClick={() => setDups(null)}>Close</button>
        </div>
      )}

      {detail && !edit && (
        <div className="contact-drawer contacts-detail">
          <div className="contacts-detail-heading">
            <h3 ref={panelHeading} tabIndex={-1}>{nameOf(detail.contact)}</h3>
            <button className="btn" onClick={() => setEdit(toDraft(detail.contact))}><PencilIcon size={15} /> Edit contact</button>
          </div>
          <p style={{ margin: '2px 0' }}>{detail.contact.emailsDetail.map((e) => `${e.email}${e.label ? ` (${e.label})` : ''}`).join(' · ')}</p>
          {detail.contact.org && <p style={{ margin: '2px 0' }}>{detail.contact.org}</p>}
          {detail.contact.phones.length > 0 && <p style={{ margin: '2px 0' }}>{detail.contact.phones.map((p) => `${p.value} (${p.label})`).join(' · ')}</p>}
          <p style={{ margin: '2px 0', color: 'var(--md-text-faint)' }}>{detail.contact.trusted && '✓ Trusted · '}Sent {detail.contact.sentCount} · received {detail.contact.receivedCount} · last {when(detail.contact.lastInteractionAt)}</p>
          <p>Mailbox <strong>{mailboxName(detail.contact.accountId)}</strong> · {detail.contact.hidden ? 'Inactive' : 'Active'}</p>
          {detail.contact.profile?.address && <p>{detail.contact.profile.address}</p>}
          {detail.contact.profile?.fields.map((field, index) => <p key={index}>{field.label} · {field.value}</p>)}
          {detail.contact.notes && <p className="contacts-note">{detail.contact.notes}</p>}
          <h4 style={{ marginBottom: 4 }}>Recent conversations</h4>
          {detail.conversations.length === 0 && <p style={{ margin: 0 }}>None found.</p>}
          {detail.conversations.map((m) => <div key={m.id} style={{ fontSize: 12.5 }}>{when(m.date)} · {m.subject || '(no subject)'}</div>)}
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <button className="btn ghost" disabled={!detail.contact.emails.length} onClick={() => search(`from:${detail.contact.emails[0]}`)}>Mail from them</button>
            <button className="btn ghost" disabled={!detail.contact.emails.length} onClick={() => search(`to:${detail.contact.emails[0]}`)}>Mail to them</button>
            <button className="btn ghost" onClick={() => setDetail(null)}>Close</button>
          </div>
        </div>
      )}

      {edit && <ContactEditor key={edit.id ?? 'new'} draft={edit} setDraft={setEdit} groups={groups}
        mailboxOptions={mailboxOptions} initialHistory={detail?.contact.id === edit.id ? detail ?? undefined : undefined}
        avatar={<ContactAvatar text={edit.displayName || edit.emails[0]?.email || '?'} id={edit.id ?? 1} />}
        busy={busy} close={() => setEdit(null)} save={() => void save()}
        remove={async () => {
          if (!edit.id || busy || !window.confirm(`Delete ${edit.displayName || 'this contact'}?`)) return;
          setBusy(true);
          try { await api.del(`/api/contacts/${edit.id}`); setEdit(null); setDetail(null); refresh(); }
          catch (error) { failure(error); }
          finally { setBusy(false); }
        }}
        createGroup={async (name) => {
          const { id } = await api.post<{ id: number }>('/api/contact-groups', { name });
          setGroups((current) => [...current, { id, name, memberCount: 0 }]);
          return id;
        }} />}

      <div className="contacts-table-wrap" aria-busy={loading}>
        <table className="contacts-table">
          <colgroup><col className="contacts-check-col" /><col /><col /><col className="contacts-mailbox-col" /><col className="contacts-status-col" /><col className="contacts-date-col" /><col className="contacts-action-col" /></colgroup>
          <thead>
            <tr>
              <th scope="col"><input type="checkbox" checked={pageSelected} disabled={loading || !visible.length} onChange={togglePage} aria-label="Select contacts on this page" /></th>
              <th scope="col">Name</th><th scope="col">Email</th><th scope="col">Mailbox</th><th scope="col">Status</th><th scope="col">Last interaction</th><th scope="col"><span className="contacts-visually-hidden">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {visible.map((c) => (
              <tr key={c.id} className={sel.has(c.id) ? 'sel' : undefined}>
                <td><input type="checkbox" disabled={loading} checked={sel.has(c.id)} onChange={() => toggle(c.id)} aria-label={`Select ${nameOf(c)}`} /></td>
                <td><button className="contacts-name" onClick={() => void open(c)}>
                  <ContactAvatar text={nameOf(c)} id={c.id} />
                  <span className="contacts-name-text"><strong className="contacts-ellipsis" title={nameOf(c)}>{nameOf(c)}</strong>{c.org && <small className="contacts-ellipsis" title={c.org}>{c.org}</small>}</span>
                </button></td>
                <td><span className="contacts-ellipsis" title={c.emails.join(', ')}>{c.emails.join(', ') || '—'}</span>
                  {c.groupIds.length > 0 && <small className="contacts-ellipsis">{groups.filter((g) => c.groupIds.includes(g.id)).map((g) => g.name).join(' · ')}</small>}
                </td>
                <td data-label="Mailbox"><span className="contacts-ellipsis" title={mailboxName(c.accountId)}>{mailboxName(c.accountId)}</span></td>
                <td><span className="contact-tag">{c.hidden ? 'Inactive' : 'Active'}</span>{c.trusted && <span className="contact-tag" title={c.sentCount >= 3 ? 'Three or more messages sent' : 'Marked by you'}>✓ Trusted</span>}
                  <small>{c.autoCreated ? 'Collected Contacts' : 'My Contacts'}</small></td>
                <td data-label="Last interaction" title={`Sent ${c.sentCount} · received ${c.receivedCount}`}>{when(c.lastInteractionAt)}</td>
                <td><div className="contacts-row-actions">
                  <button className="btn ghost" onClick={() => { setDetail(null); setEdit(toDraft(c)); }} aria-label={`Edit ${nameOf(c)}`}><PencilIcon size={14} /> Edit</button>
                  <ContactActions contact={c} busy={busy} onView={() => void open(c)} onAction={(action) => void bulk(action, {}, [c.id])} />
                </div></td>
              </tr>
            ))}
          </tbody>
        </table>
        {!loading && !contacts.length && <p className="contacts-empty">{failed ? 'Could not load contacts.' : 'No contacts match these filters.'}
          {failed && <button className="btn ghost" onClick={refresh}>Retry</button>}
        </p>}
      </div>
      {pageCount > 1 && <nav className="contacts-controls contacts-pagination" aria-label="Contacts pages">
        <button className="btn ghost" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>Previous</button>
        <span>Page {currentPage} of {pageCount}</span>
        <button className="btn ghost" disabled={currentPage === pageCount} onClick={() => setPage(currentPage + 1)}>Next</button>
      </nav>}

      <details className="contact-drawer contacts-management" id="contact-groups" tabIndex={-1}>
        <summary>Manage groups</summary>
      <p className="settings-desc">Type a group name in To and it expands to everyone in it.</p>
      {groups.map((g) => (
        <div key={g.id} className="contact-row" style={{ border: 'none' }}>
          <b style={{ flex: 1 }}>{g.name}</b><span style={{ color: 'var(--md-text-faint)' }}>{g.memberCount} people</span>
          <button className="btn ghost" onClick={async () => {
            const name = window.prompt('Rename group', g.name);
            if (name && name.trim()) { try { await api.put(`/api/contact-groups/${g.id}`, { name }); refresh(); } catch (e: any) { toast(e?.message ?? 'Could not rename', 'error'); } }
          }}>Rename</button>
          <button className="btn ghost danger" onClick={async () => {
            if (!window.confirm(`Delete the group "${g.name}"? The contacts stay.`)) return;
            try { await api.del(`/api/contact-groups/${g.id}`); if (groupId === g.id) setGroupId(0); refresh(); }
            catch (error) { failure(error); }
          }}>Delete</button>
        </div>
      ))}
      <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
        <input className="text-input" style={{ width: 200 }} placeholder="New group name" value={newGroup} onChange={(e) => setNewGroup(e.target.value)} />
        <button className="btn ghost" disabled={!newGroup.trim()} onClick={async () => {
          try { await api.post('/api/contact-groups', { name: newGroup }); setNewGroup(''); refresh(); } catch (e: any) { toast(e?.message ?? 'Could not create', 'error'); }
        }}>Add group</button>
      </div>
      </details>
      {!viewing && <details className="contact-drawer contacts-management" id="contact-auto-save" tabIndex={-1}>
        <summary>Auto-save settings</summary>
        <label className="checkbox-line">
          <input type="checkbox" checked={settings.autoSave} onChange={(e) => void saveSettings({ autoSave: e.target.checked })} />
          Save recipients for autocomplete after I send mail
        </label>
        <label className="checkbox-line">
          <input type="checkbox" disabled={!settings.autoSave} checked={settings.saveRepliers} onChange={(e) => void saveSettings({ saveRepliers: e.target.checked })} />
          Include the original sender when I reply to them
        </label>
        <div className="contacts-controls">
          <button className="btn ghost" disabled={busy} onClick={async () => {
            setBusy(true);
            try { await api.post('/api/contacts/harvest'); refresh(); toast('Autocomplete rebuilt from sent mail'); }
            catch (error) { failure(error); }
            finally { setBusy(false); }
          }}>Rebuild from mail</button>
          <button className="btn ghost danger" disabled={busy} onClick={async () => {
            if (!window.confirm('Delete all collected contacts? Your manually saved contacts will remain.')) return;
            setBusy(true);
            try {
              const result = await api.del<{ deleted: number }>('/api/contacts?autoSaved=1&confirm=1');
              setDetail(null); setEdit(null); refresh(); toast(`Deleted ${result.deleted} collected contacts`);
            } catch (error) { failure(error); }
            finally { setBusy(false); }
          }}>Delete all collected contacts</button>
        </div>
      </details>}
    </section>
  );
}
