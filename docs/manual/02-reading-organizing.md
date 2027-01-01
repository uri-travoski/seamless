# Reading & organizing mail

## Copy a verification code

Open a sign-in email and choose **Copy code** above the message body. Paste it into the site or app where you requested it. If your browser blocks clipboard access, select the code and copy it manually.

Seamless looks for a single 4–8 character code near common verification phrases in the subject or message text. It keeps leading zeros and removes spaces or dashes between digit groups. Image-only codes, replies, unusual wording and conflicting codes may have no card. Check the original message if needed. Detection runs on your server and does not verify the sender or check whether the code has expired.

## Make the inbox your own

Open **Organise sidebar** to change favourites, reorder items, hide empty folders or turn on **Show AI Needs reply**. The Needs reply view uses confident AI classifications and excludes answered conversations. Older messages need reclassification before they can appear. **Waiting for reply** shows sent messages with a follow-up reminder.

Hover over a row or use the keyboard to reveal its actions. **Pin conversation** keeps it near the top of the list. New mail appears automatically in the Inbox. In other views, a new mail banner may let you choose when to refresh the list. After changing a label you can use **Undo** in the confirmation.

## List views

Switch between **Split** and **Table** view with the button above the list (or in **Settings > Appearance**). Split shows the list beside the reading pane; Table is a full-width list where clicking a row opens the message.

## Reading a row

Each row shows, left to right:

- **Account color dot** — a colored dot at the very start of the row showing which connected account the mail belongs to (see below).
- **Checkbox** — select for bulk actions.
- **Star** — click to flag; starred mail also appears under **Starred**.
- **Unread dot** — you have not marked the message as read.
- **Sender**, then **subject** and a preview of the body.
- **Label chips** — labels applied to the mail, shown in their configured colors. Hover a label in the sidebar to see its description.
- **Badges** on the right:
  - **Eye + number** — open tracking. On your **sent** mail it means the recipient opened it. On an **inbox** row, a reply-arrow + eye means *your reply in that thread was opened*.
  - **Paperclip** — the message has attached files. Inline photos, signature images and externally loaded images are part of the email body.
  - **Small filled VIP star** — the sender is marked as a VIP.
  - **Initials or status chip** — the assignee or current status of a shared thread.
  - **Bounced** — delivery of a sent message failed.
  - **Exclamation mark** — Seamless flagged a possible phishing or lookalike risk.
  - **Countdown** (orange `Nd`) — the retention sweep will move this to Trash in N days. Open it and keep it to cancel.
  - **Note icon** — a private note is attached.
- **Date**.

### Account color dots

Each account you connect gets its own color, set in **Settings > Accounts**. In the unified inbox — where every account's mail is merged together — the colored dot at the very start of each row tells you at a glance which account a message arrived on. Hover the row to see the mailbox and recipient. For catch-all mail, the tooltip shows the original delivery address when your provider supplies it.

![Blue and purple account color dots marking two accounts in the message list](/manual/account-color-dots.png)

In this example, blue marks one account and purple another. Add more accounts and each gets its own distinct color.

## Bulk actions

Tick one or more checkboxes and a bulk toolbar appears: mark read/unread, move, label, snooze or delete many messages at once.

### Select everything that matches

1. Tick the **box at the top-left of the list** (it is always visible). This selects only the rows on the current page.
2. A banner appears: *All 120 conversations on this page are selected. **Select all 3,000 conversations in this view**.* Click the link.
3. The banner now says all 3,000 are selected. Choose any bulk action (mark read, delete, label, move…). It applies to every match, not only the rows you can see.
4. Click **Clear selection** to cancel.

**Limit:** one bulk action handles up to **20,000** messages. If a view has more, the banner says so — select the first 20,000, do the action, then repeat.

## The reading pane

Opening a message from the list shows the whole conversation. In a conversation with unread mail, the reader expands the unread messages and scrolls to the one you opened or the first unread message. Collapsed messages show the sender, recipient hint, time, and preview. Click a sender row to expand that message, or use **Expand all** and **Collapse all** beneath the subject.

Plain-text mail uses a narrow reading column. Recognised signatures appear in quieter text. Expand quoted replies in place. Click an attachment card or its eye icon to preview a supported image or PDF. Use the download arrow to save the original file.

Select the arrow beside **To** to see delivery details. Press **Escape** or click outside to close. Mail and signing domains and transport come from message headers when available. These claims do not prove the sender’s identity. The sidebar toggle beside **Focus** hides or restores folders. The other panel button controls **Message details**.

The toolbar groups filing actions, read status, star, labels, move, and snooze. Hover over an action to see its shortcut where available. Use **More** for actions such as **Teach the AI about mail like this**, **Print**, **View original**, **Download .eml**, filters, sender blocking, and configured integrations. **Summarise with AI** sits beside the conversation information. Click **Focus** or press **F8** to hide the mailbox sidebar, message list, and Message details. Use **Exit focus** or press **F8** again to restore them. Drag the left edge of Message details to resize it, or focus the divider and press the left or right arrow. Double-click the divider to reset its width.

### Message details sidebar

Use the panel icon in the toolbar to hide or open **Message details**. The panel sits beside the conversation when there is room and below it on narrow screens. The reader remembers its visibility and width. Details follow the expanded message as you scroll. Use the sender and date menu to inspect another message.

The sidebar shows participants and, when available, sender contact activity, attachments, and up to three related conversations. Open the contact details beside a participant or choose **Mail with** the sender to find their messages. **Message Open Info** appears on tracked mail and groups repeated proxy hits from the same network and minute. Select **View full activity report** for the complete report. Expand **Message Activity** or **Headers & Technical Details** for history, message addresses, delivery details, or original headers. The message’s More menu can take you directly to those sections.

## Outlook attachments and PDF invoices

Open a message on the web or Android to see files packed inside Outlook’s **winmail.dat**. Seamless keeps the original message and displays the enclosed files separately, including in older messages. Reopen an older message to refresh its attachment list. If the wrapper is damaged, unsupported or over 50 MiB, you can still download it.

Seamless also recognises PDFs sent as generic binary files or marked inline. On the web, select the PDF to preview it (up to 20 MiB). On Android, tap the attachment to open it in a PDF viewer or save it.

## Labels

Labels are colored, work across all accounts, and each carries its own **retention** (see AI, rules & retention). The sidebar groups flat labels with a shared slash prefix, such as Staff/Docs and Staff/Timesheet, under a collapsible heading.

- **Apply / remove** — use the tag menu in the reading-pane toolbar to toggle labels on the open message. On the applied chips, click the **×** to remove a label directly.
- **Recolor** — click the **color dot** in front of a label (in the sidebar or in Settings > Labels) to open the color palette and pick a new color; it updates everywhere.
- **Create / edit** — **Settings > Labels**, or the **+** next to the sidebar LABELS heading. Give it a name, a description (which the AI uses to categorize), a color, and retention rules.

## Snooze

Snooze hides a conversation from your Inbox and brings it back, unread and at the top, at the time you choose.

- Click the **clock** icon on a row (hover it), in the reading toolbar or in the bulk bar, use **Snooze** in the
  right-click menu, or press **b**.
- Choose **Later today**, **This evening**, **Tomorrow** (8 am), **This weekend** (Saturday 8 am), **Next week**
  (Monday 8 am), **Someday** (30 days) or **Pick date and time…**. Times use your selected display zone; choices that have already
  passed today aren't offered.
- The whole conversation is snoozed, and snoozed mail doesn't count as unread. Look in **Snoozed** (sidebar, under
  *Scheduled*) to see what's waiting — the list shows when each one returns. Right-click > **Remove snooze** brings one back now.
- If someone replies while a conversation is snoozed it comes back straight away (turn this off in
  **Settings > Sending > Sending and snoozing**).
- When it returns you get a **Back in your Inbox** notification.

## Private notes

Choose **Personal note** from the message’s **More** menu to open its note in **Message details**. Choose **Message** to keep a note on one email or **Thread** to keep it for the whole conversation. Changes save automatically as you type and the card shows the last edit time. Pin a note to give it priority when you reopen the inspector. The note icon marks messages with a private note or a private note on their thread. In shared mailboxes, use **Team notes** to write something your teammates can see.

## Moving & cleaning up

Every message has the same set of actions in four places:

- **Hover** a row: Archive, Delete, Mark read/unread, Report spam fade in on the right. On a phone, **swipe left** to archive and **swipe right** to toggle read.
- **Right-click** a row: Reply, Reply all, Forward, Mark read/unread, Star, **Label ▸**, **Move to ▸**, Archive, Report spam, Delete, **Block sender**, **Create filter from this…**, Open report (tracked mail), Print, View original, Download .eml.
- The **reading-pane toolbar** (the ⋮ button holds the full menu).
- The **bulk bar** when rows are ticked. Tick the box at the top to select the page; a banner then offers **Select all N in this view** — the action then runs on the server across every matching message.

Archive, Delete, Spam and Move show an **Undo** for 5 seconds (bulk actions too). Delete moves mail to the **Bin**; deleting from the Bin or Spam is permanent and asks first. **Block sender** makes a filter that sends their future mail to Spam.

## Mailbox categories and the switcher

The button in the top-right shows where you are — **Unified**, a category (**Work**, **Personal**, **Disposable**, **Monitor**, or your own) or a single mailbox — with its unread count. Click it (or press **Ctrl+Shift+K**) for the list: categories first, then recently used accounts and every mailbox A–Z. Search by name, email address, or category, and use the arrow keys and Enter to switch. Shortcuts: **g u** Unified, **g w** Work, **g p** Personal, **g x** Disposable.

Everything follows the scope: the list, folder counts, label counts, Starred and search. In the web sidebar, each label badge shows the total number of messages with that label in the selected scope. Hover over it to see how many are unread. The choice is remembered and is part of the address (`/mail/work/inbox`), so a reload keeps it. Assign mailboxes to categories in **Settings > Accounts > Categories** (drag a mailbox onto a category; one mailbox can be in several).

## Sidebar

Inbox (with **Review** under it when the AI needs a decision), Starred, Drafts, Scheduled, **Snoozed**, Sent, **Templates**, **Spam**, **Archive**, **Bin**. Labels follow, A–Z by default, nested under their parent. Reorder the folders and choose what lives under More in **Settings > Labels > Sidebar**. When the scope is a single mailbox, its own folders appear under **Folders**.

## Labels

**Settings > Labels** lists every label with its message count. Nest a label inside another, choose whether it shows in the sidebar **always**, **only if unread**, or is **hidden**, and sort the sidebar A–Z, manually or by count. Tick two labels to **merge** them (messages, rules, filters and AI memory all move to the one you keep), or tick several to delete them.

## Keyboard shortcuts

Press **?** for the full list. Turn shortcuts on or off there or in **Settings > General**.

### Gmail-style navigation and selection

| Action | What Seamless does |
| --- | --- |
| Click **Inbox**, another folder, a label, or a pinned view in the sidebar | Returns to that list, closes the open message, and clears bulk selection. Clicking the active folder works too. |
| Press **g**, then **i**, **s**, **b**, **t**, or **d** | Opens Inbox, Starred, Snoozed, Sent, or Drafts in the current mailbox scope. |
| Press **j** or **k** in a list, then **Enter** or **o** | Highlights the older or newer row. Open it when you are ready to read. |
| Press **j** or **k** while reading | Opens the adjacent loaded message in the current list. |
| Press **u** or click the back arrow | Returns to the current list. **Shift+U** marks the open message unread and returns to the list. |
| Press **x** or a selection shortcut | **x** toggles the highlighted or open message. Press `*` then **a** or **n** to select loaded rows or clear the selection. Use **r** or **u** for read or unread, and **s** or **t** for starred or unstarred. |

The other shortcuts include **e** to archive, **#** to delete, **!** to report spam, **s** to star, **Shift+I** to mark read, **l** to label, **v** to move, **r/a/f** to reply, reply all, or forward, **c** to compose, and **/** to search. [Gmail keyboard shortcuts](https://support.google.com/mail/answer/6594/keyboard-shortcuts-for-gmail-computer)

## Themes

**Settings > Appearance**: the **Seamless** theme is the original look; **Rolltop** is warm and paper-toned with serif titles; **Simply Seamless** is a quiet, content-first light theme (actions and checkboxes appear on hover, tinted label pills, quick filters above the list). Pick light, dark or match the system, a custom accent colour, comfortable or compact rows, and a font (Inter by default; any Google font by name), text size (16 by default). The list toolbar also has a compact/comfortable rows toggle next to the split/table toggle.


## Shared mailboxes
Mailboxes shared with you appear under **Shared** in the switcher — see [Shared mailboxes](19-shared-inbox.md).

## Calendar invites

When an email carries a calendar invitation (a `text/calendar` part or `.ics` attachment), a card appears at the top of the message: title, time, location or video link (Google Meet, Zoom and Teams links are detected), organiser and attendees.

- **Times** are shown in your zone (device time by default). If the organiser's zone is different, theirs is shown next to it, e.g. an `America/New_York` 9:00 am meeting shows as 9:00 pm Perth time.
- **Accept / Maybe / Decline** sends a standard reply (an iMIP `METHOD:REPLY`) to the organiser from the address you were invited on, with an optional note. The card then shows what you answered.
- A later update to the same event (same UID, same or higher sequence) refreshes the card; a cancellation marks it **Cancelled** and turns off the reply buttons.
- **Download .ics** is always available.
- **CalDAV (optional):** connect a calendar with `PUT /api/calendar-connection {url, username, password}` (password stored encrypted). The card then offers **Add to calendar**, which saves the event to `<calendar-url>/<uid>.ics`. There is no settings screen for this yet, and conflict checking against your calendar is not built.
- On a shared mailbox, viewers can see the card but only responders and managers can reply.

## Newsletters

Seamless recognises newsletters and bulk mail from their headers (`List-Unsubscribe`, `List-Id`, `Precedence: bulk/list`, and the markers
mailing services add, such as Mailchimp, SendGrid and Mailgun).

**The first time** a sender's newsletter reaches you, a slim bar appears above the message with three choices:

- **Keep in Inbox** – nothing changes; the bar stays out of your way afterwards.
- **Read later** – this issue and every future one from that sender skip the Inbox and wait in the **Read later** folder
  (there is no sidebar entry for Read later at the moment). The list shows each item's estimated reading time (words ÷ 230 per minute). Read later items don't
  count towards the Inbox's unread number.
- **Unsubscribe** – see below.

Mail from a **VIP** sender and mail you have **snoozed** is never moved by this feature.

**Unsubscribe.** If the newsletter supports one-click unsubscribe (RFC 8058), Seamless sends the request for you from the server
(private and local addresses are refused, like webhooks). Otherwise, if it has a `mailto:` address, Seamless sends an empty
"unsubscribe" mail from the address the newsletter was delivered to. If it only has a web link, the link opens in a new tab for you
to finish. Afterwards a filter called *Unsubscribed: sender* moves that sender's future mail to the Bin (or Archive – your choice)
and the sender is remembered as *Unsubscribed*. Delete the filter to undo it.

**Settings** (Settings → Newsletters):

- *Archive a Read later item once I have read it* (off by default).
- *Delete Read later items after N days unless starred* – on by default, 30 days. It moves items to the Bin, follows the
  retention **dry-run** switch, and skips starred, VIP and snoozed mail.
- Where an unsubscribed sender's mail goes (Bin or Archive), and the list of senders you have decided on.

There is no newsletter digest email.

## Message activity

Choose **Message activity** from a message’s More menu or expand it in the details sidebar to see recorded folder moves, classification decisions, filter matches, retention and provider cleanup events, and shared-thread assignments. Your automation details are private. Mailbox members can see shared moves and assignment changes. An **Undo move** button appears when the latest move can still be reversed and you have permission to move the message. Provider cleanup and permanent deletion have no undo in this panel.
