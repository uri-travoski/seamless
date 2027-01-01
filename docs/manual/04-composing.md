# Composing & sending

Click **Compose** (or **Reply** / **Forward** on an open message). Compose windows dock in the corner so you can write several at once; use the header buttons to **minimize**, **maximize** to a full popup, or close (closing saves a draft). On narrow screens, the **Open composer** picker switches between open messages. **Send** and **Discard** stay together above the secondary tools. The editor shows when a draft is saving, saved, or could not be saved.

## Quick reply in a thread

In live Seamless, use **Reply to …** at the bottom of the conversation to reply to the last message. Check the **From** and **To** addresses above the reply. Use **Full formatting toolbar** to reveal more editing tools. Press **R** to start a quick reply in an open conversation. The attachment, emoji and image buttons appear once the editor opens. Choose **Reply all** or **Forward** to open the full composer. The editor grows as you type and scrolls when it reaches its height limit. When the reply is ready, choose **Send** or **Discard**. **Open in composer** opens the same reply in the full editor, where you can change recipients or use the other sending tools. Quick reply uses the usual send countdown.

## From, recipients, subject

- **From** — pick which account and identity to send as. If the account has **aliases**, they appear here too. Choose your [default sending address and format your signature](05-accounts-providers.md#default-sending-address) in **Settings > Accounts**. Changing **From** in the composer swaps in that identity’s signature.
- When you **reply**, Seamless uses the configured sending identity matching the delivery address, then checks the visible To and Cc fields. For an unconfigured address or mail on a managed disposable address, it uses another configured sender when available. Use **From** in a reply, forward, or new message to choose a different sender. See [Sending from a catch-all alias](01-getting-started.md#sending-from-a-catch-all-alias) for the setup and screenshots.
- **To / Cc / Bcc** — start typing to autocomplete from your addressbook: names, emails and organisations match, ranked by how often and how recently you have contacted someone. Press Tab, Enter or comma to take a suggestion, paste a whole list (`Name <a@b.com>, c@d.com`), or type a group name to add everyone in it. An address you have never used that looks like a known contact's (a typo) turns amber. People you send to are saved to your contacts automatically, with an Undo — see [Contacts](32-contacts.md). Click **Cc / Bcc** to reveal those fields.

## The editor

The editor starts with **bold**, **italic** and **underline**. Expand **Full formatting toolbar** for lists, links, inline images, alignment, text colour, highlights, undo and redo. Seamless remembers your choice for new messages and replies.

## Attachments

Attach files with the paperclip button, or **drag and drop** them anywhere in the compose window or quick reply. Use **×** beside a file to remove it. If a message mentions an attachment and has no files, Seamless asks before sending.

## Send, or send later

When you send from a business identity to an address outside that business’s configured sending domains, Seamless shows the sender and external recipients and asks you to confirm.

- **Send** starts the countdown when it is enabled. With the countdown off, sending starts immediately.
- The **caret** next to Send opens **Send later**: quick choices (in 1 hour, this evening, tomorrow morning, Monday) or a custom date/time in the time zone shown. Scheduled mail waits under **Scheduled** and can be edited or cancelled until it fires.

## Send countdown

After you press **Send**, Seamless counts down from 10 seconds by default. Click **Cancel** before zero to bring the message back into the editor with its recipients, body, and attachments. The progress bar shows how much time remains. Choose **Send now** to release the queued message immediately, or wait for the countdown to reach zero.

Use **Show a countdown before sending** under **Settings > Sending > Sending and snoozing** to turn it off, or choose a different **Countdown duration**. The choice applies to every mailbox you send from. Scheduled mail goes out at its scheduled time. Messages that require an OpenPGP passphrase send immediately so the passphrase stays out of the queue.

## Follow-up reminders

Ask to be told if nobody answers.

- **While writing:** the **⋮** menu in the compose window > **Remind me if no reply…** > 1, 2, 3 days, 1 week or your own
  number of days. A small "Remind in 2d" tag shows in the footer.
- **On something you already sent:** open the message in **Sent** (or right-click it) > **Remind if unanswered…**.
- When the time comes: if someone you wrote to has replied, nothing happens. Otherwise you get a **No reply from Bob**
  notification (or "Opened 3× but no reply from Bob" if you tracked it). The sent message shows a banner with
  **Follow up now** (opens a reply) and **Remind me again**.
- **Waiting for reply** lists sent messages with an active or due follow-up reminder. Sending an ordinary email alone does not put it in this view.
- Seamless matches a later message in the same thread from one of the original recipients. While the reminder is waiting, a matching reply closes it. At the deadline, Seamless checks for a reply before sending a notification. Use **Cancel reminder** in the banner or message menu to remove a reminder yourself.
- **Needs reply** is a separate, optional AI view for incoming email that may need your response.

## Track opens

The **eye** on the formatting toolbar turns open tracking on or off for this message (filled = on). It's on by default; change the default in **Settings > Sending**. Drafts and scheduled mail remember the setting.

- A tracked message shows its open counts and event history automatically under **Message Open Info** in the details sidebar. Choose **Message Open Info** in the message’s More menu to jump to this card, or **View full activity report** in the sidebar for the full report.
- Opens show as **👁 N** on your sent mail. Click it (or the notification) for the **open report**: all recorded requests and estimated opens, first and last open, devices, a timeline, and every open with time in your selected zone, client and IP.
- Apple Mail Privacy Protection, Gmail's image proxy and corporate scanners fetch the pixel without a person reading it. Those are marked **probable automatic** and counted separately. Estimated opens are based on image requests and cannot confirm who read the message.
- **Track each recipient separately** (in the ⋮ menu by the Send button) sends every recipient their own copy with its own pixel, so the report shows *who* opened. Everyone still sees the full To/Cc.
- Mail to your own mailboxes is never tracked, nor mail to domains on your **never track** list (Settings > Sending).
- Many mail clients block images, so a tracked message may never register an open. Check Australian privacy and spam rules before tracking customers.

## Templates

**Templates** in the sidebar lists your templates by category. **Use** starts a new message from one; the toolbar's template button inserts one at the cursor; or type its **;shortcut** (e.g. `;quote`) followed by a space. **Save as template** is in the ⋮ menu by the Send button.

Placeholders fill themselves in: `{{recipient.first_name}}`, `{{recipient.name}}`, `{{recipient.email}}`, `{{sender.name}}`, `{{sender.business}}`, `{{date}}`, `{{date+7d}}` (any number of d/w/m/y), `{{subject}}`. Recipient placeholders wait until you send if the To field is still empty. `{{?Question}}` asks you when the template is inserted — e.g. `{{?Quote amount}}`.

### More variables

`{{original.subject}}`, `{{original.date}}` (the message you are replying to), `{{today}}`, `{{sender.first_name}}`, `{{business.name}}` (also `.short_name .phone .website .abn .address`) and `{{identity.name}}` / `{{identity.email}}` come from the From identity. When you reply through a quick reply, `{{recipient.*}}` is the person you are answering. A variable Seamless doesn't know stays visible and highlighted so you notice it.

## Quick replies

Pin a template (Templates → edit → **Pin as a quick reply**) and it appears as a chip under the message you are reading — up to five, in your pin order, only those for the business of the identity you would reply from (or with no business set). Click a chip to open a reply with the template filled in.

- **Safe to send directly** turns the chip into a one-click send through the normal undo-send countdown. It only sends when the template has no AI parts and every variable filled in; the server checks this again.
- **`{{ai: "write two friendly sentences about the timing"}}`** asks your AI *draft* provider (Settings → AI) to write that part from the conversation (one call per placeholder, 20 s limit). The result is highlighted so you can review it. A template with AI parts can **never** be sent directly. With no AI provider, or if the call fails, the placeholder is left highlighted for you to fill in.
- **Kind: marketing** adds an unsubscribe line (`{{unsubscribe}}` where you put it, otherwise at the end): a link that emails the sending identity with the subject "unsubscribe". You handle those replies yourself — there is no automatic list management.
- Each use counts towards the template's usage and "last used".

## AI draft

When replying, **AI draft** writes a first draft of the reply for you (requires an AI *draft* provider under Settings > AI). Edit it before sending.

## Drafts

New emails, replies, and forwards save to **Drafts** shortly after you pause typing. Closing the composer or inline reply saves your latest edits so you can pick up where you left off. You can save a draft before choosing a sending mailbox.
Use **Discard** in the saved draft or its compose window to move the draft to **Bin**.
