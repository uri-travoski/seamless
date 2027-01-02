# Seamless for Android

Seamless for Android is a small, native app for your own Seamless server. It uses the same sign-in, mailboxes, labels and saved searches as the web app. This guide covers Android app **2.16.0** with a current Seamless server. The app supports **Android 8.0 and later**.

## Choose live Seamless or Viewer

| What you want to do | Which server to use |
|---|---|
| Read and reply to new mail, send messages, and organise a live inbox | Sign in to **Seamless**. Its default web port is **4900**. |
| Read and search historical mail imported or backed up by Viewer | Sign in to **Seamless Viewer**. Its default web port is **4902**. |
| Search current mail and the archive from one app session | Sign in to **Seamless**, pair it with Viewer in the web settings, and use **Also search Viewer** on Android. |

Seamless and Viewer can run on the same machine, but the supplied stacks keep separate accounts and mail databases. Use the login configured on the server you are connecting to. Viewer protects backed-up mail from folder moves and deletion. You can read mail, search, download attachments, and work with your personal notes. Sending, replying and forwarding are available on live Seamless. To connect a backup source, import an archive, or change storage settings, use the [Viewer web app](30-viewing-old-mail.md).

## Install or update the Android app

1. On the phone, open the [Seamless GitHub releases](https://github.com/uri-travoski/seamless/releases) and look for a release named **Seamless Android**. Download its `seamless-<version>.apk` asset. If your administrator supplies the APK, use the copy they provide.
2. Open the downloaded file. If Android asks whether to allow installs from that source, follow the prompt for your browser or file manager, then return to the installer and tap **Install**.
3. Open **Seamless**. When upgrading, install an APK signed with the same key over your current app to keep its settings and sign-in. A signing mismatch can prevent an update. Ask your administrator for the matching APK before removing an existing installation.

For builds installed from GitHub, open **More → Settings → About → Check for updates**. If the app offers an update, open the release and install its APK. Developers can build the app from `mobile/` and use `adb install -r seamless-2.16.0.apk` from a connected computer. An administrator can also arrange for their server to serve the file at `/downloads/seamless.apk` using `SEAMLESS_APK_PATH`. In Docker, the configured path must be readable inside the app container.

## Connect and sign in

1. Put the phone on a network that can reach the server. For a home server, use the same Wi-Fi network. If your server is reached through a VPN, connect that VPN first.
2. Enter the full server address, including `http://` or `https://` and any nonstandard port. For example, use `http://192.168.1.20:4900` for live Seamless on that LAN, `http://192.168.1.20:4902` for its Viewer, or `https://mail.example.com` for a server with a public HTTPS address.
3. Tap **Check**. Verify the server name and version the app shows. For a LAN server, use the server computer's LAN address. `localhost` and `127.0.0.1` on Android refer to the phone itself.
4. Enter the email and password for that Seamless or Viewer instance, then tap **Sign in**. If you enabled two-factor sign-in, enter your current six-digit code or use a recovery code.
5. Choose whether to allow Android notifications. You can change this later in **Settings → Notifications**.

The app accepts plain HTTP on a private network. Use HTTPS for a public server. To change servers, sign out through **More** and choose **Change** beside the displayed server address. In the web app, **Settings → Security → Where you're signed in** lets you revoke a phone's session. Android may also ask you to sign in again if the session expired or an administrator disabled the account.

## Find and organise mail

- **Switch mailboxes.** Tap the folder and scope at the top left for **Unified Mailbox** (blue dot), a category such as Work, or a single mailbox. Your selection scopes the list, counts and local search. The app remembers your choice.
- **Browse and refresh.** Tap **Inbox** in the bottom navigation to return to your inbox. Scroll the filter bar for **All**, **Unread**, **Attachments**, **Waiting** and **Starred** or a pinned smart view. New messages appear automatically while the app is open. Pull down to check manually. More messages load as you scroll.
- **Read the indicators.** Unread mail appears in bold with a blue dot. A star marks flagged mail, the paperclip marks a real attachment, and a document icon marks a personal note. A subtle ring around the initials identifies the mailbox in mixed lists. The first label appears beside the preview with a count for additional labels, and selecting a message places the checkmark in the sender’s initials circle. Open **Message details** for the original catch-all recipient.
- **File mail in live Seamless.** Swipe right to archive or left to delete with the default settings. Use the **Undo** action when shown. Long-press to select several messages, then choose a toolbar action. You can change either direction in **More → Settings → Mail**.
- **Open More.** Find your folders, labels, smart views, Settings and Help. **Manage labels** lets you create, rename, nest or delete labels. Removing a label keeps the messages. Shared labels are subject to your mailbox permissions.

## Two-factor sign-in

Open **More → Settings → Security → Two-factor sign-in → Set up authenticator app**. Scan the QR code on another device or tap **Copy setup key** and add a time-based account manually in your authenticator. Return to Seamless, enter the current six-digit code and tap **Turn on**. Save your recovery codes before closing the dialog. The [security guide](12-security.md) explains how to manage them. App lock is a separate setting for this phone.

## Contacts

Tap a sender’s initials in the inbox to compose, find **Mail with** that address or **Add to My Contacts**. Tap the rest of the row to read the message. Tap the magnifying glass in the header to search mail.

In **Contacts**, tap the envelope for a new message or tap a name to see all addresses and phone numbers. **Mail with** finds messages in either direction within the selected mailbox scope. Tap a phone number to open your dialer. Use **Trusted** to narrow either list to trusted contacts.

Tap **Contacts** to search **My Contacts** or inspect **Collected Contacts** recipients. Choose **Keep in My Contacts** to add a suggestion to My Contacts. With Seamless 2.12.2 or later, receiving mail alone creates no contact. After sending, eligible recipients are available in Compose autocomplete, including a phone number when the server can match one. Open a message’s details and use **Keep contact** to save its sender manually.

With Seamless 2.13.0 or later, tap a name and choose **Mark as trusted** in either list. You can remove manual trust until the third recorded send. Three recorded sends, including replies, earn the **✓ Trusted** badge automatically. The badge leaves the contact in its current list.

## Follow-up reminders and catch-all replies

Before sending, open **Send options → Remind me if no reply…**. For a sent message, open **More → Remind if unanswered…**. Choose a delay. Use **Waiting** above the inbox to find your active or due reminders, and **Cancel reminder** on the sent message to stop one.

With Seamless 2.12.1 or later, reply to mail sent to a configured catch-all alias and check the selected address in **From**. Tap **From** to choose another authorised sender in a reply or new message. See [Sending from a catch-all alias](01-getting-started.md#sending-from-a-catch-all-alias) for setup.

## Search mail and attachments

Tap **Search** in the bottom navigation to use recent searches, contact suggestions or operators such as `from:`, `label:` and `has:attachment`. Tap the tune icon to choose sender, recipient, subject, terms, mailbox, label, attachment type, filename, size or date range. Use `filename:invoice*.pdf` for a filename pattern and `attachment:vermilion` to search text the server extracted from attachments.

When a file matches, the result shows its filename and a text snippet. OCR matches in scanned PDFs can also show the page number. To enable recognition for English text in scanned PDFs and attached images, visit **Settings → Health → Scanned attachment search** on the server. The server does the indexing and recognition. Allow time for existing mail to be indexed after you enable it. See [Searching your mail](03-searching.md) for operators and scope.

### Search a paired Viewer from live Seamless

1. The live server administrator configures `SEAMLESS_VIEWER_URL` and, if the browser uses a different address, `SEAMLESS_VIEWER_PUBLIC_URL`.
2. On the Viewer web app, open **Settings → General → Search Seamless Viewer** and create a search token. Enter it in the same section on the live Seamless web app. For setup details, see [Search a paired Viewer](03-searching.md#search-a-paired-viewer).
3. Run a local search in the Android app signed in to live Seamless. Tap **Also search Viewer**. Use **Previous** and **Next** to page through archive matches, or **Show local results** to return to the live results.
4. Tap an archive result to open it in your browser. Sign in to Viewer there if prompted. The token limits search to mailboxes accessible to the Viewer account that created it.

## Read a conversation

With Seamless 2.14.0 or later, open a sign-in email and tap **Copy code** above the message body. Android marks the copy as sensitive so supported keyboards and clipboard previews can hide it. Paste only into the app or site where you requested the code. If no card appears, check the message itself.

Tap a message. Older read replies are collapsed so you can reach the newest messages first. Tap a sender row to expand or collapse it, and tap the recipient line to open **Message details** with the full addresses, mailbox and date. On larger screens, the conversation is centered in a capped reading column.

- **Personal notes.** Below the message body, tap **Add note** or **Personal note** to open the note card, enter your text, then tap **Save note**. Only your account can see the note. It stays with the message on the server and is never sent in a reply.
- **Message Open Info.** For tracked mail in live Seamless, **Message details** shows estimated opens, likely automatic opens and the last estimated open when available.
- **Activity.** Tap **Activity** below the message to see available rule or AI decisions, assignment changes, and folder moves. Tap **Show older activity** for more entries. Live Seamless offers **Undo move** when the server says the latest move can still be reversed and you have permission.
- **Images and links.** Remote images start hidden. Tap **Show images** for this message, or **Always from this sender** to remember the sender on this phone. Inline images come from the server. When you tap a link in HTML mail, the app shows its real destination before opening it. JavaScript is disabled in message bodies.
- **Attachments.** Tap a file and choose **Save to…** to save it through Android's file picker, or **Open with…** to use another app. Temporary open-with copies share a 24 MiB cache. Use **Save to…** for larger files.
- **Invitations and warnings.** Supported invites show an RSVP card. Seamless shows phishing warnings and the OpenPGP or S/MIME status supplied by the server. Use live Seamless to send an RSVP.
- **Classification.** When available, **Filed by AI · why?** shows the reason for filing. **Wrong? Fix it** lets you correct the label.

## Write, reply and send in live Seamless

1. Tap the floating pencil **Compose** button, or choose **Reply**, **Reply all** or **Forward** below a conversation.
2. Check **From**, especially with more than one business identity. Add recipients with a comma, the keyboard action or a contact suggestion. Expand the recipient area for **Cc** and **Bcc**.
3. Write your message. Use the formatting toolbar and the paperclip to add files from Android's file picker. The app shows a short plain-text preview of your signature. It sends the full formatted signature, including colours, links and images. Edit it on the web under **Settings → Accounts → Edit → Identity**.
4. Tap **Send**, or use the clock to schedule sending. The send countdown starts at 10 seconds by default. Tap **Cancel** before zero to bring the message back into the editor. Turn it off or change the duration in **Settings > Mail**.

Compose opens in a full-screen editor. The app prompts you to save or discard unfinished work when you close it. Reopen saved drafts from **More → Drafts**. If sending fails because you are offline, your draft remains available. Other apps can open Seamless through **Share → Seamless** or a `mailto:` link.

## Notifications, app lock and other settings

- **In-app notifications.** A blue dot on the bell means there are unread alerts. Tap the bell to see notifications. A green eye marks tracked recipient opens. Tap a mail notification to open the associated message. Reading a message clears its arrival and open notifications from the unread badge with Seamless 2.10.25 or later. Use **Mark all read** to clear the entire badge or the refresh button to fetch newer entries.
- **Android system notifications.** Choose new mail, critical alerts, and whether to hide message content. Open **Mailboxes that can notify** to choose which accounts can send new-mail notifications to Android. Monitor and Disposable accounts start off, and you can turn either on. The selection applies to push and background checks. The mailbox picker explains when the web **Show notifications** checkbox or your notification preferences silence an account. Check **How you are notified** to see whether this device receives push or checks periodically. Tapping a system notification opens the message or alert. Dismissing it leaves the message unread.
- **Push and background checks.** When Firebase push is active the app cancels periodic polling. Otherwise it checks for unread mail and alerts about every 15 minutes, subject to Android's background scheduling. **Check now** in notification settings runs an immediate check. Read-only IMAP backup arrivals do not generate new-mail notifications.
- **App lock.** In **Settings**, turn on **App lock** and choose a six-digit PIN. If your device supports it, **Unlock with fingerprint** uses your Android fingerprint with the PIN as backup.
- **Reading and appearance.** Choose conversation view, theme, text size or swipe actions. **Default From** overrides the web default on this phone for new messages. Choose **Server default or current mailbox** to use the address selected in **Settings → Accounts** on the web. Without a server default, the app tries the mailbox you’re viewing. Replies still match the receiving address.
- **About.** Check the app version, server address and server version. GitHub builds also show the update checker.

### Configure push as an administrator

1. In Firebase, create or open the project for your deployment and register Android package `au.sam.seamless`. Put that project's `google-services.json` in `mobile/app/` before building the Android app.
2. Generate a service-account key for the same project. In live Seamless, open **Settings → Integrations → Mobile push (Firebase)**, paste the private key JSON and save it.
3. Sign in on the phone, allow notifications, and use **Send test push to my phone** on the server. Turn on **Hide message content** on the phone if you want push messages to omit mail previews.

The server can run without Firebase. An Android build without the matching Firebase configuration uses background checks. See [Critical alerts](31-alerts.md) for alert setup.

## Troubleshoot connection or sign-in

| Symptom | What to check |
|---|---|
| **Check** cannot reach the server | On the phone, open the same address in a browser. Check Wi-Fi or VPN, the server IP, the scheme and the port. A guest Wi-Fi network may isolate devices from one another. |
| The web page opens on the server computer only | The default Compose configuration binds the ports to `127.0.0.1`. The administrator needs to publish the web port on the LAN interface and permit it through any host firewall. See the Compose instructions below. |
| The server responds but the email or password is rejected | Verify the server name and mode, then try the same login in that server's web app. Viewer may use a separate account. Enter the two-factor code if requested. |
| Viewer search is missing | Check that the live server has a valid pairing in **Settings → General** and that you are signed in to live Seamless. Run a local search first to reveal **Also search Viewer**. |
| Notifications are missing | Check Android's notification permission, the app's mail and alert switches, muted mailboxes and push registration. Try **Check now** to confirm the phone can reach the server. |
| The Android APK refuses to update | Confirm that the installed app and the APK use the same signing certificate and that the APK has a newer version. |

### Publish a web port to the local network

On the server, confirm the LAN address and test the web page from a second device before attempting authentication. For the supplied Docker stacks, you can add a Compose override with a second web port binding on the LAN address. This keeps localhost available and leaves the IMAP and SMTP mappings alone. For example, a live stack at `192.168.1.20` can use:

```yaml
services:
  app:
    ports:
      - "192.168.1.20:4900:4900"
```

For Viewer use `192.168.1.20:4902:4902` in its own override. Start the stack with both its normal Compose file and the override. If a firewall is in use, permit the desired web ports from the LAN subnet. Retain the override in any update job that recreates the containers.

## Privacy and help

Open **More → Help** in Android for the short guide, or use **Help → Seamless for Android** in the web app for this chapter. Your server's privacy policy is available at `/privacy` without signing in. See [Security](12-security.md) for session management and two-factor authentication.
