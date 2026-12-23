import { describe, expect, it } from 'vitest';
import * as demo from '../src/demo';
import { evaluate, type Input } from '../src/engine/evaluate';
import { readLedger } from '../src/engine/ledger';
import { stopTouched, takeProfitReasons } from '../src/engine/positions';
import { rules } from './helpers';

const book = readLedger(demo.LEDGER, rules);
const input = (name: string, over: Partial<Input> = {}): Input => {
  const c = demo.CANDIDATES.find(x => x.name === `Beispiel ${name}`)!;
  return { ...c, value: demo.UNIVERSE.find(v => v.name === c.name), bars: demo.HISTORY[c.name], riskPct: 0.01, today: demo.TODAY, book, prices: demo.PRICES, history: demo.HISTORY, universe: demo.UNIVERSE, ...over };
};
const run = (n: string, o: Partial<Input> = {}) => evaluate(input(n, o), rules);
const fails = (n: string, o: Partial<Input> = {}) => run(n, o).checks.filter(c => c.status === 'FAIL').map(c => c.id);
const val = (n: string) => demo.UNIVERSE.find(v => v.name === `Beispiel ${n}`)!;

describe('Gesamtprüfung mit Demodaten', () => {
  it('sperrt genau das, was gesperrt gehört', () => {
    expect(fails('Robotik AG')).toEqual([]);
    expect(fails('Chip Inc.')).toEqual([]);
    expect(fails('Defence ETF')).toEqual([]);
    expect(fails('Biotech AG')).toEqual(['pharma']);
    expect(fails('Rüstung AG')).toEqual(['trend']);
  });
  it('sperrt unbekannte, nicht freigegebene und gehebelte Werte', () => {
    expect(fails('Robotik AG', { value: undefined })).toContain('universe');
    expect(fails('Robotik AG', { value: { ...val('Robotik AG'), tr_confirmed: false } })).toContain('universe');
    expect(fails('Defence ETF', { value: { ...val('Defence ETF'), leverage: 2 } })).toContain('universe');
  });
  it('sperrt veraltete, fehlende und kaputte Kurse', () => {
    const b = demo.HISTORY['Beispiel Robotik AG'];
    expect(fails('Robotik AG', { today: '2026-12-30' })).toContain('data');
    expect(fails('Robotik AG', { today: '2026-12-01' })).toContain('data');
    expect(fails('Robotik AG', { bars: [] })).toContain('data');
    expect(fails('Robotik AG', { bars: b.map((x, i) => (i === 300 ? { ...x, close: NaN } : x)) })).toContain('data');
  });
  it('erlaubt nur einen ETF je Gruppe und keinen Doppelkauf', () => {
    const other = { ...val('Defence ETF'), name: 'Anderer Defence ETF' };
    const planned = [{ id: 'p', name: other.name, cluster: 'Defence', setup: 'sector_etf' as const, qty: 1, limit: 10, stop: 9, date: demo.TODAY }];
    expect(fails('Defence ETF', { book: { ...book, planned }, universe: [...demo.UNIVERSE, other] })).toEqual(['duplicate']);
  });
  it('hält den Gesamtrisiko-Deckel ein', () => {
    for (const c of ['Robotik AG', 'Chip Inc.', 'Defence ETF']) { const e = run(c, { riskPct: 0.015 }); expect(e.totalRisk / e.depot).toBeLessThanOrEqual(0.045); }
  });
  it('warnt ab einem Drittel im Thema, ohne zu sperren', () => {
    const e = run('Robotik AG');
    expect(e.needsClusterAck).toBe(true);
    expect(e.blocked).toBe(false);
    expect(run('Defence ETF').needsClusterAck).toBe(false);
  });
  it('meldet Quartalszahlen und unbekannte Termine', () => {
    const q = (n: string, o = {}) => run(n, o).checks.find(c => c.id === 'earnings');
    expect(q('Chip Inc.')).toMatchObject({ status: 'WARN', result: 'In 5 Tagen.' });
    expect(q('Robotik AG')?.status).toBe('OK');
    expect(q('Robotik AG', { earnings: null })).toMatchObject({ status: 'WARN', result: 'Termin unbekannt.' });
    expect(q('Defence ETF')).toBeUndefined();
  });
  it('verrät weder Eurobeträge noch Stückzahlen und empfiehlt nichts', () => {
    for (const c of demo.CANDIDATES) {
      const text = run(c.name.replace('Beispiel ', '')).checks.map(x => `${x.title} ${x.result} ${x.why}`).join(' ');
      expect(text).not.toMatch(/€|\bEUR\b|\d+ Stück|empfohlen|jetzt kaufen/i);
    }
  });
  it('nur die Halbleiter-Position schlägt einen Teilgewinn vor, kein Stopp ist ausgelöst', () => {
    expect(book.positions.map(p => takeProfitReasons(p, demo.HISTORY[p.name], rules).length > 0)).toEqual([true, false, false]);
    expect(book.positions.map(p => stopTouched(p, demo.HISTORY[p.name]))).toEqual([null, null, null]);
  });
});
