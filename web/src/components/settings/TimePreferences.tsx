import { useSession } from '../../state/session.ts';
import { displayLocale, displayZone, formats, zones } from '../../displayTime.ts';

export default function TimePreferences() {
  const settings = useSession(s => s.settings);
  const save = useSession(s => s.saveSettings);
  const device = Intl.DateTimeFormat().resolvedOptions();
  const now = new Date();
  return (
    <section id="time-preferences" tabIndex={-1}>
      <h3>Message dates and times</h3>
      <div className="field-row">
        <label className="field">Time zone
          <select className="text-input" value={settings.displayZone ?? ''} onChange={e => save({ displayZone: e.target.value })}>
            <option value="">Device ({device.timeZone})</option>
            {zones.map(zone => <option key={zone} value={zone}>{zone.replaceAll('_', ' ')}</option>)}
          </select>
        </label>
        <label className="field">Date and time format
          <select className="text-input" value={settings.displayLocale ?? ''} onChange={e => save({ displayLocale: e.target.value })}>
            <option value="">Device ({device.locale})</option>
            {formats.map(locale => <option key={locale} value={locale}>{locale} · {now.toLocaleDateString(locale, { timeZone: displayZone() })}</option>)}
          </select>
        </label>
      </div>
      <p className="settings-desc">Example · {now.toLocaleString(displayLocale(), { timeZone: displayZone(), dateStyle: 'long', timeStyle: 'short' })}</p>
    </section>
  );
}
