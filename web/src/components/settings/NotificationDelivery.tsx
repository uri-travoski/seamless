import { useEffect, useState } from 'react';
import type { ApiNotificationPref } from '@seamless/shared';
import { api } from '../../api/client.ts';
import { useSession } from '../../state/session.ts';

interface Mailbox { id: number; name: string; email: string; enabled: boolean; showNotifications?: boolean }
interface MobileAccount extends Pick<Mailbox, 'id' | 'name' | 'email' | 'enabled'> {
  muted: boolean;
  defaultEnabled: boolean;
  mailboxDisabled?: boolean;
}
interface Delivery {
  mailboxes: Mailbox[] | null;
  mobile: MobileAccount[] | null;
  push: boolean | null;
  devices: { notifyMail: boolean }[] | null;
  browser: string;
}

async function browserDelivery() {
  if (typeof Notification === 'undefined' || !('serviceWorker' in navigator) || !('PushManager' in window)) return 'Push is unavailable in this browser or connection.';
  if (Notification.permission === 'denied') return 'Notification permission is blocked in this browser.';
  if (Notification.permission !== 'granted') return 'This browser has not granted notification permission.';
  const registration = await navigator.serviceWorker.getRegistration();
  return await registration?.pushManager.getSubscription()
    ? 'This browser has a push subscription.'
    : 'This browser has no push subscription.';
}

export default function NotificationDelivery({ prefs, mutedAccountIds, quiet }: {
  prefs: ApiNotificationPref[];
  mutedAccountIds: number[];
  quiet: { enabled: boolean; from: string; to: string; tz: string };
}) {
  const admin = useSession((s) => s.user?.role === 'admin');
  const viewing = useSession((s) => s.mode === 'viewing');
  const [status, setStatus] = useState<Delivery | null>(null);
  const [check, setCheck] = useState(0);
  // Refresh the effective Android mailbox state after the user changes a mute.
  const mutesKey = mutedAccountIds.join(',');
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const [mailboxes, mobile, push, devices, browser] = await Promise.all([
        api.get<Mailbox[]>('/api/accounts').catch(() => null),
        api.get<{ accounts: MobileAccount[] }>('/api/mobile/notification-accounts').then((r) => r.accounts).catch(() => null),
        api.get<{ pushEnabled: boolean }>('/api/mobile/config').then((r) => r.pushEnabled).catch(() => null),
        api.get<{ notifyMail: boolean }[]>('/api/mobile/device').catch(() => null),
        browserDelivery().catch(() => 'Could not check the browser subscription.'),
      ]);
      if (!cancelled) setStatus({
        mailboxes: Array.isArray(mailboxes) ? mailboxes : null, mobile: Array.isArray(mobile) ? mobile : null,
        push: typeof push === 'boolean' ? push : null, devices: Array.isArray(devices) ? devices : null, browser,
      });
    };
    void load();
    return () => { cancelled = true; };
  }, [check, mutesKey]);

  const newMail = prefs.find((entry) => entry.type === 'mail.received' && entry.push);
  const inAppMail = prefs.find((entry) => entry.type === 'mail.received' && entry.inApp);
  const accountLink = viewing ? 'IMAP backup' : 'Accounts';
  const accounts = new Map<number, Mailbox>(status?.mobile?.map((m) => [m.id, m]));
  for (const account of status?.mailboxes ?? []) accounts.set(account.id, account);

  function availability(account: Mailbox, mobile?: MobileAccount) {
    if (account.showNotifications === false || mobile?.mailboxDisabled) return 'Off in mailbox settings';
    if (mutedAccountIds.includes(account.id)) return 'Muted in your notification preferences';
    if (status?.mailboxes?.some((m) => m.id === account.id && !m.enabled)) return 'Mailbox paused';
    return null;
  }

  return (
    <section className="settings-card notification-delivery">
      <h3 id="notification-delivery" tabIndex={-1}>Notification delivery</h3>
      <p className="settings-desc">Check new-mail settings by mailbox. Android permissions and device settings can also affect delivery.</p>
      <p><strong>Browser:</strong> {status?.browser ?? 'Checking…'} <a href="/settings/general#browser-push">Browser push settings</a></p>
      <p><strong>Android:</strong> {status?.push === true ? 'Push configured on this server.'
        : status?.push === false ? 'Server push is off. The app checks periodically when Android allows background work.' : 'Server delivery mode unavailable.'}
        {status?.push === true && status.devices && status.devices.length === 0 && ' No Android push registrations for your sign-in.'}
        {status?.push === true && !!status.devices?.length && !status.devices.some((d) => d.notifyMail) && ' New-mail alerts are off on your registered Android devices.'}
        {' '}{admin && !viewing ? <a href="/settings/integrations#mobile-push">Mobile push and test</a> : <a href="/help/33-android-app">Android troubleshooting</a>}</p>
      {quiet.enabled && <p>Quiet hours suppress push between {quiet.from} and {quiet.to} ({quiet.tz.replaceAll('_', ' ')}). VIPs can be configured to bypass them.</p>}
      {status && accounts.size > 0 && <div className="table-scroll"><table className="settings-table">
        <thead><tr><th>Mailbox</th><th>In-app</th><th>Browser push</th><th>Android mailbox setting</th></tr></thead>
        <tbody>{[...accounts.values()].map((account) => {
          const mobile = status.mobile?.find((m) => m.id === account.id);
          const reason = availability(account, mobile);
          const android = !mobile ? 'Unavailable'
            : mobile.enabled ? 'Allowed by mailbox setting'
            : mobile.muted ? 'Mailbox muted'
            : mobile.defaultEnabled ? 'Off for Android' : 'Off for Android (category default is off)';
          return <tr key={account.id}>
            <th scope="row">{account.name || account.email}</th>
            <td>{reason ?? (inAppMail ? 'New mail enabled' : 'New-mail alerts off')}</td>
            <td>{reason ?? (newMail ? 'New mail enabled' : 'New-mail push off')}</td>
            <td>{reason ?? android}</td>
          </tr>;
        })}</tbody>
      </table></div>}
      {status && accounts.size === 0 && <p className="dim">{status.mailboxes || status.mobile ? 'No mailboxes available.' : 'Could not read mailbox delivery settings.'}</p>}
      <div className="settings-actions">
        <a href="/settings/mailboxes">{accountLink} · Show notifications</a>
        <button className="btn small" onClick={() => { setStatus(null); setCheck((n) => n + 1); }}>Refresh delivery status</button>
      </div>
    </section>
  );
}
