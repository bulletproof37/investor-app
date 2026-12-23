import { describe, expect, it } from 'vitest';
import { parseRules, parseUniverse } from '../src/engine/config';
import { trendGate } from '../src/engine/gate';
import { atr, correlation, ema, relativeStrength, sma, swingLows } from '../src/engine/indicators';
import { readLedger, type Entry } from '../src/engine/ledger';
import { checkStopChange, partialQty, stopTouched, takeProfitReasons } from '../src/engine/positions';
import { clusters, openRisk } from '../src/engine/risk';
import { positionSize } from '../src/engine/sizing';
import { usOpenInBerlin, weekdaysBetween } from '../src/engine/time';
import { bars, file, pos, rules } from './helpers';

describe('Konfiguration', () => {
  it('lädt alle Dateien', () => {
    const u = parseUniverse(file('universe.yaml'));
    expect(u.length).toBeGreaterThan(30);
    expect(u.every(v => !v.tr_confirmed)).toBe(true);
  });
  it('lehnt fehlende und widersprüchliche Werte ab', () => {
    expect(() => parseRules(file('rules.yaml').replace(/total_max: [\d.]+/, ''))).toThrow('total_max');
    expect(() => parseRules(file('rules.yaml').replace(/per_trade_max: [\d.]+/, 'per_trade_max: 0.001'))).toThrow('widersprechen');
  });
  it('erlaubt keine Freigabe ohne ISIN', () => {
    expect(() => parseUniverse(file('universe.yaml').replace(', tr_confirmed: false }', ', tr_confirmed: true }'))).toThrow('ISIN');
  });
});

describe('Kennzahlen', () => {
  it('SMA, EMA und ATR', () => {
    expect(sma([1, 2, 3, 4], 2)).toBe(3.5);
    expect(sma([1], 2)).toBeNaN();
    expect(ema([1, 2, 3, 4], 3)[3]).toBe(3);
    expect(atr(bars(Array(30).fill(100)))).toBeCloseTo(0.2, 5);
  });
  it('relative Stärke in Prozentpunkten, Korrelation gleicher Reihen ist 1', () => {
    expect(relativeStrength(bars([100, 110, 120]), bars([100, 100, 105]), 2)).toBeCloseTo(15, 6);
    const a = bars(Array.from({ length: 80 }, (_, i) => 100 + Math.sin(i) * 5));
    expect(correlation(a, a, 60)).toBeCloseTo(1, 6);
  });
  it('Zwischentief zählt erst, wenn die Folgetage bekannt sind', () => {
    const b = bars([10, 9, 8, 7, 8, 9, 10]);
    expect(swingLows(b, 3)).toEqual([3]);
    expect(swingLows(b.slice(0, 6), 3)).toEqual([]);
  });
});

describe('Positionsgröße: jede der vier Grenzen', () => {
  const base = { depot: 4000, cash: 4000, openRisk: 0, entry: 100, stop: 90, riskPct: 0.01 };
  it('Risiko, inklusive Gebühren', () => {
    const s = positionSize(base, rules);
    expect([s.qty, s.limit, s.maxLoss]).toEqual([3, 'Risiko je Trade', 32]);
    expect(s.maxLoss).toBeLessThanOrEqual(40);
  });
  it('Cash', () => expect(positionSize({ ...base, cash: 650, stop: 98 }, rules)).toMatchObject({ qty: 2, limit: 'Cash nach Reserve' }));
  it('Positionsanteil', () => expect(positionSize({ ...base, stop: 99 }, rules)).toMatchObject({ qty: 10, limit: 'Maximale Positionsgröße' }));
  it('Gesamtrisiko', () => expect(positionSize({ ...base, openRisk: 165 }, rules)).toMatchObject({ qty: 1, limit: 'Gesamtrisiko' }));
  it('zu teuer, falscher Stopp und Unsinn ergeben nichts', () => {
    expect(positionSize({ ...base, entry: 2000, stop: 1900 }, rules).qty).toBe(0);
    for (const stop of [100, 110, 0, -5, NaN]) expect(positionSize({ ...base, stop }, rules).valid).toBe(false);
  });
  it('Risiko je Trade bleibt unter dem erlaubten Höchstwert', () => expect(positionSize({ ...base, riskPct: 0.5 }, rules).maxLoss).toBeLessThanOrEqual(60));
});

describe('Kein Einstieg in fallende Charts', () => {
  const up = Array.from({ length: 240 }, (_, i) => 50 + i * 0.2);
  // zwei Rücksetzer mit höherem zweiten Tief, danach Anstieg
  const dip = up.map((v, i) => v - 4 * Math.max(0, 1 - Math.abs(i - 215) / 5) - 4 * Math.max(0, 1 - Math.abs(i - 232) / 5));
  it('Rücksetzer im Aufwärtstrend ist erlaubt', () => expect(trendGate(bars(dip), 'pullback', rules).ok).toBe(true));
  it('mitten im Rücksetzer noch nicht', () => expect(trendGate(bars(dip.slice(0, 233)), 'pullback', rules).ok).toBe(false));
  it('ein altes höheres Tief reicht nicht', () => expect(trendGate(bars([...dip, ...Array.from({ length: 20 }, (_, i) => 98 + i * 0.2)]), 'pullback', rules).ok).toBe(false));
  it('fallender Chart ist gesperrt, bei jedem Setup', () => {
    const down = bars(up.map(v => 150 - v));
    for (const s of ['pullback', 'breakout', 'sector_etf'] as const) expect(trendGate(down, s, rules).ok).toBe(false);
  });
  describe('nach einer Korrektur', () => {
    // langer Anstieg, Rutsch, dann Erholung bis `end`: Die 50-Tage-Linie fällt noch, die 200-Tage-Linie steigt
    const fall = (end: number) => bars([...Array.from({ length: 230 }, (_, i) => 100 + i * 0.5), ...Array.from({ length: 20 }, (_, i) => 214 - i * 2), ...Array.from({ length: 20 }, (_, i) => 176 + (end - 176) * (i + 1) / 20)]);
    const line = (b: ReturnType<typeof bars>, k: number, back = 0) => sma(b.map(x => x.close), k, b.length - 1 - back);
    it('reicht der Kurs über der 50-Tage-Linie, wenn die 200-Tage-Linie steigt', () => {
      const b = fall(212);
      expect(line(b, 50)).toBeLessThan(line(b, 50, 20)); expect(line(b, 200)).toBeGreaterThan(line(b, 200, 20)); expect(b[b.length - 1].close).toBeGreaterThan(line(b, 50));
      expect(trendGate(b, 'pullback', rules).trend).toBe(true);
    });
    it('bleibt gesperrt, solange der Kurs unter der 50-Tage-Linie liegt', () => {
      const b = fall(186);
      expect(b[b.length - 1].close).toBeGreaterThan(line(b, 200)); expect(line(b, 50)).toBeGreaterThan(line(b, 200));
      expect(trendGate(b, 'pullback', rules)).toEqual({ ok: false, trend: false, reasons: ['50-Tage-Linie steigt nicht, und der Kurs liegt nicht darüber.'] });
    });
    it('bleibt gesperrt, wenn auch die 200-Tage-Linie nicht steigt', () => {
      const b = bars([...Array(40).fill(180), ...Array(130).fill(100), ...Array(50).fill(150), ...Array(20).fill(140), ...Array(9).fill(118), 141]);
      expect(trendGate(b, 'pullback', rules)).toMatchObject({ trend: false, reasons: ['50-Tage-Linie und 200-Tage-Linie steigen nicht.'] });
    });
  });
  it('Breakout braucht Volumen, ETF nicht', () => {
    const c = [...up.slice(0, 219), ...Array(20).fill(94), 97];
    expect(trendGate(bars(c), 'breakout', rules).ok).toBe(false);
    expect(trendGate(bars(c, { 239: { volume: 131 } }), 'breakout', rules).ok).toBe(true);
    expect(trendGate(bars(c), 'sector_etf', rules).ok).toBe(true);
  });
  it('zu wenig Historie ist gesperrt', () => expect(trendGate(bars(up.slice(-219)), 'breakout', rules).ok).toBe(false));
});

describe('Stopp und Teilgewinn', () => {
  it('nur nach oben, auch am Allzeithoch, und nie entfernen', () => {
    const p = pos();
    expect(checkStopChange(p, 97, 200)).toEqual({ ok: true });
    for (const x of [94, 0, NaN]) expect(checkStopChange(p, x, 200)).toMatchObject({ ok: false, violation: true });
    expect(checkStopChange(p, 200, 200)).toMatchObject({ ok: false, violation: false });
  });
  it('Auslösung zählt nur nach dem Setzen des Stopps', () => {
    const b = bars([90, 100, 94]);
    expect(stopTouched(pos({ stopSince: b[0].date }), b)?.date).toBe(b[2].date);
    expect(stopTouched(pos({ stopSince: b[2].date }), b)).toBeNull();
  });
  it('erkennt fehlendes neues Hoch erst ab 12 Tagen und nur im Gewinn', () => {
    const mk = (n: number) => bars([100, 105, 120, ...Array(n).fill(119)]);
    expect(takeProfitReasons(pos(), mk(11), rules).join()).not.toContain('neues Hoch');
    expect(takeProfitReasons(pos(), mk(12), rules).join()).toContain('Seit 12');
    expect(takeProfitReasons(pos({ entry: 130 }), mk(12), rules)).toEqual([]);
  });
  it('erkennt Abweisung am Widerstand', () => {
    const c = [...Array(20).fill(100), ...Array(15).fill(110)];
    const b = bars(c, { 25: { high: 115 }, 30: { high: 114.5 } });
    expect(takeProfitReasons(pos({ entry: 90 }), b, rules).join()).toContain('2-mal');
  });
  it('verkauft 30 bis 50 % und lässt mindestens ein Stück', () => {
    expect([1, 2, 3, 6, 10].map(partialQty)).toEqual([null, 1, 1, 2, 3]);
  });
});

describe('Risiko und Klumpen', () => {
  it('nachgezogener Stopp senkt das Risiko nicht unter die Gebühr', () => {
    expect(openRisk([pos()], [], rules)).toBe(51);
    expect(openRisk([pos({ stop: 110 })], [], rules)).toBe(1);
  });
  it('fasst Themen zusammen', () => {
    const p = [pos(), pos({ id: 'u', name: 'Y', cluster: 'B' })], px = { X: 100, Y: 50 };
    expect(clusters(p, [], px)).toEqual({ A: 1000, B: 500 });
  });
});

describe('Ledger', () => {
  const plan: Entry = { id: '2', date: '2026-01-02', type: 'plan', trade: 't', name: 'X', cluster: 'A', setup: 'pullback', qty: 10, limit: 100, stop: 95 };
  const base: Entry[] = [{ id: '1', date: '2026-01-01', type: 'deposit', amount: 4000 }, plan];
  const buy = (id: string, qty: number, price = 100): Entry => ({ id, date: '2026-01-02', type: 'buy', trade: 't', qty, price, fee: 1 });
  const sell = (id: string, qty: number, price: number): Entry => ({ id, date: '2026-02-01', type: 'sell', trade: 't', qty, price, fee: 1 });
  it('Plan ändert kein Cash, Kauf mit echtem Kurs schon', () => {
    expect(readLedger(base, rules)).toMatchObject({ cash: 4000, positions: [] });
    const b = readLedger([...base, buy('3', 10, 100.07)], rules);
    expect(b.cash).toBeCloseTo(4000 - 1000.7 - 1, 6);
    expect(b.planned).toEqual([]);
    expect(b.positions[0]).toMatchObject({ entry: 100.07, stop: 95, stopConfirmed: false });
  });
  it('Teilausführung lässt den Rest geplant', () => {
    const b = readLedger([...base, buy('3', 4)], rules);
    expect([b.positions[0].qty, b.planned[0].qty]).toEqual([4, 6]);
  });
  it('Ausstoppen ergibt genau −1 R', () => expect(readLedger([...base, buy('3', 10), sell('4', 10, 95)], rules).closed[0].r).toBeCloseTo(-1, 9));
  it('R über Teilverkäufe, nachgezogener Stopp ändert die Basis nicht', () => {
    const b = readLedger([...base, buy('3', 10), sell('4', 4, 110), { id: '5', date: '2026-02-01', type: 'stop', trade: 't', stop: 105 }, sell('6', 6, 120)], rules);
    expect(b.closed[0].r).toBeCloseTo((4 * 10 + 6 * 20 - 3) / 52, 9);
    expect(b.cash).toBeCloseTo(4000 + 160 - 3, 9);
  });
  it('Split erhält Wert und Risiko', () => {
    const p = readLedger([...base, buy('3', 10), { id: '4', date: '2026-01-05', type: 'split', name: 'X', ratio: 4 }], rules).positions[0];
    expect(p).toMatchObject({ qty: 40, entry: 25, stop: 23.75, initialStop: 23.75 });
  });
  it('lehnt gesenkten Stopp, Überverkauf und doppelte IDs ab', () => {
    expect(() => readLedger([...base, buy('3', 10), { id: '4', date: '2026-01-05', type: 'stop', trade: 't', stop: 90 }], rules)).toThrow('steigen');
    expect(() => readLedger([...base, buy('3', 10), sell('4', 11, 100)], rules)).toThrow('Bestand');
    expect(() => readLedger([...base, plan], rules)).toThrow('doppelte');
  });
  it('Storno hebt einen Eintrag auf, ohne ihn zu löschen', () => expect(readLedger([...base, buy('3', 10), { id: '4', date: '2026-01-03', type: 'void', ref: '3' }], rules)).toMatchObject({ cash: 4000, positions: [] }));
});

describe('Zeit', () => {
  it('US-Öffnung auch während der Zeitumstellung', () => {
    expect(usOpenInBerlin('2026-12-22')).toBe('15:30');
    expect(usOpenInBerlin('2026-07-01')).toBe('15:30');
    expect(usOpenInBerlin('2026-03-16')).toBe('14:30');
    expect(usOpenInBerlin('2026-10-27')).toBe('14:30');
  });
  it('zählt nur Wochentage', () => expect(weekdaysBetween('2026-12-18', '2026-12-22')).toBe(2));
});
