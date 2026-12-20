import { useSession } from './state/session.ts';

export const formats = ['en-AU', 'en-GB', 'en-US', 'de-DE', 'fr-FR', 'es-ES', 'it-IT', 'pt-BR', 'ja-JP', 'zh-CN', 'hi-IN'];
export const zones = ['UTC', ...(Intl.supportedValuesOf?.('timeZone') ?? [])];
const device = Intl.DateTimeFormat().resolvedOptions();

export function displayZone(): string {
  const zone = useSession.getState().settings.displayZone;
  return zone && zones.includes(zone) ? zone : device.timeZone;
}

export function displayLocale(): string {
  const locale = useSession.getState().settings.displayLocale;
  return locale && formats.includes(locale) ? locale : device.locale;
}

let dayFormatter: Intl.DateTimeFormat | undefined;
let formattedZone: string | undefined;
export function dayKey(date: Date): string {
  const zone = displayZone();
  if (!dayFormatter || formattedZone !== zone) {
    dayFormatter = new Intl.DateTimeFormat('sv-SE', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' });
    formattedZone = zone;
  }
  return dayFormatter.format(date);
}
