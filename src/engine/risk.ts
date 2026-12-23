import type { Book } from './ledger';
import type { Planned, Position, Rules } from './types';

/** Offenes Risiko ab Einstieg plus Verkaufsgebühr. Geplante Trades zählen mit beiden Gebühren mit. */
export function openRisk(pos: Position[], planned: Planned[], r: Rules): number {
  const f = r.fees.per_order;
  return pos.reduce((a, p) => a + Math.max(0, p.entry - p.stop) * p.qty + f, 0)
    + planned.reduce((a, p) => a + (p.limit - p.stop) * p.qty + 2 * f, 0);
}

export type Prices = Record<string, number>;
/** Alles, was im Depot liegt. Langfristiger Bestand hat Stopp 0, der also nie auslöst. */
export type Asset = Pick<Position, 'id' | 'name' | 'cluster' | 'qty' | 'stop'>;
export const assets = (b: Book): Asset[] => [...b.positions, ...b.holdings.map(h => ({ ...h, stop: 0 }))];
export const depotValue = (b: Book, prices: Prices) => b.cash + marketValue(assets(b), prices);
const px = (p: Asset, prices: Prices) => {
  const v = prices[p.name];
  if (!(v > 0)) throw new Error(`Kein gültiger Kurs für ${p.name}`);
  return v;
};
export const marketValue = (pos: Asset[], prices: Prices) => pos.reduce((a, p) => a + p.qty * px(p, prices), 0);
/** Was vom heutigen Wert verloren ginge, wenn alle genau am Stopp verkauft würden. */
export const giveBack = (pos: Position[], prices: Prices) => pos.reduce((a, p) => a + Math.max(0, px(p, prices) - p.stop) * p.qty, 0);

export function clusters(pos: Asset[], planned: Planned[], prices: Prices): Record<string, number> {
  const g: Record<string, number> = {};
  pos.forEach(p => { g[p.cluster] = (g[p.cluster] ?? 0) + p.qty * px(p, prices); });
  planned.forEach(p => { g[p.cluster] = (g[p.cluster] ?? 0) + p.qty * p.limit; });
  return g;
}

/** Kurssturz über Nacht (drop 0..1), optional nur für ein Thema. Verkauf erst zum gefallenen Kurs. */
export function crash(pos: Asset[], prices: Prices, drop: number, cluster = '') {
  return pos.map(p => {
    const d = !cluster || p.cluster === cluster ? drop : 0, now = px(p, prices);
    return { id: p.id, drop: d, loss: now * d * p.qty, stopped: now * (1 - d) <= p.stop };
  });
}
