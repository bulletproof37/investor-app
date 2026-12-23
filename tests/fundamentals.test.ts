import { describe, expect, it } from 'vitest';
import { judgeFund, parseFunds, passes, sellReasons, type Fund } from '../src/engine/fundamentals';
import { evaluate } from '../src/engine/evaluate';
import * as demo from '../src/demo';
import { pickHits, type Hit } from '../src/engine/scan';
import { demoWorld } from '../src/world';
import { bars, rules } from './helpers';

const T = '2026-12-23';
const fund = (o: Partial<Fund> = {}): Fund => ({ at: T + 'T20:00:00+00:00', kind: '', quarter: '2026-09-30', growth: 0.1, income: 5, fcf: 5, eps: 2, eps90: 2, net_debt: 30, ebitda: 10, margin: 0.06, roe: 0.1, pe: 20, ...o });
const grade = (o: Partial<Fund> = {}) => judgeFund('stock', fund(o), rules, T).grade;

describe('Fundamentaldaten', () => {
  it('genau an den Grenzen ist noch solide', () => {
    expect(grade()).toBe('Solide'); expect(grade({ eps: 1.96 })).toBe('Solide');
  });
  it('eine verletzte Regel ist gemischt, zwei sind schwach', () => {
    for (const o of [{ growth: 0 }, { fcf: -1 }, { eps: 1.95 }, { net_debt: 31 }, { margin: 0.059 }]) expect(grade(o), JSON.stringify(o)).toBe('Gemischt');
    expect(grade({ growth: -0.1, margin: 0.01 })).toBe('Schwach');
  });
  it('Verlust ist immer schwach, auch wenn sonst Daten fehlen', () => {
    expect(grade({ income: -1 })).toBe('Schwach'); expect(grade({ income: -1, eps: null })).toBe('Schwach');
  });
  it('fehlende oder alte Daten gelten nie als bestanden', () => {
    for (const k of ['growth', 'income', 'fcf', 'eps', 'eps90', 'net_debt', 'ebitda', 'margin'] as const) expect(grade({ [k]: null }), k).toBe('Offen');
    expect(judgeFund('stock', undefined, rules, T).grade).toBe('Offen'); expect(grade({ at: '2026-11-01' })).toBe('Offen');
    expect(judgeFund('etf', undefined, rules, T).grade).toBe('ETF');
  });
  it('kennt Sonderfälle: Nettocash, Banken, Versorger, Verlustprognosen', () => {
    expect(grade({ net_debt: -5, ebitda: null })).toBe('Solide'); expect(grade({ ebitda: -1 })).toBe('Gemischt');
    expect(grade({ kind: 'bank', fcf: -9, net_debt: null, ebitda: null, margin: null })).toBe('Solide'); expect(grade({ kind: 'bank', roe: 0.09 })).toBe('Gemischt');
    expect(grade({ kind: 'heavy', fcf: -9, net_debt: 50 })).toBe('Solide'); expect(grade({ kind: 'heavy', net_debt: 51 })).toBe('Gemischt');
    expect(grade({ eps: -1.2, eps90: -1 })).toBe('Gemischt'); expect(grade({ eps: -0.8, eps90: -1 })).toBe('Solide');
  });
  it('das KGV ändert nie das Urteil', () => { for (const pe of [1, 500, null, -3]) expect(grade({ pe })).toBe('Solide'); });
  it('verwirft beschädigte Einträge beim Laden', () => {
    expect(Object.keys(parseFunds(JSON.stringify({ schema: 1, values: { A: fund(), B: { ...fund(), growth: 'x' }, C: null } })))).toEqual(['A']);
    expect(() => parseFunds('{"schema":2}')).toThrow('fundamentals.json');
  });
});

describe('Schalter', () => {
  it('„Beides“ verlangt beides, ETFs entscheidet der Chart', () => {
    expect([passes('both', 'Signal', 'Solide'), passes('both', 'Signal', 'Gemischt'), passes('both', 'Ruhig', 'Solide'), passes('both', 'Signal', 'ETF'), passes('fund', 'Gesperrt', 'Solide'), passes('chart', 'Signal', 'Schwach')]).toEqual([true, false, false, true, true, true]);
  });
  it('wählt je Stellung die stärksten passenden Treffer', () => {
    const h = (name: string, state: string, rs: number) => ({ value: { name }, state, rs }) as Hit, g = (x: Hit) => (x.value.name.startsWith('s') ? 'Solide' : 'Schwach');
    const l = { top: 1, hits: [h('s1', 'Signal', 1), h('w', 'Signal', 9), h('s2', 'Gesperrt', 5), h('s3', 'Prüfen', 99)] }, names = (m: 'chart' | 'fund' | 'both') => pickHits(l, m, g).map(x => x.value.name);
    expect([names('chart'), names('fund'), names('both')]).toEqual([['w'], ['s2'], ['s1']]);
    expect(pickHits({ ...l, top: null }, 'both', g)).toHaveLength(4);
  });
  it('„Verkauf prüfen“ kommt bei „Beides“ schon durch einen Grund', () => {
    const down = bars(Array.from({ length: 260 }, (_, i) => 400 - i)), up = bars(Array.from({ length: 260 }, (_, i) => 100 + i)), ok = judgeFund('stock', fund(), rules, T), bad = judgeFund('stock', fund({ income: -1 }), rules, T);
    const n = (m: 'chart' | 'fund' | 'both', b: typeof up, v: typeof ok) => sellReasons(m, b, v).length;
    expect([n('both', down, ok), n('both', up, bad), n('both', down, bad), n('both', up, ok), n('chart', up, bad), n('fund', down, ok)]).toEqual([1, 1, 2, 0, 0, 0]);
  });
  it('schwache Fundamentaldaten warnen unter „Prüfen“, sperren aber nicht', () => {
    const w = demoWorld(demo.LEDGER, rules), c = w.candidates.find(x => x.name === 'Beispiel Robotik AG')!;
    const run = (f: Fund | undefined) => evaluate({ ...c, riskPct: 0.01, value: w.values.find(v => v.name === c.name), bars: w.history[c.name], today: w.today, book: w.book, prices: w.prices, history: w.history, universe: w.values, fund: judgeFund('stock', f, rules, T) }, rules);
    expect(run(fund({ income: -1 }))).toMatchObject({ blocked: false }); expect(run(fund({ income: -1 })).checks.find(k => k.id === 'fundamentals')).toMatchObject({ status: 'WARN', blocking: false });
    expect(run(fund()).checks.find(k => k.id === 'fundamentals')!.status).toBe('OK');
  });
});
