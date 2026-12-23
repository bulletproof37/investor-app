import { ema } from './indicators';
import type { Bar, Position, Rules } from './types';

export type StopChange = { ok: true } | { ok: false; violation: boolean; reason: string };

/** Stopps steigen nur. Senken oder Entfernen (0, NaN) ist ein Regelverstoß, auch am Allzeithoch. */
export function checkStopChange(p: Position, next: number, price: number): StopChange {
  if (!Number.isFinite(next) || next <= 0) return { ok: false, violation: true, reason: 'Eine Position darf nie ohne Stopp sein.' };
  if (next < p.stop) return { ok: false, violation: true, reason: 'Stopps dürfen nur steigen.' };
  if (next === p.stop) return { ok: false, violation: false, reason: 'Der Stopp liegt bereits dort.' };
  if (next >= price) return { ok: false, violation: false, reason: 'Der Stopp muss unter dem aktuellen Kurs liegen.' };
  return { ok: true };
}

/** Nur Tage nach dem Setzen des Stopps zählen, sonst schlägt ein alter Tiefstkurs falschen Alarm. */
export const stopTouched = (p: Position, b: Bar[]) => b.find(x => x.date > p.stopSince && x.low <= p.stop) ?? null;

/** Gründe für einen Teilgewinn-Vorschlag. Leer heißt: kein Vorschlag. */
export function takeProfitReasons(p: Position, b: Bar[], r: Rules): string[] {
  const t = r.take_profit, held = b.filter(x => x.date >= p.openedAt), last = b[b.length - 1], out: string[] = [];
  if (!last || last.close <= p.entry || p.qty < 2) return out;
  if (held.length > t.days_without_high) {
    const top = held.reduce((m, x, i) => (x.high > held[m].high ? i : m), 0), days = held.length - 1 - top;
    if (days >= t.days_without_high) out.push(`Seit ${days} Handelstagen kein neues Hoch.`);
  }
  const win = held.slice(-t.rejection_days);
  if (win.length === t.rejection_days) {
    const res = Math.max(...win.map(x => x.high));
    const n = win.filter(x => x.high >= res * (1 - t.rejection_near) && x.close <= res * (1 - t.rejection_close)).length;
    if (n >= t.rejections) out.push(`${n}-mal am selben Widerstand abgewiesen.`);
  }
  const e = ema(b.map(x => x.close), 20), now = e[e.length - 1], then = e[e.length - 1 - t.ema_flat_days];
  if (Math.abs(now / then - 1) <= t.ema_flat && last.close < now) out.push('Schluss unter flacher 20-Tage-Linie.');
  return out;
}

/** 30 bis 50 % in ganzen Stücken, möglichst nah an einem Drittel; null, wenn das nicht aufgeht. */
export function partialQty(qty: number): number | null {
  let best: number | null = null;
  for (let q = Math.ceil(qty * 0.3 - 1e-9); q <= Math.floor(qty * 0.5 + 1e-9); q++)
    if (q >= 1 && (best === null || Math.abs(q / qty - 1 / 3) < Math.abs(best / qty - 1 / 3))) best = q;
  return best;
}
