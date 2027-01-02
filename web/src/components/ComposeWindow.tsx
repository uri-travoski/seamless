import { useSession } from '../state/session.ts';
import { Fragment, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { DragEvent, ReactNode } from 'react';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import Link from '@tiptap/extension-link';
import TextStyle from '@tiptap/extension-text-style';
import { Color } from '@tiptap/extension-color';
import Highlight from '@tiptap/extension-highlight';
import TextAlign from '@tiptap/extension-text-align';
import Image from '@tiptap/extension-image';
import Placeholder from '@tiptap/extension-placeholder';
import { renderTemplate, hasRecipientTokens, type ApiIdentity, type ComposePayload, type ApiTemplate } from '@seamless/shared';
import { useTemplates, fillTemplate } from '../state/templates.ts';
import { NO_AUTOFILL } from '../state/ui.ts';
import { autosaveDraft, finishDraftSave, showSendCountdown, useCompose, type Draft } from '../state/compose.ts';
import { FollowupChoices } from './FollowupMenu.tsx';
import AddressField from './AddressField.tsx';
import { useMail } from '../state/mail.ts';
import { actions } from '../state/actions.ts';
import { Node as TipNode } from '@tiptap/core';
import { checkCompose, fetchIdentitySignature, sendMail, scheduleMail, uploadFile, api } from '../api/client.ts';
import { toast } from '../toast.ts';
import {
  MinimizeIcon, MaximizeIcon, RestoreIcon, CloseIcon, UndoIcon, RedoIcon, BoldIcon, ItalicIcon,
  UnderlineIcon, StrikethroughIcon, HighlightIcon, BulletListIcon, NumberedListIcon,
  AlignLeftIcon, AlignCenterIcon, AlignRightIcon, LinkIcon, ImageIcon, ClearFormatIcon, AttachIcon, SparkleIcon, EyeIcon, EyeSlashIcon, MoreToolsIcon, TrashIcon,
  ScheduledIcon, CaretDownIcon, CaretUpIcon, TemplateIcon, KebabIcon, AlarmIcon,
} from '../icons.tsx';
import { IconContext, Smiley } from '@phosphor-icons/react';
import { ShieldIcon, LockIcon, SealCheckIcon, LockKeyIcon } from '../icons.tsx';

interface QuickTime { label: string; at: number }

function quickScheduleTimes(): QuickTime[] {
  const now = new Date();
  const out: QuickTime[] = [];
  const fmt = (d: Date) => d.toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  const inHour = new Date(now.getTime() + 3_600_000);
  out.push({ label: `In 1 hour · ${fmt(inHour)}`, at: inHour.getTime() });
  const evening = new Date(now); evening.setHours(18, 0, 0, 0);
  if (evening.getTime() > now.getTime() + 1_800_000) out.push({ label: `This evening · ${fmt(evening)}`, at: evening.getTime() });
  const tomorrow = new Date(now); tomorrow.setDate(now.getDate() + 1); tomorrow.setHours(8, 0, 0, 0);
  out.push({ label: `Tomorrow morning · ${fmt(tomorrow)}`, at: tomorrow.getTime() });
  const monday = new Date(now); const add = ((8 - monday.getDay()) % 7) || 7; monday.setDate(now.getDate() + add); monday.setHours(8, 0, 0, 0);
  out.push({ label: `Monday morning · ${fmt(monday)}`, at: monday.getTime() });
  return out;
}

function fmtSize(bytes: number): string {
  return bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(0)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** The signature block: a div marked data-seamless-signature so it survives the editor and can be swapped. */
const SignatureBlock = TipNode.create({
  name: 'signatureBlock',
  group: 'block',
  content: 'block+',
  defining: true,
  parseHTML() { return [{ tag: 'div[data-seamless-signature]' }]; },
  renderHTML() { return ['div', { 'data-seamless-signature': '' }, 0]; },
});

/** Replace (or append) the signature block in editor html. */
function swapSignature(html: string, sig: string): string {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  const cur = doc.body.querySelector('[data-seamless-signature]');
  const tpl = doc.createElement('template');
  tpl.innerHTML = sig;
  if (cur) { if (sig) cur.replaceWith(tpl.content); else cur.remove(); }
  else if (sig) doc.body.appendChild(tpl.content);
  return doc.body.innerHTML;
}

export type InlineReplyAction =
  | { kind: 'formatting' | 'emoji' }
  | { kind: 'attachments'; files: File[] }
  | { kind: 'image'; file: File };

export default function ComposeWindow({ draft, inline = false, initialAction }: {
  draft: Draft; inline?: boolean; initialAction?: InlineReplyAction;
}) {
  const update = useCompose((s) => s.update);
  const close = useCompose((s) => s.close);
  const identities = useCompose((s) => s.identities);
  const businesses = useCompose((s) => s.businesses);
  const [showCc, setShowCc] = useState(draft.cc.length > 0);
  const [showBcc, setShowBcc] = useState(draft.bcc.length > 0);
  const [alignOpen, setAlignOpen] = useState(false);
  const [toolsMore, setToolsMore] = useState(false);
  const [formattingOpen, setFormattingOpen] = useState(() =>
    initialAction?.kind === 'formatting' || localStorage.getItem('seamless:compose-formatting') === 'expanded');
  const toggleFormatting = () => {
    const expanded = !formattingOpen;
    setFormattingOpen(expanded);
    setAlignOpen(false);
    localStorage.setItem('seamless:compose-formatting', expanded ? 'expanded' : 'collapsed');
  };
  const formattingId = useId();
  const viewingMode = useSession((s) => s.mode === 'viewing');
  const [sending, setSending] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [failedSnapshot, setFailedSnapshot] = useState<string | null>(null);
  const [changingSender, setChangingSender] = useState(false);
  const draftBusy = sending || discarding || savingDraft || changingSender;
  const [uploading, setUploading] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(initialAction?.kind === 'emoji');
  const [aiBusy, setAiBusy] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [customDt, setCustomDt] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const uploadsInFlight = useRef(0);
  const dragDepth = useRef(0);
  const [draggingFiles, setDraggingFiles] = useState(false);
  const templates = useTemplates((s) => s.list);
  const [tplOpen, setTplOpen] = useState(false);
  const [tplFilter, setTplFilter] = useState('');
  const [moreOpen, setMoreOpen] = useState(false);
  const [fuOpen, setFuOpen] = useState(false);
  useEffect(() => { if (!useTemplates.getState().loaded) void useTemplates.getState().refresh(); }, []);

  // latest draft for the editor's key handler (it's created once)
  const draftRef = useRef(draft);
  draftRef.current = draft;

  /** Insert a template at the cursor (subject too, if empty). */
  const insertTemplate = async (t: ApiTemplate, replaceRange?: { from: number; to: number }) => {
    const d = draftRef.current;
    const filled = await fillTemplate(t, { identity: d.identity, to: d.to, subject: d.subject });
    if (!filled || !editorRef.current) return;
    const chain = editorRef.current.chain().focus();
    if (replaceRange) chain.deleteRange(replaceRange);
    chain.insertContent(filled.html).run();
    if (!d.subject && filled.subject) update(d.key, { subject: filled.subject });
  };
  const insertRef = useRef(insertTemplate);
  insertRef.current = insertTemplate;
  const editorRef = useRef<ReturnType<typeof useEditor>>(null);

  const editor = useEditor({
    editorProps: {
      attributes: { role: 'textbox', 'aria-label': inline ? 'Reply body' : 'Message body', 'aria-multiline': 'true' },
      // ;shortcut + space / Tab / Enter expands the matching template
      handleKeyDown: (view, event) => {
        if (event.key !== ' ' && event.key !== 'Tab' && event.key !== 'Enter') return false;
        const { $from } = view.state.selection;
        const before = $from.parent.textBetween(0, $from.parentOffset, undefined, '\ufffc');
        const m = before.match(/(?:^|\s)(;[a-z0-9_-]{1,30})$/i);
        if (!m) return false;
        const t = useTemplates.getState().list.find((x) => x.shortcut === m[1].toLowerCase());
        if (!t) return false;
        event.preventDefault();
        void insertRef.current(t, { from: $from.pos - m[1].length, to: $from.pos });
        return true;
      },
    },
    extensions: [
      StarterKit,
      Underline,
      Link.configure({ openOnClick: false }),
      TextStyle,
      Color,
      Highlight.configure({ multicolor: true }),
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      Image.configure({ allowBase64: true }),
      SignatureBlock,
      Placeholder.configure({ placeholder: inline ? 'Write your reply…' : 'Write your message…' }),
    ],
    content: draft.initialHtml,
    autofocus: inline ? 'start' : false,
    onUpdate: ({ editor: activeEditor }) => {
      const current = draftRef.current;
      update(current.key, { initialHtml: activeEditor.getHTML(), ...(current.inlineThread ? { inlineEdited: true } : {}) });
    },
  });
  editorRef.current = editor;

  // T6.4 F-39: which of Sign / Encrypt are possible for this From and these recipients
  const [pgpInfo, setPgpInfo] = useState<{ needsPassphrase: boolean; canSign: boolean; signReason?: string; canEncrypt: boolean; encryptReason?: string } | null>(null);
  const [smimeInfo, setSmimeInfo] = useState<{ canSign: boolean; signReason?: string; canEncrypt: boolean; encryptReason?: string } | null>(null);
  const toKey = draft.to.map((a) => a.email).join(',') + '|' + draft.cc.map((a) => a.email).join(',') + '|' + draft.bcc.map((a) => a.email).join(',');
  useEffect(() => {
    if (!draft.identity) return;
    const t = setTimeout(() => {
      void api.post<NonNullable<typeof pgpInfo>>('/api/pgp/check', { fromEmail: draft.identity!.email, identityId: draft.identity!.id, to: draft.to, cc: draft.cc, bcc: draft.bcc })
        .then((r) => {
          setPgpInfo(r);
          const patch: Partial<Draft> = {};
          if (draft.pgpSign && !r.canSign) patch.pgpSign = false;
          if (draft.pgpEncrypt && !r.canEncrypt) patch.pgpEncrypt = false;
          if (Object.keys(patch).length) update(draft.key, patch);
        }).catch(() => setPgpInfo(null));
      void api.post<NonNullable<typeof smimeInfo>>('/api/smime/check', { fromEmail: draft.identity!.email, identityId: draft.identity!.id, to: draft.to, cc: draft.cc, bcc: draft.bcc })
        .then((r) => {
          setSmimeInfo(r);
          const patch: Partial<Draft> = {};
          if (draft.smimeSign && !r.canSign) patch.smimeSign = false;
          if (draft.smimeEncrypt && !r.canEncrypt) patch.smimeEncrypt = false;
          if (Object.keys(patch).length) update(draft.key, patch);
        }).catch(() => setSmimeInfo(null));
    }, 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toKey, draft.identity?.id, draft.identity?.email]);

  const payload = useCallback((forSend = false): ComposePayload => {
    let html = editor?.getHTML() ?? '';
    let subject = draft.subject;
    // template placeholders waiting for a recipient are filled now
    if (forSend && (hasRecipientTokens(html) || hasRecipientTokens(subject))) {
      const ctx = { recipient: draft.to[0] ?? null };
      html = renderTemplate(html, ctx, { html: true });
      subject = renderTemplate(subject, ctx);
    }
    return {
    accountId: draft.identity?.accountId ?? draft.draftAccountId ?? 0,
    fromEmail: draft.identity?.email ?? '',
    identityId: draft.identity?.id,
    to: draft.to, cc: draft.cc, bcc: draft.bcc,
    subject,
    html,
    inReplyTo: draft.inReplyTo,
    replyToEmailId: draft.replyToEmailId,
    attachmentIds: draft.attachments.map((a) => a.id),
    attachments: draft.attachments,
    followupDays: draft.followupDays,
    track: draft.track && !draft.pgpSign && !draft.pgpEncrypt && !draft.smimeSign && !draft.smimeEncrypt,
    perRecipientTracking: draft.track && draft.perRecipientTracking,
    ...(draft.pgpSign ? { pgpSign: true } : {}),
    ...(draft.pgpEncrypt ? { pgpEncrypt: true } : {}),
    ...(draft.smimeSign ? { smimeSign: true } : {}),
    ...(draft.smimeEncrypt ? { smimeEncrypt: true } : {}),
    draftId: useCompose.getState().windows.find((entry) => entry.key === draft.key)?.draftId,
  };
  }, [draft, editor]);

  const { draftId: _draftId, ...content } = payload();
  const snapshot = JSON.stringify(content);
  const dirty = draft.savedSnapshot !== undefined && draft.savedSnapshot !== snapshot;
  const draftStatus = viewingMode ? '' : failedSnapshot === snapshot && dirty
    ? 'Draft could not be saved. Your edits are still open.'
    : dirty || savingDraft ? 'Saving draft…' : draft.draftId ? 'Draft saved' : '';
  const mailbox = useMail(s => s.overview?.mailboxes.find(m => m.id === draft.identity?.accountId));
  const failed = failedSnapshot === snapshot && dirty;
  useEffect(() => {
    if (viewingMode || (!dirty && !uploading)) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [viewingMode, dirty, uploading]);
  const saveWarning = failed && !viewingMode && <div className="draft-warning" role="alert">
    <strong>Draft hasn’t synced. Keep this editor open.</strong>
    <button className="btn small" disabled={draftBusy || uploading} onClick={async () => {
      setSavingDraft(true);
      try { await autosaveDraft(draft.key, payload(), snapshot); }
      catch { toast('Draft still unsaved', 'error'); }
      finally { setSavingDraft(false); }
    }}>Retry save</button>
    <button className="btn small" onClick={async () => {
      try { await navigator.clipboard.writeText(editor?.getText() ?? ''); toast('Message text copied'); }
      catch { toast('Select the message text and copy it manually.', 'error'); }
    }}>Copy message text</button>
  </div>;
  const draftStatusLine = <span className="compose-save-status" role="status">{draftStatus}</span>;

  useLayoutEffect(() => {
    if (editor && draft.savedSnapshot === undefined) update(draft.key, { savedSnapshot: snapshot });
  }, [editor, draft.key, draft.savedSnapshot, snapshot, update]);

  useEffect(() => {
    if (!editor || viewingMode || !dirty || draftBusy || uploading) return;
    let stopped = false;
    let delay = 900;
    let timer: number;
    const save = () => {
      void autosaveDraft(draft.key, payload(), snapshot).catch(() => {
        if (!stopped) {
          setFailedSnapshot(snapshot);
          delay = Math.min(delay * 3, 15_000);
          timer = window.setTimeout(save, delay);
        }
      });
    };
    timer = window.setTimeout(save, delay);
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [editor, draft.key, viewingMode, dirty, draftBusy, uploading, snapshot, payload]);

  /** Swap the From identity and its signature block. */
  const changeIdentity = async (identity: ApiIdentity | null) => {
    update(draft.key, { identity });
    if (!editor || !identity?.id) return;
    setChangingSender(true);
    let signature = '';
    try {
      ({ html: signature } = await fetchIdentitySignature(identity.id));
    } catch {
      toast('Could not load the selected sender’s signature.', 'error');
    } finally {
      const current = useCompose.getState().windows.find((entry) => entry.key === draft.key);
      if (current?.identity?.id === identity.id && !editor.isDestroyed) {
        editor.commands.setContent(swapSignature(editor.getHTML(), signature), true);
      }
      setChangingSender(false);
    }
  };

  const confirmDelivery = () => {
    const identity = draft.identity;
    if (!identity) return false;
    const message = payload(true);
    if (!message.attachmentIds.length) {
      const body = new DOMParser().parseFromString(message.html, 'text/html');
      body.body.querySelectorAll('blockquote, [data-seamless-signature]').forEach((node) => node.remove());
      const text = `${message.subject} ${body.body.textContent ?? ''}`;
      if (/\b(?:attach(?:ed|ment|ments|ing)|enclos(?:ed|ure|ures))\b/i.test(text)
          && !window.confirm('Your message mentions an attachment. Send without attaching a file?')) return false;
    }

    const business = businesses.find((entry) => entry.id === identity.businessId);
    if (business) {
      const domain = (email: string) => email.toLowerCase().split('@').at(-1);
      const internalDomains = new Set([identity, ...identities.filter((entry) => entry.businessId === business.id)].map((entry) => domain(entry.email)));
      const external = [...new Set([...draft.to, ...draft.cc, ...draft.bcc]
        .map((person) => person.email).filter((email) => !internalDomains.has(domain(email))))];
      if (external.length && !window.confirm(`You’re sending from ${identity.email} (${business.name}) to external recipients:\n\n${external.join('\n')}\n\nContinue?`)) return false;
    }
    return true;
  };

  const doSend = async () => {
    if (!draft.identity) { toast('Add an account first (Settings > Accounts)', 'error'); return; }
    if (draft.to.length === 0) { toast('Add at least one recipient', 'error'); return; }
    if (draftBusy || uploadsInFlight.current) return;
    setSending(true);
    try {
      // wrong-business guard: you usually write to this client from another business
      if (draft.identity.id) {
        const { warnings } = await checkCompose({ identityId: draft.identity.id, to: draft.to, cc: draft.cc, bcc: draft.bcc }).catch(() => ({ warnings: [] }));
        if (warnings.length > 0) {
          const w = warnings[0];
          const switchTo = w.switchIdentityId ? identities.find((i) => i.id === w.switchIdentityId) : null;
          if (switchTo && window.confirm(`${w.message}\n\nOK = Switch to ${w.usualBusiness}\nCancel = choose "Send anyway" next`)) {
            await changeIdentity(switchTo);
            setSending(false);
            return;
          }
          if (!window.confirm(`${w.message}\n\nSend anyway?`)) { setSending(false); return; }
        }
      }
      if (!confirmDelivery()) { setSending(false); return; }
      await finishDraftSave(draft.key);
      const sendPayload = payload(true);
      if ((draft.pgpSign || draft.pgpEncrypt) && pgpInfo?.needsPassphrase) {
        const pp = window.prompt('Passphrase for your OpenPGP key (used once, not stored):');
        if (pp === null) { setSending(false); return; }
        sendPayload.pgpPassphrase = pp;
      }
      const res = await sendMail(sendPayload);
      showSendCountdown(res, draft.subject, draft.identity.email, [...draft.to, ...draft.cc, ...draft.bcc]);
      close(draft.key);
      void useMail.getState().refreshCurrent();
    } catch (e: any) {
      toast(`Send failed: ${e?.message ?? 'unknown error'}`, 'error');
      setSending(false);
    }
  };

  const doSchedule = async (at: number) => {
    if (!draft.identity) { toast('Add an account first (Settings > Accounts)', 'error'); return; }
    if (draft.to.length === 0) { toast('Add at least one recipient', 'error'); return; }
    if (!Number.isFinite(at) || at <= Date.now()) { toast('Pick a time in the future', 'error'); return; }
    if (draftBusy || uploadsInFlight.current) return;
    setScheduleOpen(false);
    setSending(true);
    try {
      if (!confirmDelivery()) { setSending(false); return; }
      await finishDraftSave(draft.key);
      await scheduleMail(payload(true), at);
      toast(`Scheduled for ${new Date(at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`);
      close(draft.key);
      void useMail.getState().refreshCurrent();
    } catch (e: any) {
      toast(`Could not schedule: ${e?.message ?? 'unknown error'}`, 'error');
      setSending(false);
    }
  };

  const doSaveDraft = async () => {
    if (viewingMode) { close(draft.key); return; }
    setSavingDraft(true);
    try {
      if (dirty) {
        await autosaveDraft(draft.key, payload(), snapshot);
        toast('Draft saved');
      } else {
        await finishDraftSave(draft.key);
      }
      close(draft.key);
    } catch (error) {
      setFailedSnapshot(snapshot);
      const reason = error instanceof Error ? error.message : 'Unknown error';
      toast(`Draft could not be saved. ${reason} Your edits are still open.`, 'error');
      setSavingDraft(false);
    }
  };

  const doDiscard = async () => {
    if (dirty && !window.confirm('Discard unsaved changes to this draft?')) return;
    setDiscarding(true);
    try {
      await finishDraftSave(draft.key);
      const savedId = useCompose.getState().windows.find((entry) => entry.key === draft.key)?.draftId;
      if (savedId) await actions.discardDraft(savedId);
      else close(draft.key);
    } catch {
      toast('Could not discard draft. Try again when connected.', 'error');
    } finally {
      setDiscarding(false);
    }
  };

  const attach = async (files: ArrayLike<File> | null) => {
    if (!files?.length || draftBusy) return;
    uploadsInFlight.current++;
    setUploading(true);
    for (const file of Array.from(files)) {
      try {
        const meta = await uploadFile(file);
        const current = useCompose.getState().windows.find((w) => w.key === draft.key);
        if (current) update(draft.key, { attachments: [...current.attachments, meta] });
      } catch {
        toast(`Upload failed: ${file.name}`, 'error');
      }
    }
    uploadsInFlight.current--;
    setUploading(uploadsInFlight.current > 0);
  };

  const saveAsTemplate = async () => {
    const name = window.prompt('Template name', draft.subject || 'New template');
    if (!name?.trim()) return;
    try {
      await useTemplates.getState().save({ name: name.trim(), subject: draft.subject, bodyHtml: editor?.getHTML() ?? '', accountId: draft.identity?.accountId ?? null, category: '' });
      toast(`Saved “${name.trim()}” to Templates`);
    } catch (e: any) { toast(e?.message ?? 'Could not save the template', 'error'); }
  };

  const aiDraft = async () => {
    if (!draft.replyToEmailId) { toast('AI draft works on replies', 'error'); return; }
    setAiBusy(true);
    try {
      const res = await api.post<{ draft: string }>('/api/ai/draft', { emailId: draft.replyToEmailId, instruction: '' });
      const paragraphs = res.draft.split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, '<br>')}</p>`).join('');
      editor?.commands.insertContentAt(0, paragraphs);
    } catch (e: any) {
      toast(e?.message ?? 'AI draft failed', 'error');
    } finally {
      setAiBusy(false);
    }
  };

  const insertImageFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => editor?.chain().focus().setImage({ src: String(reader.result) }).run();
    reader.readAsDataURL(file);
  };

  const insertImage = () => {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = 'image/*';
    input.onchange = () => {
      const file = input.files?.[0];
      if (file) insertImageFile(file);
    };
    input.click();
  };

  const fileDrag = (event: DragEvent) => event.dataTransfer.types.includes('Files');
  const dropHandlers = {
    onDragEnter: (event: DragEvent) => {
      if (!fileDrag(event)) return;
      event.preventDefault();
      dragDepth.current++;
      if (!draftBusy) setDraggingFiles(true);
    },
    onDragOver: (event: DragEvent) => {
      if (!fileDrag(event)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = draftBusy ? 'none' : 'copy';
    },
    onDragLeave: (event: DragEvent) => {
      if (!fileDrag(event)) return;
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (!dragDepth.current) setDraggingFiles(false);
    },
    onDropCapture: (event: DragEvent) => {
      if (!fileDrag(event)) return;
      event.preventDefault();
      event.stopPropagation();
      dragDepth.current = 0;
      setDraggingFiles(false);
      void attach(event.dataTransfer.files);
    },
  };

  const appliedInitialAction = useRef(false);
  useEffect(() => {
    if (!editor || !inline || !initialAction || appliedInitialAction.current) return;
    appliedInitialAction.current = true;
    if (initialAction.kind === 'attachments') void attach(initialAction.files);
    if (initialAction.kind === 'image') insertImageFile(initialAction.file);
  }, [editor, inline, initialAction]);

  const tb = (active: boolean, title: string, glyph: ReactNode, run: () => void) => (
    <button className={`icon-btn ${active ? 'active' : ''}`} title={title} aria-label={title}
      onMouseDown={(e) => e.preventDefault()} onClick={run}>{glyph}</button>
  );

  const formattingToggle = (
    <button type="button" className={`icon-btn ${formattingOpen ? 'active' : ''}`}
      aria-expanded={formattingOpen} aria-controls={formattingId}
      title="Full formatting toolbar" aria-label="Full formatting toolbar"
      onMouseDown={(event) => event.preventDefault()} onClick={toggleFormatting}>
      {formattingOpen ? <CaretUpIcon /> : <CaretDownIcon />}
    </button>
  );

  const formattingControls = (
    <>
      {formattingOpen && tb(false, 'Undo', <UndoIcon />, () => editor?.chain().focus().undo().run())}
      {formattingOpen && tb(false, 'Redo', <RedoIcon />, () => editor?.chain().focus().redo().run())}
      {formattingOpen && <span className="sep" />}
      {tb(!!editor?.isActive('bold'), 'Bold', <BoldIcon />, () => editor?.chain().focus().toggleBold().run())}
      {tb(!!editor?.isActive('italic'), 'Italic', <ItalicIcon />, () => editor?.chain().focus().toggleItalic().run())}
      {tb(!!editor?.isActive('underline'), 'Underline', <UnderlineIcon />, () => editor?.chain().focus().toggleUnderline().run())}
      {formattingOpen && <>
      {tb(!!editor?.isActive('strike'), 'Strikethrough', <StrikethroughIcon />, () => editor?.chain().focus().toggleStrike().run())}
      <input type="color" title="Text color" aria-label="Text color" onChange={(e) => editor?.chain().focus().setColor(e.target.value).run()} />
      {tb(!!editor?.isActive('highlight'), 'Highlight', <HighlightIcon />, () => editor?.chain().focus().toggleHighlight({ color: '#fff3a3' }).run())}
      <span className="sep" />
      {tb(!!editor?.isActive('bulletList'), 'Bullet list', <BulletListIcon />, () => editor?.chain().focus().toggleBulletList().run())}
      {tb(!!editor?.isActive('orderedList'), 'Numbered list', <NumberedListIcon />, () => editor?.chain().focus().toggleOrderedList().run())}
      <span className="sep" />
      <div className="label-menu">
        {(() => {
          const cur = editor?.isActive({ textAlign: 'center' }) ? 'center' : editor?.isActive({ textAlign: 'right' }) ? 'right' : 'left';
          const Cur = cur === 'center' ? AlignCenterIcon : cur === 'right' ? AlignRightIcon : AlignLeftIcon;
          return (
            <button className={`icon-btn align-btn ${alignOpen ? 'active' : ''}`} title="Alignment" aria-label="Alignment" aria-haspopup="menu" aria-expanded={alignOpen}
              onMouseDown={(e) => e.preventDefault()} onClick={() => setAlignOpen((v) => !v)}><Cur /><CaretDownIcon size={9} /></button>
          );
        })()}
        {alignOpen && (
          <div className="dropdown align-pop" role="menu">
            {([['left', 'Align left', AlignLeftIcon], ['center', 'Center', AlignCenterIcon], ['right', 'Align right', AlignRightIcon]] as const).map(([v, label, Icon]) => (
              <button key={v} className={`icon-btn ${editor?.isActive({ textAlign: v }) ? 'active' : ''}`} title={label} aria-label={label} role="menuitem"
                onMouseDown={(e) => e.preventDefault()} onClick={() => { editor?.chain().focus().setTextAlign(v).run(); setAlignOpen(false); }}><Icon /></button>
            ))}
          </div>
        )}
      </div>
      <span className="sep" />
      {tb(!!editor?.isActive('link'), 'Link', <LinkIcon />, () => {
        if (editor?.isActive('link')) { editor.chain().focus().unsetLink().run(); return; }
        const url = window.prompt('Link URL');
        if (url) editor?.chain().focus().setLink({ href: url }).run();
      })}
      {tb(false, 'Insert image', <ImageIcon />, insertImage)}
      {tb(false, 'Clear formatting', <ClearFormatIcon />, () => editor?.chain().focus().clearNodes().unsetAllMarks().run())}
      </>}
    </>
  );

  const fromSelector = (
    <select aria-label="From" disabled={draftBusy}
      value={draft.identity ? `${draft.identity.accountId}|${draft.identity.email}` : ''}
      onChange={(e) => {
        const [accountId, email] = e.target.value.split('|');
        void changeIdentity(identities.find((i) => i.accountId === Number(accountId) && i.email === email) ?? null);
      }}
    >
      {!draft.identity && <option value="">Choose a sender</option>}
      {[...businesses.map((b) => ({ key: String(b.id), label: b.name, items: identities.filter((i) => i.businessId === b.id) })),
        { key: 'none', label: '', items: identities.filter((i) => !i.businessId || !businesses.some((b) => b.id === i.businessId)) }]
        .filter((g) => g.items.length > 0)
        .map((g) => {
          const opts = g.items.map((i) => (
            <option key={`${i.accountId}|${i.email}`} value={`${i.accountId}|${i.email}`}>
              {i.name ? `${i.name} <${i.email}>` : i.email}{i.isAlias ? ' (alias)' : ''}
            </option>));
          return g.label ? <optgroup key={g.key} label={g.label}>{opts}</optgroup> : <Fragment key={g.key}>{opts}</Fragment>;
        })}
    </select>
  );

  if (inline) {
    return (
      <div className="inline-compose" aria-label="Quick reply" data-file-drop={draggingFiles || undefined} {...dropHandlers}>
        <div className="inline-compose-recipient">
          <label className="inline-compose-from">From {fromSelector}</label>
          <span>To <strong>{draft.to.map((person) => person.name || person.email).join(', ') || '—'}</strong></span>
          <button className="btn ghost small" disabled={draftBusy} onClick={() => update(draft.key, { inlineThread: undefined })}>Open in composer</button>
          <button className="icon-btn" aria-label="Close reply (saves draft)" title="Close reply (saves draft)"
            disabled={draftBusy || uploading} onClick={() => void doSaveDraft()}><CloseIcon /></button>
        </div>
        {draft.replyNotice && <p className="dim">{draft.replyNotice}</p>}
        {saveWarning}
        {draftStatusLine}
        {draft.attachments.length > 0 && <div className="compose-atts">{draft.attachments.map((file) => (
          <span className="addr-chip" key={file.id}>{file.filename}
            <button type="button" aria-label={`Remove ${file.filename}`} onClick={() => update(draft.key, { attachments: draft.attachments.filter((entry) => entry.id !== file.id) })}><CloseIcon /></button>
          </span>
        ))}</div>}
        <div className="editor-toolbar inline-formatting-toolbar" id={formattingId} role="group" aria-label="Formatting toolbar">
          {formattingControls}
          {formattingToggle}
        </div>
        <div className="inline-compose-row">
          <div className="inline-compose-editor"><EditorContent editor={editor} /></div>
          <div className="inline-compose-controls">
            <button className="icon-btn" aria-label="Attach files" title="Attach files" disabled={uploading} onClick={() => fileRef.current?.click()}><AttachIcon /></button>
            <input ref={fileRef} type="file" multiple hidden onChange={(event) => { void attach(event.target.files); event.target.value = ''; }} />
            <button className="icon-btn" aria-label="Insert emoji" title="Insert emoji" aria-expanded={emojiOpen} onClick={() => setEmojiOpen((value) => !value)}><Smiley /></button>
            {emojiOpen && <div className="inline-emoji" aria-label="Emoji choices">{['🙂', '👍', '🎉', '❤️', '🙏'].map((emoji) => (
              <button type="button" key={emoji} onClick={() => { editor?.chain().focus().insertContent(emoji).run(); setEmojiOpen(false); }}>{emoji}</button>
            ))}</div>}
            {!formattingOpen && <button className="icon-btn" aria-label="Insert image" title="Insert image" onClick={insertImage}><ImageIcon /></button>}
            <button className="btn primary" disabled={draftBusy || uploading || viewingMode || !(draft.inlineEdited || draft.attachments.length)} onClick={() => void doSend()}>{sending ? 'Sending…' : 'Send'}</button>
            <button className="btn" disabled={draftBusy} onClick={() => void doDiscard()}>Discard</button>
          </div>
        </div>
      </div>
    );
  }

  if (draft.minimized) {
    return (
      <IconContext.Provider value={{ weight: 'regular', size: 16 }}>
      <div className="compose-win minimized">
        <div className="compose-head" onClick={() => update(draft.key, { minimized: false })}>
          <span className="t">{draft.subject || 'New message'}</span>
          <button className="icon-btn" onClick={(e) => { e.stopPropagation(); void doSaveDraft(); }} title="Close (saves draft)" disabled={draftBusy || uploading}><CloseIcon /></button>
        </div>
      </div>
      </IconContext.Provider>
    );
  }

  const cryptoActive = !!(draft.pgpSign || draft.pgpEncrypt || draft.smimeSign || draft.smimeEncrypt);
  const cryptoShown = toolsMore || cryptoActive;
  const tracked = draft.track && !cryptoActive;

  return (
    <IconContext.Provider value={{ weight: 'regular', size: 16 }}>
    <div className={`compose-win ${draft.maximized ? 'maximized' : ''}`} data-animate-entry={draft.animateEntry || undefined}
      data-file-drop={draggingFiles || undefined} {...dropHandlers}>
      <div className="compose-head" onClick={() => update(draft.key, { minimized: true })}>
        <span className="t">{draft.subject || 'New message'}</span>
        <button className="icon-btn" title="Minimise" onClick={(e) => { e.stopPropagation(); update(draft.key, { minimized: true }); }}><MinimizeIcon /></button>
        <button className="icon-btn" title={draft.maximized ? 'Restore' : 'Maximise'} onClick={(e) => { e.stopPropagation(); update(draft.key, { maximized: !draft.maximized }); }}>{draft.maximized ? <RestoreIcon /> : <MaximizeIcon />}</button>
        <button className="icon-btn" title="Close (saves draft)" disabled={draftBusy || uploading} onClick={(e) => { e.stopPropagation(); void doSaveDraft(); }}><CloseIcon /></button>
      </div>
      <div className="compose-body">
        <div className="compose-row sender-identity">
          <span className="lbl">From</span>
          {mailbox && <span className="identity-badge" title={mailbox.email}><span className="acct-dot" style={{background:mailbox.color}} />{mailbox.name || mailbox.email}</span>}
          {(() => {
            const biz = businesses.find((b) => b.id === draft.identity?.businessId);
            return biz ? <span className="biz-chip" title={biz.name} style={{ background: biz.brandColor }} /> : null;
          })()}
          {fromSelector}
          {!showCc && <button className="cc-toggle" onClick={() => setShowCc(true)}>Cc</button>}
          {!showBcc && <button className="cc-toggle" onClick={() => setShowBcc(true)}>Bcc</button>}
        </div>
        {draft.replyNotice && <div className="compose-notice dim" role="note">{draft.replyNotice}</div>}
        <AddressFieldWrapper draft={draft} field="to" label="To" autoFocus={!draft.replyToEmailId} />
        {showCc && <AddressFieldWrapper draft={draft} field="cc" label="Cc" />}
        {showBcc && <AddressFieldWrapper draft={draft} field="bcc" label="Bcc" />}
        <div className="compose-row">
          <span className="lbl">Subject</span>
          <input value={draft.subject} onChange={(e) => update(draft.key, { subject: e.target.value })} placeholder="Subject" aria-label="Subject" />
        </div>

        <div className="editor-toolbar" id={formattingId} role="group" aria-label="Formatting toolbar">
          {formattingControls}
          {formattingToggle}
          <button className={`icon-btn ${cryptoShown ? 'active' : ''}`} title={cryptoShown ? 'Hide signing and encryption' : 'More: signing and encryption'} aria-pressed={cryptoShown}
            onMouseDown={(e) => e.preventDefault()} onClick={() => setToolsMore((v) => !v)}><MoreToolsIcon /></button>
          {cryptoShown && (<>
          <span className="sep" />
          <button className={`icon-btn pgp-toggle ${draft.pgpSign ? 'active' : ''}`} aria-pressed={!!draft.pgpSign} disabled={!pgpInfo?.canSign && !draft.pgpSign}
            title={pgpInfo && !pgpInfo.canSign ? (pgpInfo.signReason ?? 'Signing is not available') : draft.pgpSign ? 'OpenPGP signature ON (click to turn off)' : 'Sign with OpenPGP'}
            onMouseDown={(e) => e.preventDefault()} onClick={() => update(draft.key, { pgpSign: !draft.pgpSign, ...(!draft.pgpSign ? { smimeSign: false, smimeEncrypt: false } : {}) })}>
            <ShieldIcon weight={draft.pgpSign ? 'fill' : 'regular'} />
          </button>
          <button className={`icon-btn pgp-toggle ${draft.pgpEncrypt ? 'active' : ''}`} aria-pressed={!!draft.pgpEncrypt} disabled={!pgpInfo?.canEncrypt && !draft.pgpEncrypt}
            title={pgpInfo && !pgpInfo.canEncrypt ? (pgpInfo.encryptReason ?? 'Encryption is not available') : draft.pgpEncrypt ? 'OpenPGP encryption ON (click to turn off)' : 'Encrypt with OpenPGP'}
            onMouseDown={(e) => e.preventDefault()} onClick={() => update(draft.key, { pgpEncrypt: !draft.pgpEncrypt, ...(!draft.pgpEncrypt ? { smimeSign: false, smimeEncrypt: false } : {}) })}>
            <LockIcon weight={draft.pgpEncrypt ? 'fill' : 'regular'} />
          </button>
          {(smimeInfo?.canSign || smimeInfo?.canEncrypt || draft.smimeSign || draft.smimeEncrypt) && (<>
            <button className={`icon-btn pgp-toggle ${draft.smimeSign ? 'active' : ''}`} aria-pressed={!!draft.smimeSign} disabled={!smimeInfo?.canSign && !draft.smimeSign}
              title={smimeInfo && !smimeInfo.canSign ? (smimeInfo.signReason ?? 'S/MIME signing is not available') : draft.smimeSign ? 'S/MIME signature ON (click to turn off)' : 'Sign with S/MIME'}
              onMouseDown={(e) => e.preventDefault()} onClick={() => update(draft.key, { smimeSign: !draft.smimeSign, ...(!draft.smimeSign ? { pgpSign: false, pgpEncrypt: false } : {}) })}>
              <SealCheckIcon weight={draft.smimeSign ? 'fill' : 'regular'} />
            </button>
            <button className={`icon-btn pgp-toggle ${draft.smimeEncrypt ? 'active' : ''}`} aria-pressed={!!draft.smimeEncrypt} disabled={!smimeInfo?.canEncrypt && !draft.smimeEncrypt}
              title={smimeInfo && !smimeInfo.canEncrypt ? (smimeInfo.encryptReason ?? 'S/MIME encryption is not available') : draft.smimeEncrypt ? 'S/MIME encryption ON (click to turn off)' : 'Encrypt with S/MIME'}
              onMouseDown={(e) => e.preventDefault()} onClick={() => update(draft.key, { smimeEncrypt: !draft.smimeEncrypt, ...(!draft.smimeEncrypt ? { pgpSign: false, pgpEncrypt: false } : {}) })}>
              <LockKeyIcon weight={draft.smimeEncrypt ? 'fill' : 'regular'} />
            </button>
          </>)}
          </>)}
        </div>

        <div className="editor-scroll">
          <EditorContent editor={editor} />
        </div>

        {draft.attachments.length > 0 && (
          <div className="compose-atts">
            {draft.attachments.map((a) => (
              <span key={a.id} className="addr-chip">
                <AttachIcon /> {a.filename} ({fmtSize(a.size)})
                <button onClick={() => update(draft.key, { attachments: draft.attachments.filter((x) => x.id !== a.id) })} aria-label="Remove attachment"><CloseIcon /></button>
              </span>
            ))}
          </div>
        )}

        {viewingMode && <div className="viewing-compose-note">Viewing mode — this copy cannot send mail. You can still save a draft.</div>}
        <div className="compose-foot">
          <div className="compose-primary">
            <div className="send-split">
              <button className="btn primary" disabled={draftBusy || uploading || viewingMode} title={viewingMode ? 'Viewing mode: mail cannot be sent' : undefined} onClick={doSend}>{sending ? 'Sending…' : 'Send'}</button>
              <button className="btn primary split-caret" disabled={draftBusy || uploading || viewingMode} title="Send later" aria-label="Send later" aria-expanded={scheduleOpen} onClick={() => setScheduleOpen((v) => !v)}><CaretDownIcon /></button>
              {scheduleOpen && (
                <div className="schedule-menu">
                  <div className="schedule-head"><ScheduledIcon /> Send later</div>
                  {quickScheduleTimes().map((q) => (
                    <button key={q.label} className="side-item" disabled={draftBusy} onClick={() => void doSchedule(q.at)}>
                      <span className="name">{q.label}</span>
                    </button>
                  ))}
                  <div className="schedule-zone dim">{Intl.DateTimeFormat().resolvedOptions().timeZone.replaceAll('_', ' ')}</div>
                  <div className="schedule-custom">
                    <input type="datetime-local" className="text-input" aria-label="Send at in your local time zone" value={customDt} onChange={(e) => setCustomDt(e.target.value)} />
                    <button className="btn" disabled={draftBusy || !(new Date(customDt).getTime() > Date.now())} onClick={() => void doSchedule(new Date(customDt).getTime())}>Schedule</button>
                  </div>
                </div>
              )}
            </div>
            <button className="btn compose-discard" title="Discard draft" aria-label="Discard draft"
              disabled={draftBusy} onClick={() => void doDiscard()}><TrashIcon /> Discard</button>
          </div>
          <div className="compose-tools">
            <button className="icon-btn" title="Attach files" onClick={() => fileRef.current?.click()}><AttachIcon /></button>
            <input ref={fileRef} type="file" multiple hidden onChange={(e) => { void attach(e.target.files); e.target.value = ''; }} />
            <div className="label-menu">
              <button className={`icon-btn ${tplOpen ? 'active' : ''}`} title="Insert template (or type ;shortcut)"
                onMouseDown={(e) => e.preventDefault()} onClick={() => { setTplOpen(!tplOpen); setMoreOpen(false); }}><TemplateIcon /></button>
              {tplOpen && (
                <div className="dropdown up tpl-pop">
                  <input className="text-input compact" type="search" name="seamless-template-filter" {...NO_AUTOFILL} autoFocus placeholder="Find a template…" value={tplFilter} onChange={(e) => setTplFilter(e.target.value)} />
                  {templates.length === 0 && <div className="menu-empty">No templates yet — make one with “Save as template” or in Templates.</div>}
                  {Object.entries(templates
                    .filter((t) => `${t.name} ${t.category} ${t.shortcut ?? ''}`.toLowerCase().includes(tplFilter.toLowerCase()))
                    .reduce<Record<string, ApiTemplate[]>>((acc, t) => { (acc[t.category || 'General'] ??= []).push(t); return acc; }, {}))
                    .map(([cat, list]) => (
                      <div key={cat}>
                        <div className="switch-head">{cat}</div>
                        {list.map((t) => (
                          <button key={t.id} className="side-item" onClick={() => { setTplOpen(false); setTplFilter(''); void insertTemplate(t); }}>
                            <span className="name">{t.name}</span>{t.shortcut && <code className="tpl-key">{t.shortcut}</code>}
                          </button>
                        ))}
                      </div>
                    ))}
                </div>
              )}
            </div>

            {draft.replyToEmailId && (
              <button className="btn ghost" disabled={aiBusy} onClick={aiDraft}><SparkleIcon /> {aiBusy ? 'Drafting…' : 'AI draft'}</button>
            )}
            <div className="grow" />
            {draft.followupDays && <span className="track-state" title="You will be reminded if nobody replies"><AlarmIcon size={14} /> Remind in {draft.followupDays}d</span>}
            {(draft.smimeSign || draft.smimeEncrypt) && <span className="track-state" title="S/MIME"><LockIcon weight="fill" size={14} /> S/MIME {draft.smimeEncrypt ? 'encrypted' : ''}{draft.smimeEncrypt && draft.smimeSign ? ' + ' : ''}{draft.smimeSign ? 'signed' : ''}</span>}
            {(draft.pgpSign || draft.pgpEncrypt) && <span className="track-state" title="OpenPGP (PGP/MIME)"><LockIcon weight="fill" size={14} /> {draft.pgpEncrypt ? 'Encrypted' : ''}{draft.pgpEncrypt && draft.pgpSign ? ' + ' : ''}{draft.pgpSign ? 'Signed' : ''}</span>}
            <button className={`track-btn ${tracked ? 'on' : 'off'}`} aria-pressed={tracked} disabled={cryptoActive}
              title={cryptoActive ? 'Encrypted or signed messages are never tracked' : tracked ? `Open tracking is ON${draft.perRecipientTracking ? ' (each recipient separately)' : ''} — click to turn it off` : 'Open tracking is OFF — click to turn it on'}
              onMouseDown={(e) => e.preventDefault()} onClick={() => update(draft.key, { track: !draft.track })}>
              {tracked ? <EyeIcon weight="fill" size={15} /> : <EyeSlashIcon size={15} />}
              <span>{tracked ? 'Tracked' : 'Not Tracked'}</span>
            </button>
            <div className="label-menu">
              <button className={`icon-btn ${moreOpen ? 'active' : ''}`} title="More options" aria-expanded={moreOpen} onClick={() => { setMoreOpen(!moreOpen); setTplOpen(false); }}><KebabIcon /></button>
              {moreOpen && (
                <div className="dropdown up">
                  <button className="side-item" onClick={() => { setMoreOpen(false); void saveAsTemplate(); }}><TemplateIcon size={15} /><span className="name">Save as template…</span></button>
                  <button className="side-item" onClick={() => setFuOpen((v) => !v)} aria-expanded={fuOpen}>
                    <AlarmIcon size={15} /><span className="name">{draft.followupDays ? `Reminder: ${draft.followupDays}d if no reply` : 'Remind me if no reply…'}</span>
                  </button>
                  {fuOpen && (
                    <div className="followup-choices">
                      <FollowupChoices current={draft.followupDays} onPick={(days) => { update(draft.key, { followupDays: days }); setFuOpen(false); setMoreOpen(false); }} />
                      {draft.followupDays && <button className="side-item" onClick={() => { update(draft.key, { followupDays: undefined }); setFuOpen(false); setMoreOpen(false); }}><span className="name">No reminder</span></button>}
                    </div>
                  )}
                  <label className="side-item checkbox-line" title="Send each recipient their own copy with its own pixel, so the open report shows who opened">
                    <input type="checkbox" checked={draft.perRecipientTracking} disabled={!draft.track}
                      onChange={(e) => update(draft.key, { perRecipientTracking: e.target.checked })} />
                    <span className="name">Track each recipient separately</span>
                  </label>
                </div>
              )}
            </div>
          </div>
          {saveWarning}
        {draftStatusLine}
        </div>
      </div>
    </div>
    </IconContext.Provider>
  );
}

function AddressFieldWrapper({ draft, field, label, autoFocus }: {
  draft: Draft; field: 'to' | 'cc' | 'bcc'; label: string; autoFocus?: boolean;
}) {
  const update = useCompose((s) => s.update);
  return (
    <AddressField label={label} value={draft[field]} autoFocus={autoFocus}
      onChange={(v) => update(draft.key, { [field]: v } as any)} />
  );
}
