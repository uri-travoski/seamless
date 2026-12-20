# Getting started

Seamless is a self-hosted, AI-native webmail app. It unifies all your email accounts into one inbox, files mail automatically, and keeps only what is worth keeping. This manual covers every feature — use the list on the left to jump around.

## Find a setting or message

Press **Ctrl+K** (Mac **Cmd+K**) to search actions, settings, mailboxes, contacts and mail. Type **safe delete** to find provider cleanup, then choose the mailbox whose copies you want to manage. Use the arrow keys and Enter to choose a result, or Escape to close.

Settings groups related pages under General, Accounts, Email, Notifications, Organisation, AI & automation, and System & security. Your role and Viewer mode determine which pages are available. Under **General → Message dates and times**, keep **Device** to follow this device or select a time zone and regional date format. The preview uses the selected zone. Quiet hours have their own time zone. Check the zone on the schedule picker before choosing a send time.

## First run

The very first account you create becomes the **admin**. Pick an email and password on the login screen and you are in. Admins can add more users under **Settings > Users** (reset passwords, disable people, set storage limits: see [Administrator tools](29-administrator.md)); each user has their own accounts, labels, filters, AI configuration, and mail — nothing is shared between users.

## Connect your first account

Nothing shows up until you connect a mailbox. Open **Settings > Accounts > Add mailbox** and enter your IMAP/SMTP details, or connect **Gmail** or **Microsoft** with OAuth. Choose **Import Gmail Takeout** to open a Gmail archive, or **Add POP3 mailbox** to download mail from a POP3 provider. See [Accounts & providers](05-accounts-providers.md) for the full walkthrough. Once connected, Seamless syncs in the background and mail appears within seconds.

## The layout

- **Top bar** — the app name, **search**, a **connection indicator** when the server or a mailbox needs attention, the **mailbox switcher** (Unified, Work, Personal, Disposable or a single mailbox) and the **notification bell** and, at the far right, the **menu**. The **magnifier bar** has a small **sliders** button at its right end that opens the search options (see [Searching](03-searching.md)).
- **Sidebar** (left) — Compose, your folders and labels, and a footer bar (see below). Switch accounts using the top bar.
- **Message list** (middle) — the mail in the current view.
- **Reading pane** (right) — the open conversation.

Two layouts are available (switch in **Settings > Appearance**, or with the layout button above the list):

- **Split view** — list beside the reading pane.
- **Table view** — a full-width Gmail-style list; clicking a row opens the message.

## Read the inbox and toolbar icons

![Example Unified Inbox with mailbox selector, folders, inbox filters, and message badges](/manual/getting-started-inbox.png)

| Inbox icon | What it means |
| --- | --- |
| Coloured dot | The mailbox that received the message. Hover a row to see the mailbox and the recipient, including the original address for catch-all delivery. |
| Checkbox | Select a message or conversation. The checkbox above the list selects the current page. |
| Star | Mark a message for quick access under **Starred**. |
| Filled unread dot | The message is unread. An open envelope in a toolbar is the action to mark it read, and a closed envelope marks it unread. |
| Eye with a count | Tracking recorded an open on sent mail. A reply arrow beside the eye means a sent reply in that conversation was opened. **Message Open Info** separates likely automatic hits from other opens. |
| Paperclip | The message contains an attachment. |
| Note | There’s a private note on the message or conversation. Select the note icon in the reader to open or edit it. |
| Pushpin | The conversation is pinned. |
| Exclamation or warning | Seamless flagged possible phishing or a lookalike sender. |
| Number ending in **d** | Days until a retention rule moves the message to the Bin. |
| Magnifier / sliders | Search mail, or open advanced search options. |
| Bell | Open notifications. Its count indicates unread notifications. |
| Inbox icon in the top bar | Switch between Unified Inbox, a category, and an individual mailbox. |

![Example open conversation with message actions, message details, and open tracking](/manual/getting-started-reader.png)

| Reader and selection toolbar icon | What it does |
| --- | --- |
| Left arrow | Returns to the current message list. |
| Envelope | Changes read or unread status. |
| Spam / shield action | Moves suspected spam to the Spam folder. |
| Archive box | Removes the message from the Inbox and keeps it in Archive. |
| Bin | Moves the message to the Bin. In the Bin, the delete action removes it permanently. |
| Clock | Snoozes the message until the chosen time. |
| Folder / tag | Moves the message to a folder or applies a label, respectively. |
| Star / note | Stars the message or opens its personal note. |
| Reply arrow / double reply arrow / forward arrow | Replies to the sender, replies to all eligible participants, or forwards the message. |
| Panel icon | Opens or closes Message details. |
| Three dots | Opens additional actions. |

Hover a toolbar icon to see its action name. Actions depend on the folder and selected message. Viewer offers the controls available for your archive.

## Change the web theme

**Ansa** uses an indigo header, Inter typography and compact outline folder icons in the existing Seamless layout. Select it under **Settings → Appearance → Theme**. It supports Light, Dark and Match system.

Open **Settings → Appearance** and choose a theme. **Mist** uses soft blue accents, rounded panes and a lightly translucent toolbar when your browser supports it. **Graphite** uses opaque surfaces, sharper dividers and violet accents. Both work in **Light**, **Dark**, or **Match system**, and in both Seamless and Viewer. The theme's system font is used at the default font setting. You can still choose a custom font, accent, layout or density.

## The top-right menu

Click the menu button at the far right of the top bar. It is grouped so you can find things quickly:

1. **Check New Mail** — asks every connected mailbox for new mail right now.
2. **Theme** — three buttons (Light, Dark, System). Your choice is saved to your account and follows you to other devices.
3. **Settings**, **Help**, **Keyboard shortcuts**.
4. **Log out**.

Administrator pages live inside **Settings** (the tabs marked admin), not in this menu.

## Finding a setting

**Settings** is grouped into sections (Mail, Organize, Automation, Storage, Security & access, and so on). At the top of the Settings menu is a **search box**: type what you want — *trash*, *bin*, *retention*, *deleted*, *signature*, *backup* — and the matching settings are listed; click one to jump straight to it. Trash and retention live under **Storage**.

## The sidebar

- **Compose** — start a new message.
- **Inbox, Starred, Drafts, Scheduled, Snoozed, Sent, Templates, Spam, Archive, Bin** — your folders, in that order (Snoozed sits under Scheduled, Archive just above Bin). Change the order in **Settings > Labels > Sidebar**. Every connected account's Inbox is merged into one, and each account gets its own **coloured dot** at the left of a row (it turns into a tick-box when you point at the row) so you can tell them apart.
- **Review** — appears only when the AI is unsure about some mail and wants a quick decision from you.
- **Labels** — your colored labels, across all accounts. Click the **+** on the right of the LABELS heading to add one; click the **color dot** in front of a label to recolor it.
- **Folders** — when the switcher shows a single mailbox, that mailbox's own folders appear here.
- **Footer bar** (bottom): Settings, Log out and *check all mailboxes for new mail* now live in the **menu** at the top-right. The footer holds:
  - **Space used** by whatever the switcher shows — just the size, e.g. *23GB* or *1.4TB*, at the far left of the footer. Hover it for the message count.
  - **Show/hide sidebar** — shrinks the sidebar to icons.

Open the top-right menu and select **Help & manual** to read this manual in a new tab. Choose **Keyboard shortcuts** from the same menu or press **?**.

## The philosophy

- **Delete by default, but never silently.** Everything gets a disposition. Mail on a countdown shows an orange badge (`10d`). Deletions go to Trash first with a grace window; protected labels are never touched; every action is logged.
- **Safe to keep too long, never safe to delete too early.**
- **Every correction teaches it.** Relabel a message and similar mail lands right next time. You can also **Teach the AI** in plain English (see that page).

## Where to next

- **Reading & organizing mail** — the list, badges, labels, and the reading pane.
- **Searching your mail** — the search box and its operators.
- **Composing & sending** — the editor, attachments, send later, open tracking.
- **AI, rules & retention** and **Teach the AI** — how mail is filed and cleaned up automatically.
- **Devices & contacts** — connect your phone or desktop mail app.
- **[Manual index](00-index.md)** — every page grouped by task. In Settings, the **?** at the top right of each tab opens
  the page that explains it.
- **[Sending & receiving mail](25-sending-receiving.md)** and **[Stopping unwanted senders](26-stopping-unwanted-senders.md)**.
