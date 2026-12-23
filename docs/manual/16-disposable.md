# Disposable addresses

A disposable address is an alias on **your own domain**. Give each sign-up its own one; if it starts getting junk you can
stop it without touching your real address. Mail reaches Seamless by one of two routes (you can use both, on different domains):

| Route | How it works | Set up in |
| --- | --- | --- |
| **Catch-all mailbox** | Your email provider (MXroute, Migadu, Fastmail, cPanel/DirectAdmin…) delivers *every* address of the domain into one mailbox. Seamless reads that mailbox by IMAP (new mail arrives at once) or POP3 (checked every 2 minutes) and routes each message. | Settings → Accounts → assign **Disposable**, then verify delivery |
| **Cloudflare route** | Cloudflare Email Routing hands each message to a small Worker that posts it to Seamless. See [Accounts & providers](05-accounts-providers.md). | Settings → Accounts → *Own domain (Cloudflare Email Routing)* |

## Set up a catch-all mailbox from Accounts

1. **At your mail provider**, configure the domain’s catch-all (also called a default address or wildcard alias) to
   deliver to one mailbox. For example, make mail to uncreated addresses on `mydomain.com` arrive at
   `catchall@mydomain.com`. Seamless tests this configuration and handles mail once it arrives.
2. In **Settings → Accounts**, select that mailbox. If it is missing, add it once using IMAP or POP3.
   Assign the **Disposable** category and save. If the mailbox is already in that category, choose **Set up catch-all**
   on its account card. You can also start the setup by dropping a mailbox into **Disposable** on the Categories tab.
3. Confirm **Catch-all domain**. Seamless suggests the part after `@` in the mailbox address.
4. Press **Send test mail**. Seamless sends to a unique address on the chosen domain, watches the selected mailbox,
   and checks that it can identify that original recipient. For example, a test to
   `seamless-check-…@mydomain.com` must arrive through `catchall@mydomain.com`. If the test expires, check the provider’s
   routing and send another test. If the test arrives with the wrong recipient, check how the provider forwards it.
5. When you see **Verified**, press **Enable catch-all routing**. The selected mailbox keeps its existing Inbox,
   folders and identity. **Disposable** groups that same mailbox in the switcher. **Manage catch-all** on the account card opens its rules.
   For example, if MXroute delivers `shop@mydomain.com` to `email@mydomain.com`, open the message in
   `email@mydomain.com` and choose **Permanently stop receiving emails at shop@mydomain.com** to stop that alias.
   Direct mail to `email@mydomain.com` remains protected.
6. To free provider space, open **Safe delete** on the same account card. On IMAP, Seamless also saves and clears mail in Sent, Drafts, Spam, Trash, and other accessible folders. POP3 cleanup covers the mail the provider exposes over POP3. Choose **0 days** for no waiting period, or enter a grace period. Leave Safe delete off if you want to keep provider copies.

A **Disposable** category selection starts the setup. Enabling routing requires the successful test and the final
confirmation. You can leave the setup and reopen it later from the account card. Manage domains, unknown addresses, and stopped-address retention in **Settings → Accounts → Disposable addresses**. Manage provider cleanup under **Safe delete** on the mailbox card.

How Seamless finds the address a message was sent to: it reads `Delivered-To`, `X-Original-To`, `Envelope-To` and `X-Envelope-To`
(in that order), then the To and Cc lines. The first address that is one of your disposable addresses, or is on a catch-all domain, wins.
If `Delivered-To` names the intake mailbox, Seamless checks the other delivery headers for the original address.
For example, MXroute may put `catchall@mydomain.com` in `Delivered-To` and `123@mydomain.com` in `Envelope-to`.
Seamless routes that message to `123@mydomain.com`, even if the visible To field is blank.

## Regular IMAP versus disposable catch-all IMAP

Both connections use IMAP to read mail from your provider. A regular connection imports the mailbox and its folders. A verified disposable catch-all connection also checks the original recipient, so one provider mailbox can receive mail for many addresses on the same domain. This lets you stop mail to one recipient while continuing to receive mail to the other recipients. You still need to enable catch-all delivery at your provider.

### Try it with a new address

1. In your provider’s control panel, route unmatched mail for `mydomain.com` to `catchall@mydomain.com`.
2. In Seamless, add `catchall@mydomain.com` under **Settings → Accounts → Add mailbox** with its IMAP and SMTP details. Assign the **Disposable** category.
3. On that mailbox card, open **Set up catch-all**, enter `mydomain.com`, and choose **Send test mail**. When the test is **Verified**, choose **Enable catch-all routing**.
4. Under **Settings → Accounts → Disposable addresses → Where disposable mail arrives**, use **Deliver to the Inbox** so uncreated addresses appear in the inbox.
5. Send a message from an external account to `123@mydomain.com`. Open it in Seamless. The recipient chip should show `123@mydomain.com`. Choose **Permanently stop receiving emails at this address** beside the chip or use the message’s **More** menu, then read the confirmation and confirm. Messages sent directly to `catchall@mydomain.com` have no stop action.
6. Send again to both `123@mydomain.com` and a different alias, such as `orders@mydomain.com`. Only the stopped recipient’s mail bypasses the Inbox. The stop applies for the retention period configured below.

## Mail to an address you have not created
Each domain has a policy (Settings → Accounts → Disposable addresses → *Where disposable mail arrives*; it applies to the Cloudflare route too):
- **Keep out of sight for a week**: the message is held under *Unknown addresses*. **Create this address**
  turns it into a real disposable address and delivers what was held; **Block** drops everything sent to it. Held mail is discarded after 7 days.
- **Deliver to the Inbox**: it arrives like any other mail. This is the default when setting up catch-all delivery from the account card and on the Cloudflare route.
- **Drop it**: discarded; nothing is stored.

## Create one
- **Settings → Accounts → Disposable addresses → + New address**, or **Disposable addresses… + New address** at the bottom of the top-right mailbox switcher.
- Pick the domain, a style (random `k7f2q9`, two words `quiet.river`, or your own prefix `bunnings.x7`), a label, and an expiry
  (1 day / 7 days / 30 days / never). The address is copied for you.
- Creating a disposable address enables receiving. To send from an address, configure a separate send-as identity with an authorised SMTP provider.

## What happens to mail
| Status | Mail sent to it |
| --- | --- |
| Active | Delivered to the Inbox with a chip showing the label; counted. You get a "mail to a disposable address" notification (switch it off per type in Settings → Notifications). **Deleted after a week** unless you keep it (below). |
| Stopped | Goes to the **Bin**, marked read, with no notification and no Inbox entry — but only while **both** limits hold: Seamless has accepted fewer than **100** messages into the Bin during this stop and less than **15 days** have passed since you pressed Stop. The 100th message can still go into the Bin. Once either limit is reached, later arrivals are dropped without storing a message in Seamless. Bin mail is emptied by the normal [Trash retention](27-trash-retention.md). |

Stop and Start replace the old Pause, Resume, Dispose and Undo. **Start** delivers to the Inbox again but does not bring old Bin mail back by
itself (restore it from the Bin if you want it). **Stop** again later begins a fresh 15 days and a fresh 100. If the domain is on the Cloudflare route
you can tick **Reject at the door** (Settings → Accounts → Disposable addresses → *Where disposable mail arrives*): the Worker then refuses mail to a stopped address at SMTP
time and nothing is stored at all (off by default).

Find an address's mail with the search `disposable:<address or part of it>` (or `disposable:<id>`; the **Mail** button in the table), all of it with
`is:disposable`, and mail that came to a stopped address with `is:stopped`.

## Stop and Start

Open a delivered message to the address and choose **Permanently stop receiving emails at this address**. You can use the action beside the address in the reading pane, in the message’s **More** menu, or from its right-click menu. The confirmation shows the destination address, current Bin window and message cap, and when the stop record expires. After expiry, new arrivals follow the domain’s policy for unknown addresses. For catch-all mail, the action works even if you never created the recipient as a disposable address. Seamless protects the main intake address, such as `catchall@mydomain.com`, from being stopped.

**Settings → Accounts → Disposable addresses** lists stop records and provides **Start**, **Stop receiving**, and bulk controls. An address with an expiry is stopped automatically when its expiry arrives. When a domain holds unknown mail outside the Inbox, use **Unknown addresses** to create the address and open the held mail, or choose **Block** to discard future mail to it immediately.

## The one-week rule and Keep
Every message that arrives on an active disposable address is **deleted after 7 days** (change it in Settings → Accounts → Disposable addresses, 1–90 days): the daily
sweep moves it to the Bin, and the Bin empties as usual. The message shows **Deleted in 3 days** with a **Keep** button, in the reading pane and in the
list row; right-click → **Keep** works too. **Keep** protects that one message for good. **Keep all from this address** (reading pane, or the table) keeps everything
already received and everything that arrives later. This rule is not affected by *Dry run* in the Trash settings. There is no digest or reminder
email about expiring mail — only the countdown on the message.

## When a stopped address is forgotten

Go to **Settings → Accounts → Disposable addresses → Keep stopped addresses for**. Choose **3 months** (91 days), **6 months** (183 days),
**1 year** (365 days), **2 years** (730 days, the default), **3 years** (1,095 days), or **Never**.

Seamless measures the period from the day you stopped each address. The background cleanup removes eligible records individually.
Your choice also applies to addresses you have already stopped. For example, changing from 2 years to 3 months makes any
stop record at least 91 days old eligible at the next cleanup. Previously saved retention periods stay selected until you
change them.

For as long as the stop record exists, Seamless remembers to keep new mail out of your Inbox. After the record expires,
the next message to that address follows the domain's **Mail to an address you have not created** setting:

| Domain policy | What happens to new mail after the stop record expires |
| --- | --- |
| Keep out of sight for a week | Seamless holds it under **Unknown addresses**, where you can create or block the address. |
| Deliver to the Inbox | The message can appear in your Inbox again. |
| Drop it | Seamless drops the message. |

Choose **Never** if you want this setting to keep every stopped address until you start it again. These options apply to
addresses marked **Stopped**. The separate **Block** action under **Unknown addresses** follows its own rules.

### Example using 123@mydomain.com

1. You open an email sent to `123@mydomain.com`, choose **Permanently stop receiving emails at this address**, and confirm. Existing Inbox messages stay where they are. New messages to that address go
   straight to the **Bin**, marked read, with no Inbox entry or notification.
2. Suppose the 100th message arrives on day 4. It can enter the Bin, and later arrivals are dropped. If only 20 messages
   arrive in the first 15 days, the 15-day limit ends the Bin window instead. Emptying the Bin does not reset the count.
3. With **Keep stopped addresses for → 2 years**, Seamless keeps dropping new mail after that window until the stop record
   reaches 730 days and the background cleanup removes it. Mail that already entered the Bin follows your normal Bin retention
   schedule. It can disappear much earlier than the stop record.
4. After cleanup, suppose your catch-all is set to **Deliver to the Inbox** for unknown addresses. The next email to
   `123@mydomain.com` can appear in your Inbox again. If your policy is **Keep out of sight for a week**, look under
   **Unknown addresses** instead. Use **Never** if you want the stop record to stay indefinitely.

With **Safe delete** on, Seamless clears the provider copy after it verifies saved mail or applies a rule that intentionally discards the message. The Bin window and the stop-record period still apply in Seamless.

## Leak alerts
The first sender's domain is remembered as the one you signed up with. When mail arrives from a **different** company's domain you get
a "may have been leaked" notification, once per domain. The table shows ⚠ next to such addresses. Leak alerts only read incoming mail, so they are unaffected by Stop.

## Replying

See [Sending from a catch-all alias](01-getting-started.md#sending-from-a-catch-all-alias) for a worked setup and screenshots of the From picker.

For a stable address such as `admin@mydomain.com` or `services@mydomain.com`, configure it as a sending alias in your provider’s control panel, then add it to **Aliases** when you edit the mailbox in **Settings → Accounts**. A separate provider mailbox is useful if you need separate storage or credentials. A provider-authorised alias works for sending and receiving through the same mailbox credentials.

For ordinary catch-all mail, Seamless selects the configured identity that matches the delivered-to address when you reply. You can choose a different sender from **From** in a reply, forward, or new message. When a message is attached to a managed disposable address, Seamless defaults to a different sending identity and shows a notice. An address appears in **From** only when it is configured for sending.
Stop, Start, Keep and Block are written to the [audit log](22-audit-log.md).

## Unknown addresses
See *Mail to an address you have not created* above. The policy used to be settable only through the API (`PUT /api/push-inboxes/<token>`); it now has a screen, and `reject` is shown as *Drop it*.
