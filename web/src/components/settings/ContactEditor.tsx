import { useEffect, useRef, useState, type FormEvent, type ReactNode, type Dispatch, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { getCountries, getCountryCallingCode, parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js';
import {
  CONTACT_FIELDS, type ApiContact, type ApiContactField, type ApiContactGroup, type ApiContactInteraction,
  type ApiContactPhone, type ApiContactProfile, type ContactFieldKind,
} from '@seamless/shared';
import { api } from '../../api/client.ts';
import { CloseIcon, EnvelopeIcon, ExternalIcon, LockIcon, NoteIcon, PencilIcon, SearchIcon, TrashIcon } from '../../icons.tsx';
import { navigate } from '../../router.ts';
import { toast } from '../../toast.ts';

export interface ContactDetail { contact: ApiContact; conversations: ApiContactInteraction[] }
interface PhoneDraft extends ApiContactPhone { country: CountryCode; legacy?: string }
export interface ContactDraft {
  id?: number; autoCreated: boolean; accountId: number | null; displayName: string; org: string; hidden: boolean; notes: string;
  emails: { email: string; label: string }[]; phones: PhoneDraft[]; groupIds: number[];
  profile: ApiContactProfile;
}
const emptyPhone = (): PhoneDraft => ({ country: 'AU', label: 'mobile', value: '' });

function phoneDraft(phone: ApiContactPhone): PhoneDraft {
  const parsed = parsePhoneNumberFromString(phone.value, { defaultCountry: 'AU', extract: false });
  if (parsed?.isPossible() && parsed.country && !parsed.ext) {
    return { label: phone.label, country: parsed.country, value: parsed.formatNational() };
  }
  return { ...phone, country: 'AU', legacy: phone.value };
}

export function toContactDraft(accountId: number | null, contact?: ApiContact): ContactDraft {
  return {
    id: contact?.id, autoCreated: contact?.autoCreated ?? false, accountId, displayName: contact?.displayName ?? '', org: contact?.org ?? '',
    hidden: contact?.hidden ?? false, notes: contact?.notes ?? '', groupIds: contact?.groupIds ?? [],
    profile: contact?.profile ?? { address: '', fields: [] },
    emails: contact?.emailsDetail.length ? contact.emailsDetail : [{ email: '', label: '' }],
    phones: contact?.phones.length ? contact.phones.map(phoneDraft) : [emptyPhone()],
  };
}

export function contactPayload(draft: ContactDraft) {
  if (draft.profile.fields.some((field) => field.kind === 'custom' && field.value.trim() && !field.label.trim())) {
    throw new Error('Enter a name for the custom field.');
  }
  const phones = draft.phones.flatMap((phone) => {
    if (!phone.value.trim()) return [];
    if (phone.legacy === phone.value) return [{ label: phone.label, value: phone.value }];
    const parsed = parsePhoneNumberFromString(phone.value, { defaultCountry: phone.country, extract: false });
    if (!parsed?.isPossible() || parsed.ext) throw new Error('Enter a complete phone number or choose its country code.');
    return [{ label: phone.label, value: parsed.number }];
  });
  const { autoCreated: _autoCreated, ...contact } = draft;
  return { ...contact, phones, emails: draft.emails.filter((email) => email.email.trim()) };
}

const regionNames = new Intl.DisplayNames(['en'], { type: 'region' });
const countries = getCountries().map((code) => ({
  code, name: regionNames.of(code) ?? code, dial: getCountryCallingCode(code),
  flag: String.fromCodePoint(...[...code].map((letter) => 127397 + letter.charCodeAt(0))),
})).sort((a, b) => a.code === 'AU' ? -1 : b.code === 'AU' ? 1 : a.name.localeCompare(b.name));
const byCountry = new Map(countries.map((country) => [country.code, country]));
const day = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
const directions = { received: 'Email received', sent: 'Email sent', other: 'Email with contact' };

function PhoneControl({ phone, index, onChange, onRemove }: {
  phone: PhoneDraft; index: number; onChange: (value: PhoneDraft) => void; onRemove: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState('');
  const trigger = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const selected = byCountry.get(phone.country)!;
  const close = () => { setOpen(false); trigger.current?.focus(); };
  useEffect(() => { if (open) search.current?.focus(); }, [open]);

  const q = term.trim().toLowerCase();
  return <div className="contact-editor-entry">
    <div className="contact-phone-group">
      <div className="contact-country" onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }} onKeyDown={(event) => {
        if (open && event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); }
      }}>
        <button ref={trigger} type="button" className="contact-country-trigger" aria-label={`Country code for phone number ${index + 1}`}
          aria-expanded={open} title={selected.name} onClick={() => { setTerm(''); setOpen(!open); }}>
          <span aria-hidden="true">{selected.flag}</span> +{selected.dial} <span aria-hidden="true">⌄</span>
        </button>
        {open && <div className="contact-country-picker">
          <label className="contacts-search"><SearchIcon size={14} /><input ref={search} className="text-input" type="search"
            aria-label="Search countries or dialing codes" placeholder="Search countries…" value={term} onChange={(event) => setTerm(event.target.value)} /></label>
          <div className="contact-country-results">
            {countries.filter((country) => `${country.name} ${country.code} +${country.dial}`.toLowerCase().includes(q)).map((country) =>
              <button key={country.code} type="button" className="btn ghost" aria-pressed={country.code === phone.country}
                onClick={() => { onChange({ ...phone, country: country.code, legacy: undefined }); close(); }}>
                <span aria-hidden="true">{country.flag}</span> {country.name} <small>+{country.dial}</small>
              </button>)}
          </div>
        </div>}
      </div>
      <input className="text-input contact-phone-input" type="tel" inputMode="tel" autoComplete="tel-national"
        aria-label={`Phone number ${index + 1}`} placeholder={phone.country === 'AU' ? '0412 345 678' : 'Local number'}
        value={phone.value} onChange={(event) => onChange({ ...phone, value: event.target.value })} />
    </div>
    <select className="text-input contact-entry-type" aria-label={`Phone type ${index + 1}`} value={phone.label}
      onChange={(event) => onChange({ ...phone, label: event.target.value })}>
      <option value="mobile">Mobile</option><option value="work">Work</option><option value="home">Home</option><option value="other">Other</option>
    </select>
    <button type="button" className="icon-btn" aria-label={`Remove phone number ${index + 1}`} onClick={onRemove}><TrashIcon size={15} /></button>
  </div>;
}

function InteractionHistory({ id, initial }: { id: number; initial?: ContactDetail }) {
  const [history, setHistory] = useState<ContactDetail | undefined>(initial);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    void api.get<ContactDetail>(`/api/contacts/${id}/detail`).then((detail) => {
      if (live) { setHistory(detail); setFailed(false); }
    }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [id, attempt]);

  const contact = history?.contact;
  const all = contact?.emails.length ? `/mail/unified/search?q=${encodeURIComponent(`contact:${contact.emails.join(',')}`)}` : null;
  return <section className="contact-editor-history">
    <details open>
      <summary>Interaction history</summary>
      {contact && <p className="contact-history-meta">Last interaction {contact.lastInteractionAt ? day.format(new Date(contact.lastInteractionAt)) : '—'} · sent {contact.sentCount} · received {contact.receivedCount}</p>}
      {!history && (failed
        ? <button className="btn ghost" type="button" onClick={() => { setFailed(false); setAttempt(attempt + 1); }}>Retry history</button>
        : <p role="status">Loading interaction history…</p>)}
      {history && (!history.conversations.length ? <p>No recent messages found.</p> :
        <ol className="contact-timeline">{history.conversations.map((item) =>
          <li key={item.id}>
            <a href={`/mail/msg/${item.id}`} onClick={(event) => { event.preventDefault(); navigate(`/mail/msg/${item.id}`); }}
              title={item.subject || '(no subject)'}>
              <EnvelopeIcon size={14} /><span>{day.format(new Date(item.date))} · {directions[item.direction] ?? directions.other} · <strong>{item.subject || '(no subject)'}</strong></span>
            </a>
          </li>)}</ol>)}
    </details>
    {all && <a className="contact-history-all" href={all} onClick={(event) => { event.preventDefault(); navigate(all); }}>View all <ExternalIcon size={13} /></a>}
  </section>;
}

export default function ContactEditor({ draft, setDraft, groups, mailboxOptions, initialHistory, avatar, busy, close, save, remove, createGroup }: {
  draft: ContactDraft; setDraft: Dispatch<SetStateAction<ContactDraft | null>>; groups: ApiContactGroup[];
  mailboxOptions: ReactNode; initialHistory?: ContactDetail; avatar: ReactNode; busy: boolean;
  close: () => void; save: () => void; remove: () => void; createGroup: (name: string) => Promise<number>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const noteInput = useRef<HTMLTextAreaElement>(null);
  const [noteOpen, setNoteOpen] = useState(false);
  const [tagName, setTagName] = useState('');
  const [addingTag, setAddingTag] = useState(false);
  const [fieldOpen, setFieldOpen] = useState(false);

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    heading.current?.focus();
    return () => element?.close();
  }, []);
  useEffect(() => { if (noteOpen) noteInput.current?.focus(); }, [noteOpen]);

  const patch = (value: Partial<ContactDraft>) => setDraft({ ...draft, ...value });
  const updateField = (index: number, value: Partial<ApiContactField>) => patch({
    profile: { ...draft.profile, fields: draft.profile.fields.map((field, i) => i === index ? { ...field, ...value } : field) },
  });
  const addField = (kind: ContactFieldKind) => {
    patch({ profile: { ...draft.profile, fields: [...draft.profile.fields, { kind, label: kind === 'custom' ? '' : CONTACT_FIELDS[kind], value: '' }] } });
    setFieldOpen(false);
  };
  const addGroup = async () => {
    if (!tagName.trim() || addingTag) return;
    setAddingTag(true);
    try {
      const existing = groups.find((group) => group.name.toLowerCase() === tagName.trim().toLowerCase());
      const id = existing?.id ?? await createGroup(tagName.trim());
      setDraft((current) => current ? { ...current, groupIds: [...new Set([...current.groupIds, id])] } : current);
      setTagName('');
    } catch (error) { toast(error instanceof Error ? error.message : 'Could not create group', 'error'); }
    finally { setAddingTag(false); }
  };
  const submit = (event: FormEvent) => { event.preventDefault(); save(); };

  return createPortal(
    <dialog ref={dialog} className="contact-editor" aria-labelledby="contact-editor-title"
      onCancel={(event) => { event.preventDefault(); if (!busy) close(); }}
      onClick={(event) => { if (event.target === event.currentTarget && !busy) close(); }}>
      <form onSubmit={submit}>
        <header className="contact-editor-header">
          <h2 ref={heading} tabIndex={-1} id="contact-editor-title">{draft.id ? 'Edit contact' : 'Add contact'}</h2>
          {draft.autoCreated && <span className="contact-auto-badge">Collected Contacts</span>}
          <button className="icon-btn" type="button" aria-label="Close contact editor" disabled={busy} onClick={close}><CloseIcon size={19} /></button>
        </header>
        <div className="contact-editor-body">
          <div className="contact-editor-profile">
            {avatar}
            <div>
              <label className="field">Full name<input id="contact-name" className="text-input" autoComplete="name" value={draft.displayName} onChange={(event) => patch({ displayName: event.target.value })} /></label>
              <label className="field">Company<input className="text-input" autoComplete="organization" value={draft.org} onChange={(event) => patch({ org: event.target.value })} /></label>
            </div>
          </div>

          <section className="contact-editor-field" aria-label="Email addresses">
            <h3>Email</h3>
            {draft.emails.map((email, index) => <div className="contact-editor-entry" key={index}>
              <input className="text-input" type="email" autoComplete="email" aria-label={`Email address ${index + 1}`}
                placeholder="name@example.com" value={email.email} onChange={(event) => patch({ emails: draft.emails.map((item, i) => i === index ? { ...item, email: event.target.value } : item) })} />
              <select className="text-input contact-entry-type" value={email.label} aria-label={`Email type ${index + 1}`}
                onChange={(event) => patch({ emails: draft.emails.map((item, i) => i === index ? { ...item, label: event.target.value } : item) })}>
                <option value="">Type</option><option value="work">Work</option><option value="home">Home</option><option value="other">Other</option>
              </select>
              <button className="icon-btn" type="button" aria-label={`Remove email address ${index + 1}`} onClick={() => patch({ emails: draft.emails.filter((_, i) => i !== index) })}><TrashIcon size={15} /></button>
            </div>)}
            <button className="contact-editor-add" type="button" onClick={() => patch({ emails: [...draft.emails, { email: '', label: '' }] })}>+ Add email</button>
          </section>

          <section className="contact-editor-field" aria-label="Phone numbers">
            <h3>Phone number</h3>
            {draft.phones.map((phone, index) => <PhoneControl key={index} phone={phone} index={index}
              onChange={(value) => patch({ phones: draft.phones.map((item, i) => i === index ? value : item) })}
              onRemove={() => patch({ phones: draft.phones.filter((_, i) => i !== index) })} />)}
            <button className="contact-editor-add" type="button" onClick={() => patch({ phones: [...draft.phones, emptyPhone()] })}>+ Add phone</button>
          </section>

          <label className="field">Mailbox
            <select className="text-input" value={draft.accountId ?? ''} onChange={(event) => patch({ accountId: Number(event.target.value) || null })}>
              <option value="">Unassigned</option>{mailboxOptions}
            </select>
          </label>

          <section className="contact-editor-field" aria-label="Groups and tags">
            <h3>Groups &amp; Tags</h3>
            <div className="contact-editor-tags">
              <details className="contact-tag-picker">
                <summary>+ Add tag</summary>
                <div className="contact-tag-options">
                  {groups.filter((group) => !draft.groupIds.includes(group.id)).map((group) => <button key={group.id} className="btn ghost" type="button"
                    onClick={() => patch({ groupIds: [...draft.groupIds, group.id] })}>{group.name}</button>)}
                  <div className="contact-editor-entry">
                    <input className="text-input" placeholder="New tag name" aria-label="New tag name" value={tagName} onChange={(event) => setTagName(event.target.value)} />
                    <button className="btn" type="button" disabled={!tagName.trim() || addingTag} onClick={() => void addGroup()}>Create</button>
                  </div>
                </div>
              </details>
              {groups.filter((group) => draft.groupIds.includes(group.id)).map((group) => <button className="contact-edit-tag" type="button" key={group.id}
                aria-label={`Remove tag ${group.name}`} onClick={() => patch({ groupIds: draft.groupIds.filter((id) => id !== group.id) })}>{group.name} ×</button>)}
            </div>
          </section>

          <label className="field">Address<input className="text-input" autoComplete="street-address" placeholder="Street, suburb, state, postcode"
            value={draft.profile.address} onChange={(event) => patch({ profile: { ...draft.profile, address: event.target.value } })} /></label>
          {draft.profile.fields.map((field, index) => <section key={index} className="contact-editor-field">
            {field.kind === 'custom' && <label className="field">Field name<input className="text-input" value={field.label}
              onChange={(event) => updateField(index, { label: event.target.value })} /></label>}
            <label>{field.kind === 'custom' ? 'Custom value' : CONTACT_FIELDS[field.kind]}</label>
            <div className="contact-editor-entry">
              <input className="text-input" type={field.kind === 'birthday' ? 'date' : 'text'}
                aria-label={field.kind === 'custom' ? 'Custom value' : CONTACT_FIELDS[field.kind]}
                value={field.value} onChange={(event) => updateField(index, { value: event.target.value })} />
              <button className="icon-btn" type="button" aria-label={`Remove ${field.label || CONTACT_FIELDS[field.kind]}`} onClick={() => patch({
                profile: { ...draft.profile, fields: draft.profile.fields.filter((_, i) => i !== index) },
              })}><TrashIcon size={15} /></button>
            </div>
          </section>)}
          <div className="contact-add-fields">
            <button className="contact-editor-add" type="button" aria-expanded={fieldOpen} onClick={() => setFieldOpen(!fieldOpen)}>+ Add field ⌄</button>
            {fieldOpen && <div className="contact-field-options">{(Object.keys(CONTACT_FIELDS) as ContactFieldKind[])
              .filter((kind) => kind === 'custom' || !draft.profile.fields.some((field) => field.kind === kind))
              .map((kind) => <button key={kind} className="btn ghost" type="button" onClick={() => addField(kind)}>{CONTACT_FIELDS[kind]}</button>)}</div>}
          </div>

          <section className="message-detail-block personal-note-card contact-editor-note">
            <div className="details-card-heading"><h3><NoteIcon size={16} /> Personal note</h3>
              <button className="icon-btn note-edit" type="button" aria-label="Edit personal note" aria-expanded={noteOpen} onClick={() => setNoteOpen(!noteOpen)}><PencilIcon size={15} /></button>
            </div>
            <span className="note-privacy"><LockIcon size={12} /> Private · Only you</span>
            {noteOpen ? <textarea ref={noteInput} className="note-text" aria-label="Personal note" value={draft.notes}
              onChange={(event) => patch({ notes: event.target.value })} /> :
              <button className="personal-note-preview add-private-note" type="button" onClick={() => setNoteOpen(true)}>{draft.notes || '+ Add a private note…'}</button>}
          </section>
          <label className="checkbox-line contact-editor-status"><input type="checkbox" checked={draft.hidden} onChange={(event) => patch({ hidden: event.target.checked })} /> Inactive</label>
          {draft.id && <InteractionHistory key={draft.id} id={draft.id} initial={initialHistory} />}
        </div>
        <footer className="contact-editor-footer">
          {draft.id && <button className="btn ghost danger" type="button" disabled={busy} onClick={remove}>Delete contact</button>}
          <div>
            <button className="btn" type="button" disabled={busy} onClick={close}>Cancel</button>
            <button className="btn primary contact-save" type="submit" disabled={busy}>{draft.id ? 'Save changes' : 'Save contact'}</button>
          </div>
        </footer>
      </form>
    </dialog>,
    document.body,
  );
}
