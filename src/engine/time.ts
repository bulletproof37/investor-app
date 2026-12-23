/** Uhrzeit in Deutschland, zu der die US-Börse (9:30 New York) an diesem Tag öffnet. */
export function usOpenInBerlin(date: string): string {
  const part = (d: Date, tz: string) => new Intl.DateTimeFormat('de-DE', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
  for (const h of [13, 14]) {
    const d = new Date(`${date}T${h}:30:00Z`);
    if (part(d, 'America/New_York') === '09:30') return part(d, 'Europe/Berlin');
  }
  throw new Error('US-Öffnungszeit nicht bestimmbar');
}

/** Wochentage nach `from` bis einschließlich `to`. Feiertage fängt der Grenzwert in den Regeln ab. */
export function weekdaysBetween(from: string, to: string): number {
  let n = 0;
  for (const d = new Date(`${from}T00:00:00Z`), end = Date.parse(`${to}T00:00:00Z`); d.getTime() < end;) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (d.getUTCDay() % 6) n++;
  }
  return n;
}
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 864e5);
