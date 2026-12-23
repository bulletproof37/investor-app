import { describe, expect, it } from 'vitest';
import { book as booking, bookings } from '../src/bookings';
import { confirmValue, parseUniverse } from '../src/engine/config';
import { evaluate } from '../src/engine/evaluate';
import { formatLedger, parseLedger, readLedger, type Entry } from '../src/engine/ledger';
import { assets, clusters, depotValue, openRisk } from '../src/engine/risk';
import type { Quote } from '../src/market';
import { toEuro } from '../src/engine/indicators';
import { native, realWorld, type Data, depotDay, lastPrice } from '../src/world';
import { bars, rules } from './helpers';

const L: Entry[] = [
  { id: 'c', date: '2025-01-02', type: 'deposit', amount: 1000 },
  { id: 'h', date: '2025-01-02', type: 'holding', trade: 'h', name: 'Alt', cluster: 'Konsum', qty: 0.5, price: 80 },
  { id: 'p', date: '2025-01-02', type: 'plan', trade: 't', name: 'Neu', cluster: 'KI-Thema', setup: 'pullback', qty: 2, limit: 100, stop: 90 },
  { id: 'b', date: '2025-01-02', type: 'buy', trade: 't', qty: 2, price: 100, fee: 1 },
];
const yaml = `schema: 1
values:
  # Kommentar bleibt
  - { name: "Alt", isin: US1, type: stock, sector: other, cluster: "Konsum", data_symbol: "ALT", currency: USD, leverage: 1, tradingview_symbol: null, tr_confirmed: false }
  - { name: "Neu", isin: DE1, type: stock, sector: big_tech, cluster: "KI-Thema", data_symbol: "NEU", currency: EUR, leverage: 1, tradingview_symbol: null, tr_confirmed: false }
  - { name: "Ohne", isin: null, type: stock, sector: big_tech, cluster: "KI-Thema", data_symbol: null, currency: null, leverage: 1, tradingview_symbol: null, tr_confirmed: false }
`;
const quote = (c: number[], live: number | null = null): Quote => ({ bars: bars(c), live: live ? { price: live, time: '' } : null, ath: 0, athDate: '', currency: null, earnings: null, splits: [], fetchedAt: null, problem: null, error: null });
const flat = (x: number) => Array(30).fill(x) as number[];
const data = (o: Partial<Data> = {}): Data => ({ values: parseUniverse(yaml), bench: {}, fx: { USD: 'FX' }, quotes: { ALT: quote(flat(200)), NEU: quote(flat(110)), FX: quote(flat(1.25)) }, status: { finishedAt: '2025-02-12T00:00:00Z', request: null, total: 3, failed: {} }, ledger: L, ...o });
const world = (o: Partial<Data> = {}) => realWorld(data(o), rules, '2025-02-12');

describe('Langfristiger Bestand', () => {
  it('zählt zu Depotwert, Verteilung, aber nicht zum Stopp-Risiko', () => {
    const w = world(), a = assets(w.book);
    expect(w.prices.Alt).toBe(160);
    expect(depotValue(w.book, w.prices)).toBe(1000 - 201 + 80 + 220);
    expect(clusters(a, [], w.prices)).toEqual({ 'KI-Thema': 220, Konsum: 80 });
    expect(openRisk(w.book.positions, [], rules)).toBe(21);
  });
  it('lässt sich teilweise und ganz verkaufen, aber nicht überverkaufen', () => {
    const sell = (qty: number): Entry => ({ id: 's' + qty, date: '2025-02-01', type: 'sell', trade: 'h', qty, price: 160, fee: 1 });
    expect(readLedger([...L, sell(0.25)], rules)).toMatchObject({ cash: 838, holdings: [{ qty: 0.25 }] });
    expect(readLedger([...L, sell(0.5)], rules).holdings).toEqual([]);
    expect(() => readLedger([...L, sell(0.6)], rules)).toThrow('Bestand');
  });
  it('sperrt den Nachkauf mit klarem Grund', () => {
    const w = world(), c = w.candidates[0];
    const e = evaluate({ ...c, entry: 160, stop: 150, riskPct: 0.01, value: w.values[0], bars: w.history.Alt, today: w.today, book: w.book, prices: w.prices, history: w.history, universe: w.values }, rules);
    expect(e.checks.find(k => k.id === 'duplicate')).toMatchObject({ status: 'FAIL', result: 'Liegt schon als langfristiger Bestand im Depot.' });
  });
});

describe('Echte Daten', () => {
  it('rechnet Kerzen mit dem Wechselkurs des jeweiligen Tages um', () => {
    const b = bars([100, 100, 100]), fx = bars([1, 2, 4]);
    expect(toEuro(b, fx).map(x => x.close)).toEqual([100, 50, 25]);
    expect(toEuro(b, [fx[0], fx[2]]).map(x => x.close)).toEqual([100, 100, 25]);
    expect(toEuro(b, [])).toEqual([]);
  });
  it('nutzt den laufenden Kurs nur als Preis, nicht in den Kerzen', () => {
    const w = world({ quotes: { ...data().quotes, ALT: quote(flat(200), 250) } });
    expect(w.prices.Alt).toBe(200);
    expect(w.history.Alt[29].close).toBe(200);
  });
  it('rechnet den Einstieg in Börsenwährung zurück', () => {
    const w = world(), p = { ...w.book.positions[0], name: 'Alt', entry: 160 };
    expect(native(p, w).entry).toBe(200);
  });
  it('meldet fehlende Kurse, statt mit falschem Depotwert zu rechnen', () => {
    const q = data().quotes;
    const w = world({ quotes: { NEU: q.NEU, FX: q.FX } });
    expect(() => depotValue(w.book, w.prices)).toThrow('Alt');
    expect(w.candidates[0].trouble).toBe('Noch keine Kursdaten.');
    expect(world({ quotes: { NEU: q.NEU, ALT: q.ALT } }).prices.Alt).toBeUndefined();
    expect(world({ quotes: { ...q, NEU: { ...q.NEU, error: 'x' } } }).candidates[1].trouble).toContain('fehlgeschlagen');
  });
});

describe('Speichern', () => {
  it('schreibt und liest das Ledger verlustfrei und lehnt Beschädigtes ab', () => {
    expect(parseLedger(formatLedger(L))).toEqual(L);
    for (const bad of ['{}', '[null]', '[{"id":"1","date":"2025-01-01","type":"x"}]', '[{"id":"1","date":"2025-01-01","type":"deposit","amount":"5"}]', '[{"id":"1","date":"1.1.25","type":"deposit","amount":5}]'])
      expect(() => parseLedger(bad)).toThrow('ledger.json');
  });
  it('gibt genau einen Wert frei und lässt den Rest stehen', () => {
    const out = confirmValue(yaml, 'Neu');
    expect(parseUniverse(out).map(v => v.tr_confirmed)).toEqual([false, true, false]);
    expect(out).toContain('# Kommentar bleibt');
    expect(() => confirmValue(yaml, 'Ohne')).toThrow('ISIN');
    expect(() => confirmValue(yaml, 'Fremd')).toThrow('Watchlist');
  });
  it('übersetzt Eingaben und weist Unklares ab', () => {
    const w = world(), go = (a: string, id: string, v: Record<string, string>) => booking(a, id, k => v[k] ?? '', w);
    expect(go('b-cash', '', { 'cash-is': '800' }).add[0]).toMatchObject({ type: 'cash_adjust', amount: 1 });
    expect(go('b-sell', 'h', { 'sd-h': '2025-02-10', 'sq-h': '0,25', 'sp-h': '160', 'sf-h': '1' }).add[0]).toMatchObject({ type: 'sell', qty: 0.25, price: 160 });
    expect(() => go('b-deposit', '', { 'cash-in': '1.000,50' })).toThrow('Zahl');
    expect(() => go('b-sell', 'h', { 'sd-h': '2025-03-01', 'sq-h': '1', 'sp-h': '1', 'sf-h': '1' })).toThrow('Zukunft');
    expect(go('b-stop', 't', { 'st-t': '95' }).add[0]).toMatchObject({ type: 'stop', stop: 95 });
    expect(go('b-stop', 't', { 'st-t': '80' }).add[0]).toMatchObject({ type: 'violation' });
    expect(() => go('b-stop', 't', { 'st-t': '120' })).toThrow('unter dem aktuellen Kurs');
  });
  it('zeigt Beträge erst nach dem Öffnen', () => {
    expect(bookings(world(), rules, false, false)).not.toMatch(/€|Stück,/);
    expect(bookings(world(), rules, true, false)).toMatch(/799,00\s€/);
  });
});

describe('Tagesänderung', () => {
  const b = bars([100, 110, 121]), at = (d: string) => ({ time: d + 'T15:00:00+00:00' });
  it('vergleicht mit dem Handelstag davor, egal ob der Tag schon als Kerze vorliegt', () => {
    expect(lastPrice(b, null)).toEqual({ at: b[2].date, before: 110 });
    expect(lastPrice(b, at(b[2].date))).toEqual({ at: b[2].date, before: 110 });
    expect(lastPrice(b, at('2025-01-07'))).toEqual({ at: '2025-01-07T15:00:00+00:00', before: 121 });
    expect(lastPrice([], null).before).toBeNaN();
  });
  it('rechnet das Depot mit Cash, heute Gekauftes erst ab Einstieg', () => {
    const w = world(), n = 'Alt', q = w.book.holdings.find(h => h.name === n)!.qty;
    const only = { ...w, book: { ...w.book, cash: 100, positions: [], holdings: w.book.holdings.filter(h => h.name === n) }, last: () => ({ at: '', before: 80 }) };
    expect(depotDay(only)).toBeCloseTo((100 + q * 160) / (100 + q * 80) - 1);
    const p = { ...w.book.positions[0], name: n, qty: 1, entry: 160, openedAt: w.today };
    expect(depotDay({ ...only, book: { ...only.book, holdings: [], positions: [p] } })).toBeCloseTo(0);
  });
});
