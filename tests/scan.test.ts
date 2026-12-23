import { describe, expect, it } from 'vitest';
import { addValue, confirmValue, parseUniverse, validIsin } from '../src/engine/config';
import { classify, parseScan, scan, scanBars, tradingview, type Raw } from '../src/engine/scan';
import { withScan } from '../src/market';
import { search } from '../src/search';
import { bars, rules } from './helpers';

const N = 260;
const make = (f: (i: number) => number) => bars(Array.from({ length: N }, (_, i) => f(i))).map(b => [b.date, b.open, b.high, b.low, b.close, b.adjClose, b.volume] as [string, number, number, number, number, number, number]);
const up = (k: number) => { const b = make(i => 100 + i * k); b[N - 1][6] = 1000; return b; }; // neues Hoch mit Volumen
const q = (b: ReturnType<typeof make>, o = {}) => ({ bars: b, currency: 'USD', exchange: 'NYSE', problem: null, error: null, ...o });
const last = up(1)[N - 1][0];
const raw = (o: Partial<Raw> = {}): Raw => ({
  finishedAt: 'x', request: 'r1', clusters: {}, fx: { GBP: 'FX' },
  lists: [
    { id: 'i', name: 'Index', source: 'https://x', asOf: '2026-01-01', note: null, benchmark: 'IDX', currency: 'USD', top: 2, members: [
      { symbol: 'A', name: 'A', industry: 'Energy' }, { symbol: 'B', name: 'B', industry: 'Energy' }, { symbol: 'C', name: 'C', industry: 'Energy' },
      { symbol: 'H', name: 'H', industry: 'Health Care' }, { symbol: 'D', name: 'D', industry: 'Industrials' }, { symbol: 'F', name: 'F', industry: 'Energy' }, { symbol: 'X', name: 'X', industry: 'Energy' }] },
    { id: 't', name: 'Thema', asOf: null, note: null, benchmark: 'IDX', currency: 'EUR', sector: 'defence', cluster: 'Defence', members: [{ symbol: 'D', name: 'Dora' }, { symbol: 'F', name: 'Fallend', cluster: 'KI-Thema' }, { symbol: 'G.L', name: 'Pfund' }] },
  ],
  quotes: { A: q(up(0.3)), B: q(up(0.5)), C: q(up(0.4)), H: q(up(0.9)), D: q(up(0.6)), F: q(make(i => 400 - i)), X: q([], { error: 'weg' }), 'G.L': q(up(0.5), { currency: 'GBP' }), IDX: q(make(() => 100)), FX: q(make(() => 0.8)) },
  ...o,
});

describe('Suche', () => {
  const s = scan(raw(), rules, last), [index, theme] = s.lists;
  it('zeigt je Index nur die stärksten Signale, ohne Gesundheitswerte und ohne Dopplung', () => {
    expect(index.hits.map(h => h.value.name)).toEqual(['B', 'C']);
    expect(index).toMatchObject({ total: 7, excluded: 1, failed: 1, signals: 4 });
  });
  it('zeigt bei Themen alle Werte und nennt den Index, in dem sie auch stehen', () => {
    expect(theme.hits.map(h => h.state)).toEqual(['Signal', 'Signal', 'Gesperrt']);
    expect(theme.hits[2].value.name).toBe('Fallend');
    expect(theme.hits.find(h => h.value.name === 'Dora')).toMatchObject({ also: ['Index'], value: { cluster: 'Defence', sector: 'defence', tr_confirmed: false, isin: null } });
    expect(theme.hits.find(h => h.value.name === 'Fallend')!.value.cluster).toBe('KI-Thema');
  });
  it('liefert Kerzen genau für die gezeigten Werte und übersteht Speichern und Laden', () => {
    expect(Object.keys(s.bars).sort()).toEqual(['B', 'C', 'D', 'F', 'G.L']);
    expect(scanBars(parseScan(JSON.stringify(s)), 'B')).toHaveLength(N);
    expect(() => parseScan('{"schema":2}')).toThrow('scan.json');
  });
  it('meldet veraltete Kurse statt ein altes Signal zu zeigen', () => {
    const old = scan(raw(), rules, '2027-06-01');
    expect(old.lists[0].hits).toEqual([]);
    expect(old.lists[1].hits.every(h => h.state === 'Prüfen')).toBe(true);
  });
  it('ordnet Themen zu und erfindet keine TradingView-Kürzel', () => {
    expect(classify({ symbol: 'x', name: 'x', industry: 'Information Technology', sub: 'Semiconductors' })[1]).toBe('KI-Thema');
    expect(classify({ symbol: 'x', name: 'x', industry: 'Industrials', sub: 'Aerospace & Defense' })[1]).toBe('Defence');
    expect(['BRK-B', 'SAAB-B.ST', 'BA.L', 'BAB.L', 'NDA-FI.HE', 'X.XX'].map(x => tradingview(x, 'NYSE'))).toEqual(['NYSE:BRK.B', 'OMXSTO:SAAB_B', 'LSE:BA.', 'LSE:BAB', 'OMXHEX:NDA_FI', null]);
    expect(tradingview('CBOE', 'Cboe US')).toBeNull();
  });
  it('macht fremde Texte unschädlich', () => {
    const bad = scan(raw({ lists: [{ ...raw().lists[1], members: [{ symbol: 'D', name: '<img src=x onerror=1>' }] }] }), rules, last);
    expect(search(rules, bad, [], '', false, false)).not.toContain('<img');
  });
});

describe('Aus der Suche in die Watchlist', () => {
  const yaml = 'schema: 1\nvalues:\n  # bleibt\n  - { name: "Alt", isin: US0378331005, type: stock, sector: x, cluster: "x", data_symbol: "ALT", currency: USD, leverage: 1, tradingview_symbol: null, tr_confirmed: false }\n';
  const v = scan(raw(), rules, last).lists[1].hits[0].value;
  it('hängt an, ohne zu verdoppeln, und nutzt sofort die Kerzen der Suche', () => {
    const out = addValue(yaml, v), all = parseUniverse(out);
    expect(out).toContain('# bleibt');
    expect(all[1]).toMatchObject({ name: v.name, isin: null, tr_confirmed: false, data_symbol: v.data_symbol });
    expect(addValue(out, v)).toBe(out);
    expect(() => addValue(yaml, { ...v, name: 'Alt' })).toThrow('schon');
    expect(withScan({}, all, scan(raw(), rules, last))[v.data_symbol!].bars).toHaveLength(N);
  });
  it('gibt erst mit gültiger, noch freier ISIN frei', () => {
    const out = addValue(yaml, v);
    expect(['DE0007030009', 'US0378331005', 'DE0007030008', 'xx', ''].map(validIsin)).toEqual([true, true, false, false, false]);
    expect(() => confirmValue(out, v.name)).toThrow('ISIN');
    expect(() => confirmValue(out, v.name, 'DE0007030008')).toThrow('ISIN');
    expect(() => confirmValue(out, v.name, 'US0378331005')).toThrow('anderen Wert');
    expect(parseUniverse(confirmValue(out, v.name, 'DE0007030009'))[1]).toMatchObject({ isin: 'DE0007030009', tr_confirmed: true });
  });
});
