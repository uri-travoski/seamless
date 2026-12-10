# Fetching, syncing & pagination

## How syncing works

Seamless keeps a live connection to each account and receives new mail in near real time — usually within seconds of it arriving. As a safety net it also re-checks each account about every 45 seconds, and if a connection drops it reconnects automatically with a backoff. Gmail and Microsoft accounts sync the same way over their authenticated connection.

You do not need to refresh manually; new mail appears on its own. The small **dot** inside the mailbox switcher at the top right is **green** while your browser is connected live to the server, **amber** while it is offline, reconnecting, or a mailbox is having trouble, and **red** when a mailbox has stopped working (hover it to see which). A mailbox you have set to **ignore** (Settings → Health → *Ignore*, or the checkbox in the mailbox's own settings) is left out of the dot and of the "can't connect" alerts.

## Checking for new mail now

The **Check all mailboxes for new mail** item in the **menu** (the three-line icon at the far top-right, right of the notification bell) checks **all** of your mailboxes for new mail immediately. It is handy after your computer wakes from sleep, after a network change, or whenever you just want to be sure you are up to date. It nudges the existing connections rather than reconnecting, so it is cheap even with many accounts.

## Pagination

The number next to the mailbox name (for example "Inbox 321") is the **total** count of mail in that view — all of it, not just the first page.

Seamless loads mail in pages of 120 and fetches the next page automatically as you scroll (you may briefly see "Loading…" placeholders). This keeps a mailbox with thousands of messages fast.

**Lists over 20,000 messages use page buttons instead.** A browser cannot scroll a list that tall, so a pager bar appears at the bottom of the list (*1–120 of 1,000,000*, **Newer / Older** and a jump-to-page box). The same pager is used for big search results. Only the rows of the current page are held in memory, so a million-message mailbox uses no more memory than a small one. The total is cached for big results, so it appears quickly after the first look.

Select-all and bulk actions work across the whole result: see *Select everything that matches* in [Reading & organizing](02-reading-organizing.md) (limit 20,000 per action).

Remember that **search covers everything**, not just the pages you have scrolled to — see **Searching your mail**.

## Monitor mailboxes

Assign an IMAP mailbox to **Monitor** in **Settings → Mailboxes → Categories**. Monitor mailboxes are excluded from Unified Mailbox. Open the Monitor category or switch to the individual mailbox to read new mail.

Seamless starts by downloading up to 50 recent Inbox messages. It then downloads new arrivals in every IMAP folder, including Sent, Drafts, Bin and custom folders. Every 15 minutes, Seamless checks for older cached copies to remove, keeping the newest 100 across the account and giving new downloads time to appear. Messages stored only in Seamless are kept. Removing a cached copy leaves the message on the IMAP provider.

In the web app, scroll past the local messages in a folder to browse earlier messages on the provider. From search results, choose **Search older mail on IMAP**. You can preview a result or download the original message, including its attachments. Browsing and searching history use the provider connection and take no permanent local mail storage.
