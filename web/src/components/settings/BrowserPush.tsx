import { useState } from 'react';
import { api } from '../../api/client.ts';
import { toast } from '../../toast.ts';

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const b64 = (base64 + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(b64);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export default function BrowserPush() {
  const [pushState, setPushState] = useState<'idle' | 'busy' | 'on'>('idle');
  const enablePush = async () => {
    setPushState('busy');
    try {
      if (!('serviceWorker' in navigator) || !('PushManager' in window)) throw new Error('Push needs HTTPS and a supporting browser');
      const reg = (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.register('/sw.js'));
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') throw new Error('Notification permission denied');
      const { key } = await api.get<{ key: string }>('/api/push/key');
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(key) });
      await api.post('/api/push/subscribe', sub.toJSON());
      setPushState('on');
      toast('Push notifications enabled');
    } catch (e: any) {
      setPushState('idle');
      toast(e?.message ?? 'Could not enable push', 'error');
    }
  };

  return (
    <>
      <h3 id="browser-push" tabIndex={-1}>Push notifications</h3>
      <p className="settings-desc">Native notifications on this browser.</p>
      <button className="btn" disabled={pushState !== 'idle'} onClick={enablePush}>
        {pushState === 'on' ? '✓ Push enabled' : pushState === 'busy' ? 'Enabling…' : 'Enable push on this device'}
      </button>
    </>
  );
}
