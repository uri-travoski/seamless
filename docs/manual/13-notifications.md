# Notifications

## The bell

The bell in the top-right corner shows your unread count and the latest 20 notifications. Click a new-mail or email-open notification to go straight to the message. Opening a message or marking it as read also clears its new-mail, saved-view, snooze, and email-open notifications from the unread count. In a conversation, opening an individual message clears the notifications linked to that message. **Mark all read** clears the badge, and the gear opens notification settings.

### Green eye notifications

**Someone opened your email** appears when a tracked message you sent records a recipient open. Repeat tracked opens can group into a single entry with a count. Tap it to open the sent message. On the web, use **View full activity report** in the Message details sidebar for more detail. Reading messages in the Seamless web or Android app only updates their read state and existing notifications.

Recipient opens appear under **Opened** in the web notification filters. Use the **In-app** and **Push** controls under **Settings → Notifications**. In-app notifications are enabled by default. On Android, tap the bell next to the mailbox selector to see notifications. This list works without Android push permission.

## All notifications

**See all notifications** opens the full list, with filters that stay in the address bar (so you can bookmark a view):

- **All / Unread / Read**
- **Type** — New mail, Opened, Reminders, Follow-ups, Snooze, Send failures, Sync errors, Backups, Security, Leads, Smart views, Assignments
- **Mailbox or category**
- **Date** — today, last 7 or 30 days, or a custom range
- **Search** in the title and text

Choose 25, 50 or 100 per page. Tick notifications to mark them read, unread, or delete them.

## Silence a mailbox

In Seamless, open **Settings > Accounts > Mailboxes** and uncheck **Show notifications** on the mailbox. In Viewer, find the same checkbox under **Settings > IMAP backup**. New mailboxes start with the checkbox enabled. Turning it off silences the mailbox across the web notification centre, browser push, and Android push and background checks.

## Settings > Notifications

**Notification delivery** shows why a mailbox is off, the current browser subscription state, and whether the server is set up for Android push. It links to the relevant controls. To check Firebase end to end, ask an administrator to send a test from **Settings → Integrations → Mobile push** and look for it on the phone.

- Expand **Notification types and channels** to see a row per type with **In-app** (the bell) and **Push**.
- **Mute mailboxes** — a muted mailbox still gets mail, it just doesn't notify.
- **Quiet hours** — set **From** and **Until** in the time zone shown. Push is held during that period while the bell continues to receive notifications.
- **Sound** — a short chime when something new arrives.

The **Mailbox space** rows warn you (and the administrators) at 80 % and 100 % of your storage limit; they never stop mail arriving ([details](29-administrator.md)).

Browser push needs to be enabled once per browser in **Settings → Notifications → Push notifications**. In Android Settings, check **New mail**, **Mailboxes that can notify**, and system notification permission. "New sign-in" notifications are off by default; turn them on here if you want one every time someone signs in.

## VIPs

A VIP is an address (`boss@example.com`) or a whole domain (`bigclient.com`) you never want to miss.

- **Mark one:** right-click a message (or the ⋯ menu) → **Mark sender as VIP**, or add it under **Settings > Notifications > VIPs**. VIP mail shows a ★ badge in the list.
- **Never auto-removed:** the AI and your rules can still label VIP mail, but nothing archives, moves or deletes it automatically, and the retention sweep skips it. Marking a sender VIP also cancels any pending deletion on their existing mail.
- **Always notifies:** VIP mail raises a bell notification and a push even if "New mail" is switched off. By default it also ignores quiet hours; untick **VIP mail ignores quiet hours** to hold its push like everything else. A muted mailbox stays muted.
- Search with `is:vip`; a **VIPs** smart view is offered in the sidebar suggestions.

