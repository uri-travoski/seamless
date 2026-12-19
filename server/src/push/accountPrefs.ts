import { accessibleAccountIds } from '../auth/access.ts';
import { q } from '../db.ts';

export interface MobileNotificationAccount {
  id: number;
  name: string;
  email: string;
  enabled: boolean;
  defaultEnabled: boolean;
  muted: boolean;
  mailboxDisabled: boolean;
}

export async function mobileNotificationAccounts(userId: number, accountId?: number): Promise<MobileNotificationAccount[]> {
  const ids = accountId === undefined ? (await accessibleAccountIds(userId)).map(({ id }) => id) : [accountId];
  return q<MobileNotificationAccount>(`
    SELECT a.id, a.name, a.email, defaults.enabled AS "defaultEnabled",
           (NOT a.show_notifications OR mute.account_id IS NOT NULL) AS muted,
           NOT a.show_notifications AS "mailboxDisabled",
           (a.show_notifications AND mute.account_id IS NULL AND COALESCE(pref.enabled, defaults.enabled)) AS enabled
    FROM accounts a
    CROSS JOIN LATERAL (SELECT NOT EXISTS (
      SELECT 1 FROM mailbox_category_members member
      JOIN mailbox_categories category ON category.id = member.category_id
      WHERE member.account_id = a.id AND category.user_id = a.user_id AND category.key IN ('monitor', 'disposable')
    ) AS enabled) defaults
    LEFT JOIN notification_mutes mute ON mute.user_id = ? AND mute.account_id = a.id
    LEFT JOIN mobile_notification_accounts pref ON pref.user_id = ? AND pref.account_id = a.id
    WHERE a.id = ANY(?::int[]) AND a.enabled
    ORDER BY lower(COALESCE(NULLIF(a.name, ''), a.email)), lower(a.email), a.id
  `, [userId, userId, ids]);
}
