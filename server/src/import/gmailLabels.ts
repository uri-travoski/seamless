export const GMAIL_FOLDERS = [
  { role: 'trash', names: ['trash', 'deleted', 'bin'] },
  { role: 'junk', names: ['spam', 'junk'] },
  { role: 'scheduled', names: ['scheduled'] },
  { role: 'drafts', names: ['draft', 'drafts'] },
  { role: 'inbox', names: ['inbox'] },
  { role: 'sent', names: ['sent'] },
  { role: 'archive', names: ['archive', 'archived'] },
] as const;

export const GMAIL_HIDDEN_LABELS = new Set([
  ...GMAIL_FOLDERS.flatMap(({ names }) => [...names]),
  'unread', 'opened', 'starred', 'important',
  'category personal', 'category promotion', 'category promotions',
  'category purchase', 'category purchases', 'category update', 'category updates',
]);

export function gmailFolderRoles(labels: Set<string>): string[] {
  const roles: string[] = GMAIL_FOLDERS.filter(({ names }) => names.some((name) => labels.has(name))).map(({ role }) => role);
  // An unread archived message also belongs in Inbox. Keep special-purpose folders separate.
  if (labels.has('unread') && roles.every((role) => role === 'archive')) return [...roles, 'inbox'];
  return roles;
}
