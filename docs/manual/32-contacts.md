# Contacts

Seamless keeps a directory of contacts you add or choose to keep, plus an automatic recipient history for autocomplete. The kept directory can sync to your phone over CardDAV. Open **Menu > Contacts** in the upper-right corner of Seamless or Seamless Viewer. The same address book is available from **Settings > Contacts**.

## My Contacts and Collected Contacts

Use the **Source** filter to switch between the two lists or see **All contacts**.

- **My Contacts** contains people you add, import, edit or explicitly keep. Active entries can sync to your phone through CardDAV.
- **Collected Contacts** contains recipients saved from your sent mail, including replies. Choose **Keep contact** to move someone into My Contacts.

### Trusted badge

Either list can show **✓ Trusted**. Open the contact’s **More actions** menu and choose **Mark as trusted**. You can choose **Remove trust** until you reach three recorded sends. At three sends the badge appears automatically. Replies count, and receiving mail alone does not earn the badge.

The badge leaves the contact in its current list and does not change spam filtering or verify the sender’s identity. Keep any collected contacts you want to retain before deleting the collected list.

## How autocomplete works

Start typing in **To / Cc / Bcc** and Seamless suggests people as you type:

- It matches **any word of the name**, the **email address**, the **organisation** ("plumb" finds Maria at Swan Plumbing), or a **phone number** with at least four digits.
- People you write to often and recently come first.
- Each suggestion shows a small initial, the name, the email and the organisation.
- Type a name and press **Tab, Enter or comma** to take the highlighted person.
- **Paste** a list such as `Jane Doe <jane@x.com>, "Smith, Bob" <bob@y.com>, ann@z.com` and it is split into one chip per person.
- Type or pick a **group name** and it expands into everyone in that group (see below).
- Recipients in **Collected Contacts** appear in autocomplete while auto-save is on. The Contacts page opens on **My Contacts**. Switch the source filter to **Collected Contacts** to inspect recipient history.
- **Typo guard:** if you type an address you have never used and the name matches someone you already know with a different address — or the address is one or two letters away from a known one — the chip turns amber with a `!`. Hover it to see who you probably meant.

## Auto-save after sending

Receiving a message, including a lead form submission, does not add the sender to your contacts. You can still open the message to inspect the sender and use **Add to contacts** when you want a full entry.

After sending, Seamless keeps the email address and available name for eligible To, Cc and Bcc recipients. When it has a phone number on a lead for that exact address, or can identify a single clearly labelled number in a previous message's signature, it saves the number too. A missing or ambiguous number is left blank.

For example, when Jane first writes to you, her message appears in your inbox. Reply to `jane@example.com` and she can appear as a suggestion the next time you compose. To add her to **My Contacts** and sync her over CardDAV, choose **Keep contact**. The **Saved for autocomplete** notification offers **Undo** if you want to remove the new suggestion and prevent it from being re-added automatically.

Never saved automatically: `no-reply` / `do-not-reply` addresses, your own addresses and aliases, and senders of mailing-list or bulk mail. Automatic capture from mail runs in Seamless. Viewer can manage contacts locally and display contacts imported from archives.

Mail you send from another app (your phone, Thunderbird) is picked up within ten minutes by a background check.

### Turning it off

In **Contacts > Auto-save settings**, turn off **Save recipients for autocomplete after I send mail**. Off means *no new contacts are created* — the ones you already have stay. The sub-option **Include the original sender when I reply to them** controls only the reply case (on by default). To clean up, use **Delete all collected contacts** (it asks first; contacts you added, edited or kept with **Keep** are not touched).

## Managing contacts

- **Add contact** to save a name, organisation, email addresses, phone numbers, groups and notes. Choose a mailbox in the editor. Saving from a message uses its mailbox. Automatic saves use the sending mailbox or the mailbox where Seamless found the interaction.
- **Search** by name, email, phone, organisation or group. Combine the **Mailbox**, **Status**, **Source** and **Group** filters. Sort by name, most used or most recent interaction. Inactive contacts are hidden from autocomplete and CardDAV.
- The **Mailbox** column shows each contact’s current assignment. Older contacts with no recorded mailbox appear as **Unassigned**. You can assign them from the editor or the selection toolbar.
- Select one or more contacts and choose **Move to mailbox**. The move updates the contact’s assignment while retaining its addresses, groups, notes and activity. Each email belongs to one contact in your address book, even when you write to that address from several mailboxes.
- Select contacts to change their status, keep automatically saved entries, change group membership, delete, or export. **Keep contacts** turns collected entries into manually kept contacts.
- **Find duplicates** suggests pairs that share an email address or name. You can also select two contacts and choose **Merge selected**. Pick the contact to keep. Its mailbox takes priority, and the merge combines email addresses, phone numbers, notes, groups and interaction counts.
- Click a name to open its details, then choose **Edit contact** to make changes. The detail view also shows recent conversations and links to search mail to or from the contact. Use the row’s three-dot menu to keep, activate, deactivate or delete an individual contact. In the message reader, use **Message details** to add or keep the sender or open a recipient’s contact card.
- In Seamless, **Rebuild from mail** scans sent mail. It can associate unassigned contacts with a mailbox when it finds an interaction.

## Editing a contact

The editor opens on the right so the contact list stays in view. You can edit the mailbox, email addresses, phone numbers and groups, and enter a postal address or choose **Add field** for a website, job title, billing address, birthday, tax ID or custom field. The phone country selector starts at **Australia (+61)** for a new number. Choose its country and enter the number in local format. Seamless stores new and edited numbers in international format.

Use the amber **Personal note** card to edit the contact’s private note. **Interaction history** shows recent mail to and from that contact’s addresses. Open a message from the timeline or choose **View all** to search the address book contact’s mail. Select **Save changes** to save edits to the contact.

## Groups

Create groups under **Contacts > Manage groups**, then add people to them from the contact editor or by selecting several contacts. In **To**, type the group's name: it expands into all its members (hidden contacts are skipped). Groups sync to phones as vCard *categories*.

## Import and export

**Export results** downloads the contacts matched by your search and filters. Select rows to export just those contacts. Available formats include:

| Format | For |
|---|---|
| vCard 3.0 (.vcf) | Apple Contacts, Android, Outlook, Thunderbird |
| Google Contacts CSV | Gmail / Google Contacts |
| Outlook CSV | Outlook (up to three emails per person) |
| Generic CSV | spreadsheets: name, emails, phones, organisation, notes, groups |
| JSON | scripts and backups |

**Import** accepts .vcf (several people per file; vCard 2.1, 3.0 and 4.0; photos are ignored), Google CSV, Outlook CSV, Apple/Thunderbird CSV any other CSV, and Seamless JSON exports. Choose the mailbox for the new contacts before selecting the file. Existing contacts retain their mailbox when an import updates their details. UTF-8 and UTF-16 files, comma or semicolon separated, are detected. You always see a **preview** first: how many are new, how many already exist, how many are invalid, which groups will be created, and for CSV a **column mapping** you can change. Choose what happens to people you already have (same email):

- **Skip** them,
- **Merge** into the existing contact (adds emails, phones and groups, fills empty fields), or
- **Only fill empty fields**.

Groups, labels or categories in the file become Seamless groups. After importing you get a report, and the rows that were skipped can be downloaded as a CSV. A bad row never stops the rest of the file.

### Moving to Seamless

- **From Gmail / Google Contacts:** contacts.google.com → Export → *Google CSV* (or vCard) → import the file here.
- **From Outlook:** File → Open & Export → Import/Export → Export to a file → Comma Separated Values (or export contacts as vCard) → import it here.
- **From an iPhone / iCloud:** icloud.com/contacts → select all → Export vCard → import the .vcf.
- **From Android:** Contacts app → Settings → Export → .vcf file → import it here.
- **From Thunderbird:** Address Book → Tools → Export → CSV or vCard.

## On your phone

Add a CardDAV account (Settings > Devices explains how) and your kept contacts and their groups appear in your phone’s Contacts app. See [Devices & contacts](08-devices-contacts.md).

## Good to know

- Contacts are private to your login. In a shared mailbox the addressbook stays your own.
- Hidden contacts stay in Seamless but are left out of autocomplete and CardDAV.
- Contacts and groups are included in backups and in archives ([Backup and restore](11-backup-restore.md), [Viewing old mail](30-viewing-old-mail.md)).
