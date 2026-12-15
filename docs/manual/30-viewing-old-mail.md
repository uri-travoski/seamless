# Seamless-Viewer

Seamless Viewer keeps a searchable backup of your email on your own server. Connect a mailbox for **read-only IMAP backup**, or import an existing Google Takeout or Seamless archive. You can browse folders, search messages, and open attachments after the original mailbox or import source is disconnected.

Viewer stores mail in its own database and object storage. It keeps backed-up messages when they disappear upstream. The regular Seamless app handles sending and live mailbox management.

Under **Settings > IMAP backup**, uncheck **Show notifications** to silence alerts for an individual backup mailbox on web and Android. The checkbox starts enabled and you can change it at any time.

## Choose how to bring in mail

- **Read-only IMAP backup** → **Settings → IMAP backup → Connect mailbox**. Viewer copies selected folders on a schedule.

- **Gmail Takeout ZIP or Gmail MBOX** → **Settings → IMAP backup → Import Gmail Takeout**. This creates a local Gmail archive mailbox.
- **Seamless archive in an S3-compatible bucket, as a ZIP or in a server folder** → **Settings → Archives**. This adds selected archived mailboxes and can merge selected settings.
- **Full Seamless backup** → **Settings → Backup → Restore**. This replaces the viewer's data, including users and settings. Set the destination to Viewing mode before restoring and back up its current data if you need to keep it.

## Import Google Takeout email

1. In Google Takeout, select **Mail** for the Gmail account you want to archive. Include all Mail data or choose the labels you need. Create the export and download the ZIP files.
2. In Seamless-Viewer, open **Settings → IMAP backup → Import Gmail Takeout**.
3. Enter an **Archive mailbox name** such as “Work Gmail 2015–2025” and the original **Gmail address**. The name appears in the mailbox switcher.
4. In **Takeout ZIP or MBOX**, choose a Takeout ZIP containing Gmail or an extracted Gmail `.mbox`. Select **Import Gmail archive** and keep the tab open during upload.
5. Watch the saved and already-present counts. Open the archive from the mailbox switcher when the import finishes. For multiple files, wait for each import to finish, then use the same Gmail address and archive name for the next file.
6. If an import is interrupted, submit the same file with the same address and name. Existing messages are skipped, and additional folder memberships or labels are added when encountered.

If the import reports a storage error, check write access to the **mail** bucket in **Settings → Storage**. For Backblaze B2, the access key ID and secret must be the `keyID` and `applicationKey` from the same App Key. Both Seamless and Seamless Viewer store imported messages in their own mail buckets. If the browser reports that an upload is too large, use smaller Takeout parts or MBOX files that fit your proxy's upload limit.

The import keeps original email, attachments, and custom labels. Gmail system labels become folders or message status. A message with both Inbox and Sent appears in both folders and is stored once. Unread takes precedence over Opened, and unread archived mail also appears under Inbox → Unread. Bin maps to Trash. Scheduled mail appears in Scheduled without being queued for delivery. The import omits Important and the Personal, Promotions, Purchases, and Updates category labels. The archive needs the original address for identification. It requires no Gmail password or OAuth connection.

## Import Seamless archives (administrators only)

### Attach a bucket
1. **Settings → Archives → Attach a bucket**. Give the endpoint, region, bucket, the **folder (prefix)** that holds the archives, an access key and secret key. A **read-only key is enough**: the app never writes to this bucket.
2. **Test and attach** runs seven read-only checks (reach the server, sign in, list the folder, find archives, read a manifest, check the format version, read one message and verify its checksum). Nothing is saved if a check fails.
3. **Find archives** lists every archive in the folder: name, date, rule, mailboxes, message count, size and the app version that made it. An archive made by a **newer** version of the app than this one is shown greyed with the reason and cannot be imported until you update.
4. A normal full **Backup** in the same folder is recognised too. It is not imported: the page tells you to use **Settings → Backup → Restore** instead, because that replaces this app's data.

### Or use a file
If you downloaded an archive folder, **Upload a .zip** of it (a zip of the folder that contains `manifest.json`), or type the path of a folder on the server and press **Read folder**.

### Import
1. Tick the archives to import. If there are several mailboxes, choose all or some.
2. Choose what else to bring over (all ticked by default): **labels, rules, filters, saved views, templates and quick replies, contacts, businesses and identities, VIP and trusted senders, notes, appearance**. Anything with the same name that already exists here is **kept as it is and skipped** (never overwritten). The result is shown on the import card ("labels: 3 new, 1 kept").
3. **Import**. You can leave the page. The card shows a progress bar, can be **paused and resumed**, and survives a restart: messages that already arrived are never copied twice, so importing the same archive again changes nothing.
4. If some messages fail (a damaged file in the archive, for example) they are listed with **Show failed**, and **Retry failed** tries only those again.

### What you get
- One read-only mailbox per archived mailbox, named "Archive — name@example.com (first year–last year)", with the original folders, dates, read/starred/answered state and labels. There is no sending or receiving for these mailboxes and no password is stored.
- The mail behaves like any other: lists, threads, search (including `attachment:` and every other operator), labels, exports and backups of this app.
- Imported mail is **protected from automatic deletion** (it is marked "keep" with the reason "archived"), so a label's retention countdown can never delete a reference copy. You can still delete a message by hand.
- No AI classification, no notifications, no filters or rules run on the imported mail as it arrives. Afterwards you can use a filter's **Run on existing mail** to apply it to the archive.
- Labels appear in the sidebar with their colours and nesting. Filters and rules appear in Settings and can be edited. Saved views and templates are ready to use. Contacts autocomplete. Businesses and identities appear.

### Remove imported mail
**Remove imported mail** on an import card deletes only the messages that came from that archive (and its archived mailbox once empty). Labels, rules and other app data that were merged in stay; remove those in their own Settings pages.

## Good to know
- Archives contain no passwords, tokens, API keys or private keys. Business logos up to 256 KB are included.
- The bucket's read-only key is stored encrypted, like every other storage key, and is never shown again.
- Large uploaded `.zip` files are read into memory; for a very large archive prefer attaching the bucket.

## AI memory in imported archives

When the archive has an `ai/` folder, the import (category **AI memory**, on by default) merges it: guidance, rules, label retention and newsletter
choices are added next to yours (nothing of yours is overwritten; duplicates are skipped), and each archived message keeps its decisions and learned
examples. In **Viewing mode** the labels and the *why?* explanation of old mail are shown, but the AI never runs: no AI calls are made and nothing
is re-filed.

## Back up a live mailbox over IMAP

Open **Settings → IMAP backup → Connect mailbox**. Enter your provider’s hostname, port, username and password, then choose **Test connection**. Select individual folders or leave **All folders, including folders created later** enabled. **Start backup** begins the first sync. Viewer checks the source every 30 minutes by default. **Sync now** starts a check immediately, and **Pause** keeps the archive while stopping future syncs.

For Gmail, choose **Gmail** as the provider and enter your full Gmail address and a Google app password. Your Google account or administrator must allow app passwords. Enable **Show in IMAP** for the Gmail folders and labels you want and remove any IMAP folder-size limit. Select **All Mail** for archived messages and include **Sent**, **Drafts**, **Spam**, and **Trash** for those folders. Viewer can copy the messages Gmail exposes at the time of the sync. Messages already permanently removed from Gmail require an earlier backup. Where app passwords are unavailable, use a Google Takeout export.

Viewer reads the source folders without changing messages or flags at the provider. Gmail messages that appear in several folders share one archived original. In Viewer the standard folders appear in the sidebar and custom IMAP folders or Gmail labels appear under **Labels**. Messages that disappear from the source keep their last archived location and display **Archived copy** when opened. Check **Settings → IMAP backup** for the last successful sync, skipped folders and failures.

**Export MBOX** downloads a portable copy of the source archive. For a full Viewer recovery with sync settings and searchable mail, use **Settings → Backup**, turn on **Include emails**, and configure a separate backup bucket. Keep the instance’s encryption secret. The database backup stores the index and source settings, and the mail copy stores the original email files and attachments.

## Viewing mode

Regular Seamless in **Live mode** sends mail and syncs with the connected mailbox. Viewer in **Viewing mode** supports explicitly added read-only IMAP backup sources, Google Takeout and archive imports, browsing, search, labels, attachments, and export. It disables outgoing mail, POP3, push inbound mail, and the desktop mail listeners.

### Switching (administrators)
**Settings → General → Mode.**
- **Live → Viewing** closes the existing live connections and starts configured read-only backup sources.
- **Viewing only → Live**: you are warned that *"This instance will start fetching and sending mail for its connected mailboxes"* and must type **LIVE**. Mail that was queued earlier (scheduled sends, messages waiting to send, pending changes to mail servers — for example because a backup was restored here) is counted and, by default, **discarded**, so old queued mail is never sent by surprise. Untick the box to keep it.
- If the server was started with `SEAMLESS_MODE=viewing` (or `live`), the switch shows **"Set by the server configuration"** and cannot be changed in the app.

Viewer resumes enabled read-only backup sources after a restore and restart. Restored live accounts stay disconnected.

The mode is also shown on **Settings → Health** and in `/healthz` (`"mode":"viewing"`).

## Recipe: a second copy that only views old mail

Run Viewer with its own database and bucket to keep your backup separate from the mailbox you use every day.

**(a) What you need**
- A second copy of the app (the same image or source as your live one) on any machine, ideally not exposed to the internet.
- Its **own database** (for example `seamless_viewer`) and **own bucket** for what it stores. Do not share the live app's.
- The archives themselves (a bucket you can read, or a downloaded folder or `.zip`).

**(b) Configure it.** Copy `stack/viewer.env.example` to `.env.viewer`. Fill in `SEAMLESS_SECRET`, `POSTGRES_PASSWORD`, and `S3_SECRET_KEY` with separate random values. Set `PUBLIC_URL` to the address users will open. The Docker stack runs Viewer in Viewing mode with its own PostgreSQL and MinIO.

```bash
docker compose --env-file .env.viewer -f stack/docker-compose.viewer.yml up -d
```

For B2, S3, or R2 storage, see [Docker startup and storage](35-docker-startup-storage.md).

For one Compose project on the same host, define separate live and viewer app services and give each its own database, storage bucket, secret and data directory. Route the viewer through a separate hostname such as `seamless-viewer.example.com`. A link or redirect from `seamless.example.com/viewer` can make it easy to find. Serving both apps from paths on the same hostname would share browser storage and would require changes to asset, API, WebSocket, service-worker, and cookie paths.

**(c) First login.** Open `http://127.0.0.1:4902`. A new Viewer asks you to create its first administrator. Choose any email and password. You will see the Viewing mode bar straight away.

**(d) Bring the archives in.** **Settings → Archives → Attach a bucket**, fill in the bucket that holds your archives (a read-only key is enough), **Test and attach**, tick the archives and press **Import**. Or upload a Seamless archive `.zip`. For a Google Takeout ZIP or MBOX file, use **Settings → IMAP backup → Import Gmail Takeout**. Use the import steps above for each format.

**(e) Browse and search.** Each archived mailbox appears as "Archive — name@example.com (2012–2020)". Search with the normal search box and every operator (`from:`, `before:`, `attachment:`…). Labels, saved views and templates that came with the archive are ready to use.

**(f) Add more later.** When your live app archives another batch, come back to **Settings → Archives**, press **Find archives** and import the new ones. Mail already imported is skipped, so nothing is duplicated.

**(g) What you cannot do.** Send or reply to mail, receive new mail, test mailbox connections, or add mailboxes that connect to a server. Everything else works, including exports and backups of the viewer itself. To use the copy as a live app instead, switch it to Live (only possible when `SEAMLESS_MODE` is not set) and read the warning first.


## Browse, verify and troubleshoot

- Select the imported mailbox and check the oldest and newest dates, a few folders or labels, and a message with an attachment. Check the import counts or failed-item list if anything is missing.
- Use mail search in the viewer to find imported messages. Try a sender with `from:`, a date range with `after:` and `before:`, or a filename with `attachment:`. See [Searching](03-searching.md) for more operators.
- If an archive bucket cannot be attached, check the endpoint, region, bucket, prefix and read permissions. If the archive needs a newer Seamless version, update the viewer before importing it.
- If a Takeout ZIP has no Gmail messages, check that the export included **Mail**, or extract and import the Gmail MBOX inside it. For large files, check the viewer's free disk space and any reverse proxy upload limits.
- To preserve the viewer's imported mail and metadata, keep the viewer's own backups. See [Backup and restore](11-backup-restore.md) for recovery and [Storage](17-storage.md) for bucket settings.
