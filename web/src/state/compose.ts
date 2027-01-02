import { create } from 'zustand';
import type { ApiTemplateRender, ApiBusiness, ComposePayload, ApiAddress, ApiEmail, ApiEmailBody, ApiIdentity, ApiTemplate } from '@seamless/shared';
import { fillTemplate } from './templates.ts';
import { api, ApiError, sendMail, releaseSendApi, undoSendApi, matchIdentity, fetchIdentities, fetchIdentitySignature, fetchBody, saveDraftApi } from '../api/client.ts';
import { useSession } from './session.ts';
import { toast, countdownToast } from '../toast.ts';

export interface Draft {
  key: string;
  identity: ApiIdentity | null;
  to: ApiAddress[];
  cc: ApiAddress[];
  bcc: ApiAddress[];
  subject: string;
  initialHtml: string;
  inReplyTo?: string;
  replyToEmailId?: string;
  draftId?: string;
  draftAccountId?: number;
  savedSnapshot?: string;
  attachments: { id: string; filename: string; size: number }[];
  track: boolean;
  perRecipientTracking: boolean;
  replyNotice?: string;        // T10.2: the mail came to a disposable address; the reply comes from the real identity
  followupDays?: number;       // T2 F-19: remind me if no reply in N days
  pgpSign?: boolean;           // T6.4 F-39
  pgpEncrypt?: boolean;
  smimeSign?: boolean;         // T6.5 F-39 (exclusive with the OpenPGP toggles)
  smimeEncrypt?: boolean;
  animateEntry?: boolean;
  inlineThread?: string;
  inlineEdited?: boolean;
  minimized: boolean;
  maximized: boolean;
}

interface ComposeState {
  windows: Draft[];
  identities: ApiIdentity[];
  businesses: ApiBusiness[];
  loadIdentities: () => Promise<void>;
  openBlank: (animateEntry?: boolean) => Promise<void>;
  openTemplate: (t: ApiTemplate) => Promise<void>;
  openReply: (email: ApiEmail, mode: 'reply' | 'replyAll' | 'forward', template?: ApiTemplate, inlineThread?: string) => Promise<void>;
  openFromPayload: (p: ComposePayload) => void;
  /** T5.4: quick reply to a lead — addressed to the lead's own email, sent as the business's identity. */
  openLead: (o: { to: ApiAddress[]; subject: string; identityId: number | null; accountId: number | null }) => Promise<void>;
  openDraft: (email: ApiEmail, body: ApiEmailBody) => Promise<void>;
  update: (key: string, patch: Partial<Draft>) => void;
  close: (key: string) => void;
}

let counter = 0;

/** The identity's signature as a replaceable block ('' when it has none or is a disposable address). */
async function signatureHtml(identity: ApiIdentity | null): Promise<string> {
  if (!identity?.id) return '';
  try { return (await fetchIdentitySignature(identity.id)).html; } catch { return ''; }
}

/** Put the signature after the first (empty) paragraph so quoted text stays below it. */
function withSignature(html: string, sig: string): string {
  if (!sig) return html;
  const m = /^<p><\/p>/.exec(html);
  return m ? `<p></p>${sig}${html.slice(m[0].length)}` : `${html}${sig}`;
}

function quoteHeader(email: ApiEmail): string {
  const from = email.from[0];
  const when = new Date(email.receivedAt).toLocaleString();
  return `On ${when}, ${esc(from?.name || from?.email || '')} &lt;${esc(from?.email ?? '')}&gt; wrote:`;
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

async function quotedBody(email: ApiEmail): Promise<string> {
  try {
    const body = await fetchBody(email.id, useSession.getState().settings.allowRemoteImages);
    const inner = body.html ?? `<p>${esc(body.text ?? '').replace(/\n/g, '<br>')}</p>`;
    return `<p></p><p>${quoteHeader(email)}</p><blockquote>${inner}</blockquote>`;
  } catch {
    return '<p></p>';
  }
}

export function showSendCountdown(result: Awaited<ReturnType<typeof sendMail>>, subject: string, sender: string, recipients: { email: string }[]): void {
  if (!result.queued || result.jobId === undefined || result.releaseAt === undefined) {
    toast('Message sent');
    return;
  }
  const { jobId, releaseAt, remainingMs } = result;
  const recipient = recipients[0]?.email || 'recipients';
  const title = subject.length > 64 ? subject.slice(0, 63) + '…' : subject || '(no subject)';
  const message = `To ${recipient}${recipients.length > 1 ? ' +' + (recipients.length - 1) : ''} · ${title} · From ${sender}`;
  countdownToast((seconds) => seconds ? `Sending in ${seconds}s · ${message}` : `Sending · ${message}`, remainingMs ?? releaseAt - Date.now(), async () => {
    try {
      const { payload } = await undoSendApi(jobId);
      useCompose.getState().openFromPayload(payload);
      toast('Send cancelled. Your message is back in the editor.');
      return true;
    } catch (error) {
      const closed = error instanceof ApiError && error.status === 409;
      toast(closed ? 'The send window has closed.' : 'Could not cancel sending the message.', 'error');
      return closed;
    }
  }, async () => {
    try {
      await releaseSendApi(jobId);
      toast('Sending message…');
      return true;
    } catch (error) {
      const closed = error instanceof ApiError && error.status === 409;
      toast(closed ? 'The send window has closed.' : 'Could not send immediately. The countdown is still active.', 'error');
      return closed;
    }
  });
}

export const useCompose = create<ComposeState>((set, get) => ({
  windows: [],
  identities: [],
  businesses: [],

  loadIdentities: async () => {
    try { set({ identities: await fetchIdentities() }); } catch { /* offline */ }
    try { set({ businesses: await api.get<ApiBusiness[]>('/api/businesses') }); } catch { /* offline */ }
  },

  openBlank: async (animateEntry = false) => {
    if (useSession.getState().mode === 'viewing') return;
    const identities = get().identities;
    const sig = await signatureHtml(identities[0] ?? null);
    set({
      windows: [...get().windows, {
        key: `c${++counter}`,
        identity: identities[0] ?? null,
        to: [], cc: [], bcc: [], subject: '', initialHtml: withSignature('<p></p>', sig),
        attachments: [], track: useSession.getState().settings.trackByDefault,
        perRecipientTracking: useSession.getState().settings.perRecipientTracking,
        animateEntry, minimized: false, maximized: false,
      }],
    });
  },

  /** Templates view → new message from a template (default From = the template's mailbox). */
  openTemplate: async (t) => {
    if (useSession.getState().mode === 'viewing') return;
    const identities = get().identities;
    const identity = (t.accountId ? identities.find((i) => i.accountId === t.accountId && !i.isAlias) : null) ?? identities[0] ?? null;
    const filled = await fillTemplate(t, { identity, to: [], subject: '' });
    if (!filled) return;
    set({
      windows: [...get().windows, {
        key: `c${++counter}`,
        identity,
        to: [], cc: [], bcc: [], subject: filled.subject, initialHtml: filled.html,
        attachments: [], track: useSession.getState().settings.trackByDefault,
        perRecipientTracking: useSession.getState().settings.perRecipientTracking,
        minimized: false, maximized: false,
      }],
    });
  },

  /** Undo send: put a held message back into a compose window exactly as it was. */
  openFromPayload: (p) => {
    if (useSession.getState().mode === 'viewing') return;
    const identities = get().identities;
    const identity = identities.find((i) => p.identityId !== undefined && i.id === p.identityId)
      ?? identities.find((i) => i.accountId === p.accountId && i.email.toLowerCase() === p.fromEmail.toLowerCase())
      ?? identities.find((i) => i.accountId === p.accountId) ?? identities[0] ?? null;
    set({
      windows: [...get().windows, {
        key: `c${++counter}`, identity,
        to: p.to, cc: p.cc, bcc: p.bcc, subject: p.subject, initialHtml: p.html,
        inReplyTo: p.inReplyTo, replyToEmailId: p.replyToEmailId, draftId: p.draftId,
        attachments: p.attachmentIds.map((id, index) =>
          p.attachments?.find((attachment) => attachment.id === id) ?? { id, filename: `Attachment ${index + 1}`, size: 0 }),
        track: p.track, perRecipientTracking: !!p.perRecipientTracking, followupDays: p.followupDays,
        pgpSign: p.pgpSign, pgpEncrypt: p.pgpEncrypt, smimeSign: p.smimeSign, smimeEncrypt: p.smimeEncrypt,
        minimized: false, maximized: false,
      }],
    });
  },

  openLead: async (o) => {
    if (useSession.getState().mode === 'viewing') return;
    const identities = get().identities;
    const identity = (o.identityId ? identities.find((i) => i.id === o.identityId) : null)
      ?? (o.accountId ? identities.find((i) => i.accountId === o.accountId && !i.isAlias) : null) ?? identities[0] ?? null;
    const sig = await signatureHtml(identity);
    set({
      windows: [...get().windows, {
        key: `c${++counter}`, identity, to: o.to, cc: [], bcc: [], subject: o.subject, initialHtml: withSignature('<p></p>', sig),
        attachments: [], track: useSession.getState().settings.trackByDefault,
        perRecipientTracking: useSession.getState().settings.perRecipientTracking,
        minimized: false, maximized: false,
      }],
    });
  },

  openReply: async (email, mode, template, inlineThread) => {
    if (useSession.getState().mode === 'viewing') return;
    let identity: ApiIdentity | null = null;
    let viaDisposable = email.disposable?.address;
    try {
      const match = await matchIdentity(email.id);
      identity = match;
      viaDisposable = match.viaDisposable ?? viaDisposable;
    } catch {
      identity = get().identities.find((sender) => sender.email.toLowerCase() !== viaDisposable?.toLowerCase()) ?? null;
    }
    const own = new Set<string>();
    for (const i of get().identities) own.add(i.email.toLowerCase());

    let to: ApiAddress[] = [];
    let cc: ApiAddress[] = [];
    let subject = email.subject;
    if (mode === 'forward') {
      subject = /^fwd:/i.test(subject) ? subject : `Fwd: ${subject}`;
    } else {
      subject = /^re:/i.test(subject) ? subject : `Re: ${subject}`;
      const replyTarget = email.replyTo.length > 0 ? email.replyTo : email.from;
      to = replyTarget.filter((a) => !own.has(a.email.toLowerCase()));
      if (to.length === 0) to = email.to; // replying to yourself
      if (mode === 'replyAll') {
        const seen = new Set(to.map((a) => a.email.toLowerCase()));
        cc = [...email.to, ...email.cc].filter((a) => {
          const lc = a.email.toLowerCase();
          if (own.has(lc) || seen.has(lc)) return false;
          seen.add(lc);
          return true;
        });
      }
    }

    let html = withSignature(await quotedBody(email), await signatureHtml(identity));
    if (template && mode !== 'forward') {
      try {
        const r = await api.post<ApiTemplateRender>(`/api/templates/${template.id}/render`, { emailId: email.id, identityId: identity?.id });
        html = `${r.html}${html}`;
        if (r.note) toast(r.note);
        // confirm-free send: safe template, fully rendered, goes through the normal undo-send path
        if (template.sendDirect && r.canSendDirect && identity && to.length > 0) {
          const res = await sendMail({
            accountId: identity.accountId, fromEmail: identity.email, identityId: identity.id, to, cc, bcc: [], subject,
            html, inReplyTo: email.messageId ?? undefined, replyToEmailId: email.id, attachmentIds: [], track: false, quickReplyId: template.id,
          });
          showSendCountdown(res, subject, identity.email, [...to, ...cc]);
          return;
        }
      } catch (e: any) { toast(e?.message ?? 'Could not fill the template', 'error'); }
    }
    set({
      windows: [...get().windows, {
        key: `c${++counter}`,
        identity,
        to, cc, bcc: [], subject,
        initialHtml: html,
        inReplyTo: mode === 'forward' ? undefined : email.messageId ?? undefined,
        replyToEmailId: mode === 'forward' ? undefined : email.id,
        draftAccountId: email.accountId,
        inlineThread,
        replyNotice: viaDisposable ? `This message arrived at the disposable address ${viaDisposable}. Check From before sending your reply.` : undefined,
        attachments: [],
        track: useSession.getState().settings.trackByDefault,
        perRecipientTracking: useSession.getState().settings.perRecipientTracking,
        minimized: false, maximized: false,
      }],
    });
  },

  openDraft: async (email, body) => {
    if (useSession.getState().mode === 'viewing') return;
    const existing = get().windows.find((draft) => draft.draftId === email.id);
    if (existing) { get().update(existing.key, { minimized: false }); return; }
    let identity: ApiIdentity | null = null;
    const fromAddr = email.from[0]?.email?.toLowerCase();
    identity = get().identities.find((i) => i.email.toLowerCase() === fromAddr) ?? get().identities[0] ?? null;
    set({
      windows: [...get().windows, {
        key: `c${++counter}`,
        identity,
        to: email.to, cc: email.cc, bcc: [],
        subject: email.subject,
        initialHtml: body.html ?? `<p>${esc(body.text ?? '').replace(/\n/g, '<br>')}</p>`,
        draftId: email.id,
        draftAccountId: email.accountId,
        inReplyTo: body.headers.inReplyTo,
        attachments: [],
        // the draft remembers its tracking toggle (X-Seamless-Track)
        track: body.headers.seamlessTrack ?? useSession.getState().settings.trackByDefault,
        perRecipientTracking: useSession.getState().settings.perRecipientTracking,
        minimized: false, maximized: false,
      }],
    });
  },

  update: (key, patch) => {
    set({ windows: get().windows.map((w) => (w.key === key ? { ...w, ...patch } : w)) });
  },

  close: (key) => {
    draftSaves.delete(key);
    set({ windows: get().windows.filter((w) => w.key !== key) });
  },
}));

type DraftSave = { data: ComposePayload; snapshot: string; id: string; request?: Promise<void> };
const draftSaves = new Map<string, DraftSave>();

/** Retry an unconfirmed revision with the same ID before writing newer content. */
export async function finishDraftSave(key: string): Promise<void> {
  const save = draftSaves.get(key);
  const draft = useCompose.getState().windows.find((entry) => entry.key === key);
  if (!save || !draft) return;
  if (!save.request) {
    save.request = saveDraftApi({ ...save.data, draftId: draft.draftId }, save.id).then(({ draftId }) => {
      if (!draftId) throw new Error('The server did not return a saved draft ID');
      useCompose.getState().update(key, { draftId, savedSnapshot: save.snapshot });
      draftSaves.delete(key);
    }).catch((error) => {
      save.request = undefined;
      throw error;
    });
  }
  await save.request;
}

export async function autosaveDraft(key: string, data: ComposePayload, snapshot: string): Promise<void> {
  while (draftSaves.has(key)) await finishDraftSave(key);
  const draft = useCompose.getState().windows.find((entry) => entry.key === key);
  if (!draft || draft.savedSnapshot === snapshot) return;
  const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');
  draftSaves.set(key, { data, snapshot, id });
  await finishDraftSave(key);
}
