import type { Planned, Position, Rules, Setup } from './types';

type Base = { id: string; date: string };
export type Entry = Base & (
  | { type: 'deposit' | 'cash_adjust'; amount: number }
  | { type: 'plan'; trade: string; name: string; cluster: string; setup: Setup; qty: number; limit: number; stop: number }
  | { type: 'plan_cancel'; trade: string }
  | { type: 'buy'; trade: string; qty: number; price: number; fee: number }
  | { type: 'sell'; trade: string; qty: number; price: number; fee: number }
  | { type: 'stop'; trade: string; stop: number }
  | { type: 'stop_confirmed'; trade: string }
  | { type: 'split'; name: string; ratio: number }
  | { type: 'reject' | 'violation' | 'note'; name: string; text: string }
  | { type: 'void'; ref: string }
);
export interface Closed { id: string; name: string; setup: Setup; r: number; closedAt: string }
export interface Book { cash: number; positions: Position[]; planned: Planned[]; closed: Closed[] }

/** Ursprüngliches Risiko inklusive beider Gebühren: ein Verkauf genau am Stopp ergibt damit −1 R. */
const initialRisk = (p: Position, fee: number) => (p.entry - p.initialStop) * p.initialQty + 2 * fee;

/** Berechnet Cash und Bestand ausschließlich aus den angehängten Einträgen. */
export function readLedger(entries: Entry[], r: Rules): Book {
  const voided = new Set(entries.flatMap(e => (e.type === 'void' ? [e.ref] : [])));
  const seen = new Set<string>(), pos = new Map<string, Position>(), plan = new Map<string, Planned>(), closed: Closed[] = [];
  let cash = 0;
  const need = (id: string) => { const p = pos.get(id); if (!p) throw new Error(`Ledger: keine offene Position ${id}`); return p; };
  for (const e of entries) {
    if (seen.has(e.id)) throw new Error(`Ledger: doppelte ID ${e.id}`);
    seen.add(e.id);
    if (voided.has(e.id)) continue;
    switch (e.type) {
      case 'deposit': case 'cash_adjust': cash += e.amount; break;
      case 'plan': plan.set(e.trade, { id: e.trade, name: e.name, cluster: e.cluster, setup: e.setup, qty: e.qty, limit: e.limit, stop: e.stop, date: e.date }); break;
      case 'plan_cancel': plan.delete(e.trade); break;
      case 'buy': {
        const p = plan.get(e.trade), o = pos.get(e.trade);
        if (!(e.qty > 0) || !(e.price > 0)) throw new Error('Ledger: ungültiger Kauf');
        cash -= e.qty * e.price + e.fee;
        if (p) {
          // Teilausführung: der Rest bleibt geplant
          if (p.qty > e.qty) plan.set(p.id, { ...p, qty: p.qty - e.qty }); else plan.delete(p.id);
        }
        if (o) {
          const q = o.qty + e.qty;
          o.entry = (o.entry * o.qty + e.price * e.qty) / q; o.qty = q; o.initialQty += e.qty; o.fees += e.fee;
        } else {
          if (!p) throw new Error(`Ledger: Kauf ohne Plan ${e.trade}`);
          pos.set(e.trade, { id: e.trade, name: p.name, cluster: p.cluster, setup: p.setup, qty: e.qty, entry: e.price, initialStop: p.stop, initialQty: e.qty, stop: p.stop, stopSince: e.date, stopConfirmed: false, openedAt: e.date, fees: e.fee, realized: 0 });
        }
        break;
      }
      case 'sell': {
        const p = need(e.trade);
        if (!(e.qty > 0) || e.qty > p.qty) throw new Error('Ledger: Verkauf größer als Bestand');
        cash += e.qty * e.price - e.fee;
        p.realized += e.qty * (e.price - p.entry); p.fees += e.fee; p.qty -= e.qty;
        if (p.qty === 0) {
          closed.push({ id: p.id, name: p.name, setup: p.setup, r: (p.realized - p.fees) / initialRisk(p, r.fees.per_order), closedAt: e.date });
          pos.delete(p.id);
        }
        break;
      }
      case 'stop': {
        const p = need(e.trade);
        if (!(e.stop > p.stop)) throw new Error('Ledger: Stopp darf nur steigen');
        p.stop = e.stop; p.stopSince = e.date; p.stopConfirmed = false; break;
      }
      case 'stop_confirmed': need(e.trade).stopConfirmed = true; break;
      case 'split':
        if (!(e.ratio > 0)) throw new Error('Ledger: ungültiger Split');
        for (const p of pos.values()) if (p.name === e.name) {
          p.qty *= e.ratio; p.initialQty *= e.ratio; p.entry /= e.ratio; p.stop /= e.ratio; p.initialStop /= e.ratio;
        }
        break;
    }
  }
  return { cash, positions: [...pos.values()], planned: [...plan.values()], closed };
}
