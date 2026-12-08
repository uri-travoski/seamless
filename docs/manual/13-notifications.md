# Notifications

## The bell

The bell in the top-right corner shows your unread count and the latest 20 notifications. Click a new-mail or email-open notification to go straight to the message. Opening a message or marking it as read also marks its new-mail and email-open notifications as read. **Mark all read** clears the badge, and the gear opens notification settings.

### Green eye notifications

- **Opened in Seamless** records the first time you open a message in live Seamless on the web or Android. The entry is already read and stays in the list so you can return to the message. On shared mailboxes, each reader gets their own entry.
- **Someone opened your email** appears when a tracked message you sent records a recipient open. Repeat tracked opens can group into a single entry with a count. Tap it to open the sent message. On the web, use **Open report** in the message for more detail.

Both appear under **Opened** in the web notification filters. Use separate **In-app** and **Push** controls for the two types under **Settings → Notifications**. In-app notifications are enabled by default. On Android, tap the bell next to the mailbox selector to see notifications. This list works without Android push permission.

## All notifications

**See all notifications** opens the full list, with filters that stay in the address bar (so you can bookmark a view):

- **All / Unread / Read**
- **Type** — New mail, Opened, Reminders, Follow-ups, Snooze, Send failures, Sync errors, Backups, Security, Leads, Smart views, Assignments
- **Mailbox or category**
- **Date** — today, last 7 or 30 days, or a custom range
- **Search** in the title and text

Choose 25, 50 or 100 per page. Tick notifications to mark them read, unread, or delete them.

## Settings > Notifications

- A row per type with **In-app** (the bell) and **Push** (your phone or desktop).
- **Mute mailboxes** — a muted mailbox still gets mail, it just doesn't notify.
- **Quiet hours** — set **From** and **Until** in the time zone shown. Push is held during that period while the bell continues to receive notifications.
- **Sound** — a short chime when something new arrives.

The **Mailbox space** rows warn you (and the administrators) at 80 % and 100 % of your storage limit; they never stop mail arriving ([details](29-administrator.md)).

Push needs to be enabled once per device in **Settings > General**. "New sign-in" notifications are off by default; turn them on here if you want one every time someone signs in.

## VIPs

A VIP is an address (`boss@example.com`) or a whole domain (`bigclient.com`) you never want to miss.

- **Mark one:** right-click a message (or the ⋯ menu) → **Mark sender as VIP**, or add it under **Settings > Notifications > VIPs**. VIP mail shows a ★ badge in the list.
- **Never auto-removed:** the AI and your rules can still label VIP mail, but nothing archives, moves or deletes it automatically, and the retention sweep skips it. Marking a sender VIP also cancels any pending deletion on their existing mail.
- **Always notifies:** VIP mail raises a bell notification and a push even if "New mail" is switched off. By default it also ignores quiet hours; untick **VIP mail ignores quiet hours** to hold its push like everything else. A muted mailbox stays muted.
- Search with `is:vip`; a **VIPs** smart view is offered in the sidebar suggestions.

