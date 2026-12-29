# Accounts & providers

Add and manage mailboxes under **Settings > Accounts**. Each mailbox syncs independently and merges into your unified inbox. **Add mailbox** opens a short wizard: address and colour → provider (detected from the address) → incoming → outgoing → **Test** (separate *Test incoming* and *Test outgoing* buttons that show each step: DNS, connect, TLS, sign-in, folders) → categories → identity (signature, aliases, Sent copy). A wrong password fails clearly at the *Sign in* step.

On a narrow browser screen, use the **Settings section** picker to switch pages. **Mailboxes** lists your connected accounts. Switch to **Categories** to organise how mailboxes appear in the mailbox selector. To share a mailbox in live Seamless, choose **Share with…** on its card. Under **Invite someone**, choose a person and a role. Seamless explains what that role can do below the role selector. Use **Also share my labels** to offer your labels for them to accept, and **Team settings** to configure shared snoozing and round-robin assignments.

**Show notifications** is checked by default on new mailboxes. Uncheck it on a mailbox card to silence that mailbox on web and Android. Mail continues to sync. See [Notifications](13-notifications.md).

## IMAP / SMTP accounts

For most providers (Fastmail, iCloud, company mail, self-hosted), choose **Add account** and enter:

- **IMAP** host, port, and whether TLS is on — for reading mail.
- **SMTP** host, port, and TLS — for sending.
- Username and password. For **Apple / iCloud** and Gmail with 2FA, generate an **app-specific password** at your provider and use that.

Give the account a **name**, a **color** (the bar shown on its rows), a **signature**, and any **aliases** you send from.

## Default sending address

In **Settings > Accounts > Mailboxes**, choose **Default From address for new messages**. Select a sending address or alias. Seamless saves your choice immediately. Select **Automatic** to clear it. If your chosen address becomes unavailable, Seamless falls back to an available sender. You can still change **From** in the composer. Replies first match the address that received the message.

## Format your signature

Open **Settings > Accounts**, edit a mailbox and go to **Identity**. Type or paste a signature. Use **Enter** for a paragraph or **Shift+Enter** for a line break. Select text to apply bold, italic, underline or a colour. Choose **Link** to add a web address, email link or phone link. To remove a link, click in it, choose **Link** and clear the address.

Use **Image** or paste an image to insert a logo. Choose a PNG, JPEG, GIF or WebP up to 512 KB. Embedded pictures travel with the email. Pasting rich text preserves supported formatting. Check the result in the editor, save the mailbox and open a new message from its primary address to see the updated signature. Aliases keep their own signatures.

## Gmail and Microsoft (OAuth)

Connect **Gmail** or **Microsoft / Outlook** with **Connect with OAuth** instead of a password. The setup wizard walks you through registering an app in Google Cloud or Azure once; after that, accounts authorize with a click and Seamless syncs and sends over XOAUTH2. Tokens are encrypted at rest.

The OAuth app credentials are entered once per instance (they are shared by everyone on your server); each user's account tokens are separate and private.

> **Be told if a mailbox stops working.** Set up a phone or Telegram channel in Settings > Alerts: [Critical alerts](31-alerts.md).

## Keep mail in Seamless and remove it from the provider

Regular Seamless can fetch mail, keep a local copy, and remove the provider’s copy. Choose the method that fits the mailbox.

| What you want | How to do it |
| --- | --- |
| Keep Seamless as the primary copy and free up provider storage | In **Settings → Accounts**, open **Safe delete** on an IMAP mailbox. Set **0 days** to remove verified provider copies at the next cleanup, or set a grace period to keep recent mail at the provider. |
| Use POP3 with provider cleanup | Open **Safe delete** on the POP3 account. POP3 exposes only the messages your provider makes available over POP3. Use IMAP to include folders such as Sent and Drafts. |
| Drain a mailbox that receives catch-all mail for your domain | [Set up catch-all delivery](16-disposable.md#set-up-a-catch-all-mailbox-from-accounts), then use **Safe delete** on that account. Inbox mail follows catch-all routing. With IMAP, Seamless also saves and clears the other accessible provider folders. |
| Keep a searchable backup and leave the provider’s mailbox intact | Use [Seamless Viewer’s read-only IMAP backup](30-viewing-old-mail.md#back-up-a-live-mailbox-over-imap). It keeps archived copies even after messages disappear upstream. |

### Set up Safe delete

1. Open **Settings → Accounts → Mailboxes**. Select **Safe delete** on the connected account. It starts off for new accounts.
2. Set **Keep mail at the provider for (days)**. Use **0** to remove each provider copy with no extra waiting after verification. A positive number gives you time to use recent mail in provider webmail or on a second mail client. The preview on a standard IMAP account shows messages ready for a checksum check.
3. Enable Safe delete and save. IMAP cleanup covers every accessible folder, including Inbox, Archive, Sent, Drafts, Spam, Trash, and custom folders or labels. Seamless compares the provider message with the saved original before expunging the provider copy. If Seamless cannot verify the copy or the provider cannot safely expunge the individual message, the provider copy stays. Prior cleanup settings stay in effect until you explicitly save the new setting.
4. Standard IMAP cleanup runs hourly. Catch-all and POP3 cleanup run with their mailbox checks. Messages can still use provider quota while awaiting import or verification. Gmail may pass messages through its Trash as part of permanent cleanup. Provider quotas can take time to refresh, and mail the provider does not expose to Seamless over the selected protocol stays there.

For example, if your provider gives you 1 GB and Seamless is where you read and send mail, set **0 days**. A new message in Inbox, a sent copy in Sent, and a saved draft in Drafts each become eligible after Seamless has a verified copy. Continue editing saved drafts in Seamless. The copies cleared from the provider disappear from other clients connected to that provider.

Before making Seamless your primary copy, set a separate backup bucket and enable **Include emails** in **Settings → Backup**. This backs up the original messages and attachments along with the database. Seamless applies its own [Trash and retention settings](27-trash-retention.md) to local copies. [Backup and restore](11-backup-restore.md)

## Sending through a provider

By default a mailbox sends through its own SMTP server. Under **Settings > Sending** you can add a *provider* instead: **SendGrid**, **Brevo**, **Amazon SES**, **Mailgun**, **Postmark**, or any **SMTP relay** (with presets for Gmail, Outlook, iCloud, Zoho, Fastmail and the SMTP side of the API providers). Each form asks only for what that provider needs (an API key, a region, a sending domain…). Keys are stored encrypted and are never shown again; leave the field blank when editing to keep the stored one.

- **Test** checks the key with a call that sends nothing (for example SendGrid's scopes or Mailgun's domain lookup) and shows each step. Amazon SES and relay tests check the sign-in.
- To use a provider, open **Settings > Accounts**, edit the mailbox and choose **Send through** on the last step. Choose “This mailbox's own SMTP” to go back.
- **Fallback:** pick another provider to try once if this one is rate-limited (HTTP 429), down, or unreachable. A `send.failed` notification tells you the fallback was used. Rejections such as a bad address or unverified sender are *not* retried, because a second provider would reject them too.
- The sending address (or its domain) must be verified at the provider.
- A copy still goes into the mailbox's Sent folder when “Save a copy in Sent” is on.
- Cloudflare Email Sending is not offered as an API provider yet; use its SMTP details with the *SMTP relay* type.
- The daily limit field is stored for later; it is not enforced yet.

## Bounces

When a message you sent can't be delivered, the receiving server mails back a *delivery failure report*. Seamless recognises these (standard reports as well as the Postfix and Gmail styles), matches them to the message in your Sent folder, and:

- shows a red **Bounced** chip on that message in the list,
- shows a **Not delivered** banner in the reading pane with the address and the server's reason (for example "550 5.1.1 User unknown"),
- sends you a notification (turn it on or off under Settings > Notifications > Bounces).

Only permanent failures count; "delayed" notices are ignored. The report itself stays in your Inbox as normal mail.

## DNS records for your domain

Under **Settings > Sending**, each provider has a **Check DNS** button. Enter the domain you send from and Seamless looks up:

| Record | Why it matters | Counts as a problem? |
|---|---|---|
| **SPF** (TXT on the domain) | Must be a single record that includes your provider (`sendgrid.net`, `spf.brevo.com`, `amazonses.com`, `mailgun.org`, `spf.mtasv.net`) | Yes |
| **DKIM** (CNAME or TXT at `selector._domainkey`) | Signs your mail; copy the exact records from your provider's domain page | Yes |
| **DMARC** (TXT at `_dmarc`) | Tells receivers what to do with mail that fails the checks; `p=none` is a fine start | Yes |
| **MX**, **MTA-STS**, **TLS-RPT** | Shown for information only | No |

Each row shows what was found and what was expected. DNS changes can take a while to spread; check again later if a record you just added isn't seen.

## POP3 mailboxes

Choose **Settings → Accounts → Add POP3 mailbox**. Leave SMTP blank for a receive-only mailbox. POP3 downloads only the mail your provider exposes. Use **Import Gmail Takeout** for a Gmail archive with labels and folder state. Fill in the server, port, security, username and password (presets for Gmail POP and Outlook POP are there too), and use **Test incoming** on the Test step to see each stage: name lookup, connection, security, sign-in, and how many messages are waiting.

- **Check every N minutes** controls how often Seamless polls (default 5).
- **Leave messages on the server** (default on) keeps your provider's copy. Optionally set **Delete from server after N days**: Seamless then deletes only messages it has already stored and can read back, and only once they are older than N days. Switch "leave on server" off and each message is deleted from the server right after Seamless has stored it.
- POP3 does not expose provider folders. Inbox, Sent, Drafts, Trash, Junk and Archive are managed locally in Seamless. Moving or deleting a message never touches the provider.
- New mail goes through the same filters, risk checks and notifications as IMAP mail. Mail you send from a POP3 mailbox is kept in its local Sent folder.
- The Health page shows the time of the last poll and any error (for example a wrong password) for each POP3 mailbox.
- Choose how POP3 mailboxes send under **Sending** (the mailbox's own SMTP or a sending service).
- Port 110 upgrades to TLS (STLS) when the server offers it.

## Your own domain via Cloudflare

If your domain's DNS is on Cloudflare you can receive its mail in Seamless without running a mail server.
Cloudflare Email Routing hands every message to a small Worker (in the repo: `workers/inbound/`), which posts it,
signed, to your Seamless server.

1. **Settings → Accounts → Own domain (Cloudflare Email Routing).** Enter a name, your main address, the domain(s)
   and the outbound transport to send with (see *Sending through a provider*).
2. Seamless shows the **endpoint, token and secret**. The secret is displayed **once** — copy it. *Rotate secret*
   (on the mailbox's *Cloudflare setup* button) issues a new one; update the Worker afterwards.
3. Follow the on-screen steps: copy the `wrangler.toml` values, run `npx wrangler secret put SECRETS` and
   `npx wrangler deploy` in `workers/inbound/`, then in Cloudflare → Email Routing set the catch-all to
   *Send to a Worker* → `seamless-inbound`.
4. **Send test** posts a signed message to your own endpoint and files it in the Inbox. It proves the endpoint and
   secret work; to prove the whole path, send a real email to an address on the domain after deploying.

Safety nets: each post is signed (HMAC-SHA256, 5-minute clock window) and de-duplicated; the Worker retries three
times (1 s, 4 s, 16 s) and, if Seamless is unreachable, forwards the message to `FALLBACK_ADDRESS`. The envelope
recipient is stored with each message (used by *delivered to* filters and, later, disposable addresses).
Your server must be reachable from the internet at `PUBLIC_URL`.

### Option B: Stalwart

Prefer to host the mail server yourself? Run [Stalwart](https://stalw.art) (or any IMAP server), create the
mailboxes there, and add it in Seamless as an ordinary **IMAP / SMTP account**. No extra code is needed.

## A catch-all mailbox for disposable addresses
Configure catch-all delivery at your mail provider so uncreated addresses on the domain reach your mailbox. Select or add that
mailbox under **Settings → Accounts**, assign the **Disposable** category, and [verify catch-all delivery](16-disposable.md#set-up-a-catch-all-mailbox-from-accounts).
For a mailbox already assigned to **Disposable**, choose **Set up catch-all** on its card. Seamless tests a random address
on the domain before you enable routing. The same mailbox stays in the switcher and appears under **Disposable**. IMAP is watched continuously. POP3 checks every two minutes after
activation.

## Managing accounts

Edit an account any time, disable it to pause syncing, or remove it. Removing an account stops its sync and deletes its rows from Seamless (your mail stays on the origin server).

## Import a Gmail archive

In **Settings → Accounts**, choose **Import Gmail Takeout**. Enter the original Gmail address and the name you want to see in the mailbox switcher. Select a Google Takeout ZIP containing Gmail or an extracted MBOX file. Keep the tab open while the file uploads. When it finishes, the importer shows the saved and duplicate counts.

Use the same address and archive mailbox name for each part of a multi-part export or to retry an interrupted import. Messages already present are skipped and any additional labels are added. The archive is local to Seamless and retains the raw email and attachments, Gmail labels, read and starred status, and the corresponding Inbox, Sent, Drafts, Archive, Spam, and Trash folders. A message with both Inbox and Sent labels appears in both folders and is stored once. Gmail’s Bin label appears in Trash, where imported messages are retained by the archive.

See [Seamless-Viewer](30-viewing-old-mail.md) to host and browse Gmail archives in a dedicated reference instance.
