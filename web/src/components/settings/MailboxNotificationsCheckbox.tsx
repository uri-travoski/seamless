import { useState } from 'react';
import { api } from '../../api/client.ts';
import { toast } from '../../toast.ts';

export default function MailboxNotificationsCheckbox({ accountId, accountName, checked, onSaved }: {
  accountId: number;
  accountName: string;
  checked: boolean;
  onSaved: (checked: boolean) => void;
}) {
  const [pending, setPending] = useState<boolean>();
  const save = async (showNotifications: boolean) => {
    setPending(showNotifications);
    try {
      const result = await api.put<{ showNotifications: boolean }>(`/api/accounts/${accountId}/notifications`, { showNotifications });
      onSaved(result.showNotifications);
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not save mailbox notifications', 'error');
    } finally {
      setPending(undefined);
    }
  };

  return (
    <label className="checkbox-line">
      <input type="checkbox" aria-label={`Show notifications for ${accountName}`} checked={pending ?? checked}
        disabled={pending !== undefined} onChange={(e) => void save(e.target.checked)} />
      Show notifications
    </label>
  );
}
