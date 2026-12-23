import type { Rules } from './types';

export type Limit = 'Risiko je Trade' | 'Cash nach Reserve' | 'Maximale Positionsgröße' | 'Gesamtrisiko';
export interface SizeInput { depot: number; cash: number; openRisk: number; entry: number; stop: number; riskPct: number }
export interface Size { valid: boolean; qty: number; limit: Limit | null; cost: number; maxLoss: number; limits: Record<Limit, number> | null }

const NONE: Size = { valid: false, qty: 0, limit: null, cost: 0, maxLoss: 0, limits: null };

/** Kleinste der vier Grenzen, auf ganze Stücke abgerundet. Alle Beträge in Euro. */
export function positionSize(i: SizeInput, r: Rules): Size {
  const { depot, cash, openRisk, entry, stop } = i, fee = r.fees.per_order;
  if (![depot, cash, openRisk, entry, stop, i.riskPct].every(Number.isFinite) || !(stop > 0) || !(stop < entry) || !(depot > 0)) return NONE;
  const pct = Math.min(Math.max(i.riskPct, r.risk.per_trade_min), r.risk.per_trade_max), unit = entry - stop;
  const limits: Record<Limit, number> = {
    'Risiko je Trade': (depot * pct - 2 * fee) / unit,
    'Cash nach Reserve': (cash - depot * r.risk.cash_reserve - fee) / entry,
    'Maximale Positionsgröße': depot * r.risk.position_max / entry,
    'Gesamtrisiko': (depot * r.risk.total_max - openRisk - 2 * fee) / unit,
  };
  const [limit, max] = (Object.entries(limits) as [Limit, number][]).reduce((a, b) => (b[1] < a[1] ? b : a));
  const qty = Math.max(0, Math.floor(max + 1e-9));
  return { valid: true, qty, limit, cost: qty * entry, maxLoss: qty ? qty * unit + 2 * fee : 0, limits };
}
