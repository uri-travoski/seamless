# Accounts & providers

Add and manage mailboxes under **Settings > Mailboxes**. Each mailbox syncs independently and merges into your unified inbox. **Add mailbox** opens a short wizard: address and colour → provider (detected from the address) → incoming → outgoing → **Test** (separate *Test incoming* and *Test outgoing* buttons that show each step: DNS, connect, TLS, sign-in, folders) → categories → identity (signature, aliases, Sent copy). A wrong password fails clearly at the *Sign in* step.

## IMAP / SMTP accounts

For most providers (Fastmail, iCloud, company mail, self-hosted), choose **Add account** and enter:

- **IMAP** host, port, and whether TLS is on — for reading mail.
- **SMTP** host, port, and TLS — for sending.
- Username and password. For **Apple / iCloud** and Gmail with 2FA, generate an **app-specific password** at your provider and use that.

Give the account a **name**, a **color** (the bar shown on its rows), a **signature**, and any **aliases** you send from.

## Gmail and Microsoft (OAuth)

Connect **Gmail** or **Microsoft / Outlook** with **Connect with OAuth** instead of a password. The setup wizard walks you through registering an app in Google Cloud or Azure once; after that, accounts authorize with a click and Seamless syncs and sends over XOAUTH2. Tokens are encrypted at rest.

The OAuth app credentials are entered once per instance (they are shared by everyone on your server); each user's account tokens are separate and private.

> **Be told if a mailbox stops working.** Set up a phone or Telegram channel in Settings > Alerts: [Critical alerts](31-alerts.md).

## Safe delete (origin-side cleanup)

By default Seamless keeps your mail on the origin server untouched. If you turn on **Safe delete** for an account (per account, off by default), Seamless can remove mail **at the source** after it has been safely archived here — but only when every check passes: the raw message is stored with a matching checksum, it is older than the grace window you set, and the account toggle is on.

Choose the mode: move to the origin's **Trash** (default — a second safety net), **expunge**, or archive. The wizard shows a dry-run count ("would remove N messages") before you enable it. Seamless keeps its own copy forever regardless.

## Sending through a provider

By default a mailbox sends through its own SMTP server. Under **Settings > Sending** you can add a *provider* instead: **SendGrid**, **Brevo**, **Amazon SES**, **Mailgun**, **Postmark**, or any **SMTP relay** (with presets for Gmail, Outlook, iCloud, Zoho, Fastmail and the SMTP side of the API providers). Each form asks only for what that provider needs (an API key, a region, a sending domain…). Keys are stored encrypted and are never shown again; leave the field blank when editing to keep the stored one.

- **Test** checks the key with a call that sends nothing (for example SendGrid's scopes or Mailgun's domain lookup) and shows each step. Amazon SES and relay tests check the sign-in.
- To use a provider, open **Settings > Mailboxes**, edit the mailbox and choose **Send through** on the last step. Choose “This mailbox's own SMTP” to go back.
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

For providers that only offer POP3: **Settings → Mailboxes → Add a mailbox**, then on the *Incoming* step choose **POP3**. Fill in the server, port, security, username and password (presets for Gmail POP and Outlook POP are there too), and use **Test incoming** on the Test step to see each stage: name lookup, connection, security, sign-in, and how many messages are waiting.

- **Check every N minutes** controls how often Seamless polls (default 5).
- **Leave messages on the server** (default on) keeps your provider's copy. Optionally set **Delete from server after N days**: Seamless then deletes only messages it has already stored and can read back, and only once they are older than N days. Switch "leave on server" off and each message is deleted from the server right after Seamless has stored it.
- POP3 has no folders on the server, so Inbox, Sent, Drafts, Trash, Junk and Archive live only in Seamless. Moving or deleting a message never touches the provider.
- New mail goes through the same filters, risk checks and notifications as IMAP mail. Mail you send from a POP3 mailbox is kept in its local Sent folder.
- The Health page shows the time of the last poll and any error (for example a wrong password) for each POP3 mailbox.
- Choose how POP3 mailboxes send under **Sending** (the mailbox's own SMTP or a sending service).
- Port 110 upgrades to TLS (STLS) when the server offers it.

## Your own domain via Cloudflare

If your domain's DNS is on Cloudflare you can receive its mail in Seamless without running a mail server.
Cloudflare Email Routing hands every message to a small Worker (in the repo: `workers/inbound/`), which posts it,
signed, to your Seamless server.

1. **Settings → Mailboxes → Own domain (Cloudflare Email Routing).** Enter a name, your main address, the domain(s)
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
Any IMAP or POP3 mailbox can be the **catch-all** for a domain: your provider delivers every address of the domain into it and
Seamless routes each message to the matching [disposable address](16-disposable.md). Add the mailbox here as usual, then turn it
into a catch-all in **Settings → Disposable → Add a catch-all domain**. A catch-all mailbox is not listed in the mailbox switcher and is
not a From address; its mail appears in the Inbox of a small *Disposable* mailbox that Seamless creates for you. IMAP is watched
continuously; POP3 is checked every 2 minutes and remembers what it has fetched. The Cloudflare route above keeps working as before.

## Managing accounts

Edit an account any time, disable it to pause syncing, or remove it. Removing an account stops its sync and deletes its rows from Seamless (your mail stays on the origin server).

## Import a Gmail archive

In **Settings → Accounts**, choose **Import Gmail Takeout**. Enter the original Gmail address and the name you want to see in the mailbox switcher. Select a Google Takeout ZIP containing Gmail or an extracted MBOX file. Keep the tab open while the file uploads. When it finishes, the importer shows the saved and duplicate counts.

Use the same address and archive mailbox name for each part of a multi-part export or to retry an interrupted import. Messages already present are skipped and any additional labels are added. The archive is local to Seamless and retains the raw email and attachments, Gmail labels, read and starred status, and the corresponding Inbox, Sent, Drafts, Archive, Spam, and Trash folders. Imported Trash is retained by the archive.

## Receive mail via POP3

Choose **Settings → Accounts → Add POP3 mailbox**. Enter the provider's POP3 host, port, username, and password, then use **Test incoming**. Leave SMTP blank if you only want to receive mail. **Leave mail on server** is on by default. POP3 can only download the messages your provider exposes via POP3. Use Gmail Takeout for a full Gmail archive with labels and folder state.
