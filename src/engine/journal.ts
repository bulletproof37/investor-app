import type { Book, Entry } from './ledger';
import type { Prices } from './risk';
import type { Setup } from './types';

export type Status = 'geplant' | 'offen' | 'abgeschlossen' | 'gestrichen';
/** Nur Prozent, R und Tage. Kurse und Stopp-Abstand fehlen bewusst: Zusammen mit R nach Gebühren verrieten sie die Stückzahl. */
export interface Trade { id: string; name: string; setup: Setup | null; status: Status; opened: string | null; closed: string | null; /** Anteil, nach Gebühren wenn abgeschlossen, sonst Kurs seit Einstieg */ result: number | null; r: number | null; steps: { date: string; text: string }[] }
export interface Remark { id: string; date: string; name: string; text: string; voided: boolean }
export interface SetupStats { setup: Setup | null; count: number; wins: number; mean: number }
export interface Journal { trades: Trade[]; holdings: Trade[]; stats: SetupStats[]; rejects: Remark[]; violations: Remark[]; notes: Remark[] }

export const voidedIds = (l: Entry[]) => new Set(l.flatMap(e => (e.type === 'void' ? [e.ref] : [])));
const late = (a: { date: string }, b: { date: string }) => b.date.localeCompare(a.date);

/** Wird immer aus dem Protokoll berechnet. R kommt aus readLedger, damit es nur eine Rechnung gibt. */
export function readJournal(ledger: Entry[], book: Book, prices: Prices): Journal {
  const gone = voidedIds(ledger), live = ledger.filter(e => !gone.has(e.id));
  const trade = (id: string, name: string, setup: Setup | null): Trade => {
    const own = live.filter(e => 'trade' in e && e.trade === id), open = [...book.positions, ...book.holdings].find(p => p.id === id);
    const buys = own.flatMap(e => (e.type === 'buy' ? [e] : [])), sells = own.flatMap(e => (e.type === 'sell' ? [e] : [])), start = own.flatMap(e => (e.type === 'holding' ? [e] : []));
    const status: Status = open ? 'offen' : buys.length || start.length ? 'abgeschlossen' : book.planned.some(p => p.id === id) ? 'geplant' : 'gestrichen';
    const rs = book.closed.filter(c => c.id === id).map(c => c.r), cost = [...buys, ...start].reduce((a, e) => a + e.qty * e.price, 0);
    const back = sells.reduce((a, e) => a + e.qty * e.price, 0), fees = [...buys, ...sells].reduce((a, e) => a + e.fee, 0);
    const step: Partial<Record<Entry['type'], string>> = { plan: 'geplant', plan_cancel: 'Plan gestrichen', buy: 'gekauft', stop: 'Stopp nachgezogen', stop_confirmed: 'Stop-Order bestätigt', holding: 'als Bestand eingetragen' };
    const last = status === 'abgeschlossen' ? sells[sells.length - 1] : null;
    return {
      id, name, setup, status, opened: buys[0]?.date ?? null, closed: last?.date ?? null,
      result: last ? (back - cost - fees) / cost : open && prices[name] > 0 ? prices[name] / open.entry - 1 : null,
      r: status === 'abgeschlossen' && rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : null,
      steps: own.map(e => ({ date: e.date, text: e.type === 'sell' ? (e === last ? 'verkauft' : 'Teil verkauft') : step[e.type]! })),
    };
  };
  const newest = (a: Trade, b: Trade) => (b.closed ?? b.opened ?? b.steps[0].date).localeCompare(a.closed ?? a.opened ?? a.steps[0].date);
  const trades = live.flatMap(e => (e.type === 'plan' ? [trade(e.trade, e.name, e.setup)] : [])).sort(newest);
  const done = trades.filter(t => t.r !== null), stat = (setup: Setup | null, l: Trade[]): SetupStats => ({ setup, count: l.length, wins: l.filter(t => t.r! > 0).length, mean: l.reduce((a, t) => a + t.r!, 0) / l.length });
  const remarks = (type: 'reject' | 'violation' | 'note', all = false): Remark[] => ledger.flatMap(e => (e.type === type && (all || !gone.has(e.id)) ? [{ id: e.id, date: e.date, name: e.name, text: e.text, voided: gone.has(e.id) }] : [])).reverse().sort(late);
  return {
    trades, holdings: live.flatMap(e => (e.type === 'holding' ? [trade(e.trade, e.name, null)] : [])),
    stats: done.length ? [stat(null, done), ...(['pullback', 'breakout', 'sector_etf'] as const).map(s => stat(s, done.filter(t => t.setup === s))).filter(s => s.count)] : [],
    // Aufgehobene Verstöße bleiben sichtbar, sonst ließe sich das Journal schönen
    rejects: remarks('reject'), violations: remarks('violation', true), notes: remarks('note'),
  };
}
