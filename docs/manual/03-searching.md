# Searching your mail

Open a folder or label, type your query in the top search box, and press **Enter**. Search covers every message in that view. For example, search from **Spam** to find messages in Spam, or turn on **Unread** in Inbox to find unread Inbox messages. **Attachments** narrows the same search to mail with attachments.

Press **Escape** or use **Clear search** to remove the query and keep the folder and quick filter. Opening a saved smart view uses the scope stored in that view.

Click the search box for recent and saved searches. Type a contact name and choose a suggestion to see mail to and from that address. Use the filter controls to change or clear individual conditions. In Viewer, start with **Attachments**, select a file type and narrow the date range. Use the bookmark button to save a search for later.

## What you can search

Plain words match the subject, body, and participants (full-text). Combine them with any of these operators:

- `from:alice` — sender contains "alice" (name or address).
- `to:support` — a recipient contains "support".
- `label:Receipts` — has the label "Receipts".
- `in:trash` / `in:sent` / `in:archive` — require a particular mailbox role within the current search scope.
- `is:unread` — only unread mail.
- `is:starred` — only starred mail.
- `has:attachment` — only messages with attachments.
- `business:"Office Cleaners R Us"` — mail for one of your businesses: messages in a mailbox that has an address in that business, or delivered to one of the business's addresses (see "Businesses").
- `risk:high` or `risk:medium` — messages with a phishing warning (see "Phishing and lookalike warnings").
- `opened:yes` / `opened:no` — mail you sent with tracking turned on, that was (or wasn't) opened by a real person. Automatic opens by mail-privacy proxies don't count. Untracked mail matches neither.
- `replied:yes` / `replied:no` — has been answered: marked as answered, or someone else wrote later in the same conversation.
- `older_than:7d` / `newer_than:2w` — by age. Units: `h` hours, `d` days, `w` weeks, `m` months (30 days), `y` years (365 days), e.g. `older_than:3m`.
- `size>5mb` / `size<100kb` — by message size (`b`, `kb`, `mb`, `gb`).
- `attachment:"invoice 1234"` — text **inside** attachments (PDF, Word `.docx`, Excel `.xlsx`/CSV, PowerPoint `.pptx`, plain text, Markdown, HTML).
- `filename:quote*.pdf` — attachment file name; `*` matches any characters and `?` one character. Works for every attachment, including images.
- `is:vip` — mail from one of your VIP senders (see "VIPs" in Notifications).
- `is:waiting` — sent mail with a live "remind me if no reply" follow-up (see "Follow-ups").
- `is:snoozed` — mail that is snoozed right now.
- `before:2026-07-01` and `after:2026-06-01` — date range (YYYY-MM-DD).
- `"exact phrase"` — match the words together, in order.

## Examples

- `from:paypal has:attachment` — statements and receipts from PayPal that carry a file.
- `label:Travel after:2026-06-01` — recent travel mail.
- `is:unread from:boss` — unread mail from your boss.
- `"invoice number" before:2026-01-01` — older invoices by phrase.

## Notes

- Search **excludes Bin and Spam** unless you ask for them with `in:bin` / `in:spam` (or `in:trash` / `in:junk`).
- `category:work` limits a search to the mailboxes in a category (any category name or key works, e.g. `category:personal is:unread`). Search also follows the scope picked in the top-right switcher.
- Operators can be combined freely; everything is AND-ed together.
- Clearing the box (the **x** or Escape) returns you to whatever mailbox you were in.

## Search options (the sliders button)

Click the **sliders** icon at the right end of the search bar for a Gmail-style form:

1. Fill any of **From, To, Subject, Has the words, Doesn't have, Size, Date within, Search in** and **Has attachment**.
2. The form writes the matching search text into the bar for you (for example `from:bank subject:statement has:attachment`).
3. **Search** runs it. To keep it as a rule, click **Create filter** instead.
4. In *Create filter* you see **how many emails the search found**, right beside **Also apply filter to matching conversations**.
   Tick that to run the new filter on the existing mail too, then choose the actions (move, label, mark read, star, delete) and press **Create filter**.

## Smart views

A **smart view** is nothing more than a **saved search** that appears as a pill in the filter strip above your mail, with a live
count of the messages that match. It never moves, deletes or changes mail. The AI never "runs" a view either: the AI only
*labels* mail (see [AI, rules & retention](06-ai-automation.md)), and a view that mentions a label simply searches for
that label.

### The default views and the filter strip

Smart views no longer sit in the sidebar. They live in the **filter strip** at the top of the message list, next to
**All**, **Unread** and **Attachments**:

- Each view is a **pill** with its live count. Click a pill to see its mail; click it again (or **All**) to go back.
- The strip **scrolls sideways** — drag it, use the mouse wheel with Shift, or swipe — so every view is reachable however many you have.
- **Leads** (if you use [lead capture](21-leads.md)) is the last pill after your views.
- On the pill you are viewing, a **pencil** edits it.
- The strip hides while you have rows ticked (the bulk toolbar takes its place).

Two views are created for you the first time: **Waiting for reply** (`is:waiting` — sent mail whose follow-up reminder is still open)
and **Attachments 5 MB+** (`has:attachment size>5mb`). Edit or delete them like any other. Other handy ideas you can add yourself:

| View | Search it saves | How it is decided |
|---|---|---|
| **VIPs** | `is:vip` | The sender is on **your** VIP list (**Settings → Notifications → VIPs**). |
| **High risk** | `risk:high` | The phishing checks flagged it ([Phishing](14-phishing.md)). |
| **Unpaid invoices** | `label:Invoices is:unread` | Needs a label called **Invoices**; "unpaid" only means *unread*. |
| **Disposable address mail** | `is:disposable` | Delivered to a [disposable address](16-disposable.md). Also `is:stopped` (the address is stopped) and `disposable:<part of the address>`. |

### Make your own

1. Type a search in the box at the top (try `from:bank is:unread has:attachment`).
2. Click the **bookmark** button next to the **x**.
3. In **Save this search** give it a **Name**, an **Icon** and optionally a **Colour**.
4. Tick **Show in the filter strip**, **Show how many messages match** and/or **Notify me when new mail matches**.
5. Press **Save view**.

### Change or remove one

1. Open the view's pill in the strip and click the **pencil** on it.
2. Edit the name, the **Search** text, icon, colour or the tick-boxes, then **Save** — or press **Delete** to remove the
   view (your mail is untouched).

### Good to know

- **Counts** refresh when mail changes (at most every 30 seconds) and always equal the number of messages the view lists.
- **Notify on match:** a view with notifications on creates a "Smart view match" notification (Settings → Notifications)
  once per new message, only for mail that arrives after you turned it on.
- Because a view is just a search, anything in the *What you can search* list above works, including `category:`,
  `business:`, `assigned:` and `attachment:`.

## Shared inbox operators
`assigned:me` · `assigned:none` · `status:open|pending|done` — see *Shared mailboxes*.

## Searching inside attachments

Plain search words also look inside attachments, so searching `plumbing` finds the email whose `invoice-1234.pdf` mentions plumbing. Messages that match in the body are listed first; messages that match only in an attachment follow, with a line such as **Matched in invoice-1234.pdf: …the plumbing services…** under the subject and in the reading pane.

- New mail is indexed in the background a moment after it arrives.
- Supported: PDF, Word (`.docx`), Excel (`.xlsx`), CSV, PowerPoint (`.pptx`), text, Markdown and HTML. Up to 200 KB of text is kept per attachment, and files over 20 MB are skipped. Password-protected or damaged files are skipped quietly.
- **Scanned documents and attached photos** can be searched after you turn on **Scanned attachment search** for their mailbox in **Settings → Health**. Seamless reads English text locally, up to 10 pages per scanned PDF. Search the recognized text with `attachment:` and see the matching PDF page in the result. Enabling the setting queues existing mail for indexing. Disabling it removes the recognized text. You can search by name with `filename:` at any time.
- **Existing mail**: an admin opens **Settings → Health → Attachment search** and presses **Index attachments of existing mail**. It works through 100 messages at a time, can be interrupted and carries on where it stopped, and shows its progress on that page.

## Search a paired Viewer

Search options includes mailbox, label, dates, filename and attachment type. The search covers all folders in the current scope, and the bookmark beside the search box saves it as a smart view. Use `filetype:pdf` or `filetype:image` to find attached files of that type.

For a paired install, set `SEAMLESS_VIEWER_URL` in the live Seamless environment to the Viewer address reachable from the server. If browsers use a different address, set `SEAMLESS_VIEWER_PUBLIC_URL` for the result links. In Viewer, create a search token in **Settings → General** and enter it in the same section in live Seamless. Select **Also search Seamless Viewer** in Search options to send that query to Viewer. Viewer results open in a separate tab and are limited to the mailboxes accessible to the account that issued the token. Revoke the token in Viewer to stop its use.
