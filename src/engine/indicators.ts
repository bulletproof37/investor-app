import type { Bar } from './types';

/** Einfacher Durchschnitt der letzten n Werte bis einschließlich Index `end`. */
export function sma(x: number[], n: number, end = x.length - 1): number {
  if (end + 1 < n || end >= x.length) return NaN;
  let s = 0;
  for (let i = end - n + 1; i <= end; i++) s += x[i];
  return s / n;
}

export function ema(x: number[], n: number): number[] {
  const k = 2 / (n + 1), out: number[] = [];
  x.forEach((v, i) => out.push(i < n - 1 ? NaN : i === n - 1 ? sma(x, n, i) : v * k + out[i - 1] * (1 - k)));
  return out;
}

export function atr(b: Bar[], n = 14): number {
  if (b.length < n + 1) return NaN;
  const tr = b.slice(1).map((x, i) => Math.max(x.high - x.low, Math.abs(x.high - b[i].close), Math.abs(x.low - b[i].close)));
  let a = sma(tr, n, n - 1);
  for (let i = n; i < tr.length; i++) a = (a * (n - 1) + tr[i]) / n;
  return a;
}

/** Zwischentiefs. Eines zählt erst, wenn die `d` Tage danach bekannt sind: kein Blick in die Zukunft. */
export function swingLows(b: Bar[], d: number): number[] {
  const out: number[] = [];
  for (let i = d; i + d < b.length; i++) {
    let low = true;
    for (let k = 1; k <= d; k++) if (b[i - k].low <= b[i].low || b[i + k].low <= b[i].low) { low = false; break; }
    if (low) out.push(i);
  }
  return out;
}

/** Vorsprung vor dem Index in Prozentpunkten über `days` Handelstage, dividendenbereinigt, an gemeinsamen Tagen. */
export function relativeStrength(b: Bar[], index: Bar[], days: number): number {
  const m = new Map(index.map(x => [x.date, x.adjClose]));
  const both = b.filter(x => m.has(x.date));
  if (both.length <= days) return NaN;
  const z = both[both.length - 1], a = both[both.length - 1 - days];
  return (z.adjClose / a.adjClose - m.get(z.date)! / m.get(a.date)!) * 100;
}

export function distanceToHigh(b: Bar[], days = 252): number {
  return b[b.length - 1].close / Math.max(...b.slice(-days).map(x => x.high)) - 1;
}

export function correlation(a: Bar[], b: Bar[], days: number): number {
  const m = new Map(b.map(x => [x.date, x.adjClose]));
  const both = a.filter(x => m.has(x.date)).slice(-days - 1);
  if (both.length < days + 1) return NaN;
  const ra: number[] = [], rb: number[] = [];
  for (let i = 1; i < both.length; i++) {
    ra.push(both[i].adjClose / both[i - 1].adjClose - 1);
    rb.push(m.get(both[i].date)! / m.get(both[i - 1].date)! - 1);
  }
  const ma = sma(ra, ra.length), mb = sma(rb, rb.length);
  let ab = 0, aa = 0, bb = 0;
  ra.forEach((v, i) => { ab += (v - ma) * (rb[i] - mb); aa += (v - ma) ** 2; bb += (rb[i] - mb) ** 2; });
  return aa && bb ? ab / Math.sqrt(aa * bb) : NaN;
}

/** Kerzen in Euro, mit dem Wechselkurs (Fremdwährung je Euro) des jeweiligen Tages. */
export function toEuro(b: Bar[], fx: Bar[]): Bar[] {
  let k = 0;
  return b.flatMap(x => {
    while (k + 1 < fx.length && fx[k + 1].date <= x.date) k++;
    if (!fx.length || fx[k].date > x.date) return [];
    const f = fx[k].close;
    return [{ ...x, open: x.open / f, high: x.high / f, low: x.low / f, close: x.close / f, adjClose: x.adjClose / f }];
  });
}
