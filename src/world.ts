import * as demo from './demo';
import { judgeChart } from './engine/judge';
import { distanceToHigh, relativeStrength, swingLows, toEuro } from './engine/indicators';
import { readLedger, type Book, type Entry } from './engine/ledger';
import type { Prices } from './engine/risk';
import type { Bar, Position, Rules, Setup, Value } from './engine/types';
import type { FetchStatus, Quote } from './market';

export interface Data { values: Value[]; bench: Record<string, string>; fx: Record<string, string>; quotes: Record<string, Quote>; status: FetchStatus; ledger: Entry[] }
/** entry/stop: Vorschlag in Euro. Der Stopp liegt am letzten Zwischentief, NaN wenn es keines gibt. */
export interface Candidate { name: string; setup: Setup; entry: number; stop: number; earnings: string | null; trouble: string | null }

/** Alles, was die Seiten brauchen. Demo und echte Daten haben dieselbe Form, gemischt wird nie. */
export interface World {
  real: boolean; today: string; ledger: Entry[]; book: Book; values: Value[]; candidates: Candidate[];
  /** Kerzen in der Währung der Börse */ history: Record<string, Bar[]>;
  /** aktuelle Preise in Euro */ prices: Prices;
  /** Fremdwährung je Euro, heute */ rate: (name: string) => number;
  /** Kerzen in Euro, mit dem Wechselkurs des jeweiligen Tages */ euroBars: (name: string) => Bar[];
  rs: (name: string) => number; high: (name: string) => number;
  /** Wert und Vergleichsindex in gleicher Währung */ versus: (name: string) => { bars: Bar[]; index: Bar[] };
  splits: (name: string) => [string, number][];
  dataAt: string;
}

const round = (x: number) => Math.round(x * 100) / 100;

export function demoWorld(ledger: Entry[], r: Rules): World {
  return {
    real: false, today: demo.TODAY, ledger, book: readLedger(ledger, r), values: demo.UNIVERSE, candidates: demo.CANDIDATES.map(c => ({ ...c, trouble: null })),
    history: demo.HISTORY, prices: demo.PRICES, rate: () => 1, euroBars: n => demo.HISTORY[n],
    rs: n => relativeStrength(demo.HISTORY[n], demo.INDEX, 126), high: n => distanceToHigh(demo.HISTORY[n]), versus: n => ({ bars: demo.HISTORY[n] ?? [], index: demo.INDEX }), splits: () => [], dataAt: demo.TODAY,
  };
}

/** Letztes bestätigtes Zwischentief unter dem Kurs. */
export function lastLow(b: Bar[], r: Rules): number {
  const last = b[b.length - 1]?.close, lows = swingLows(b, r.trend.swing_days).map(i => b[i].low).filter(x => x < last);
  return lows.length ? lows[lows.length - 1] : NaN;
}

export function realWorld(d: Data, r: Rules, today: string): World {
  const by = new Map(d.values.map(v => [v.name, v]));
  const quote = (n: string) => d.quotes[by.get(n)?.data_symbol ?? ''] as Quote | undefined;
  const fxQuote = (n: string) => { const c = by.get(n)?.currency; return c === 'EUR' ? null : d.quotes[d.fx[c ?? ''] ?? `EUR${c}=X`]; };
  const now = (q: Quote | undefined) => (q ? q.live?.price ?? q.bars[q.bars.length - 1]?.close ?? NaN : NaN);
  const rate = (n: string) => { const q = fxQuote(n); return q === null ? 1 : now(q); };
  const history = Object.fromEntries(d.values.map(v => [v.name, quote(v.name)?.bars ?? []]));
  const prices = Object.fromEntries(d.values.map(v => [v.name, now(quote(v.name)) / rate(v.name)]).filter(x => Number(x[1]) > 0)) as Prices;
  const candidates = d.values.map((v): Candidate => {
    const b = history[v.name], q = quote(v.name), f = rate(v.name);
    const { setup } = judgeChart(b, v.type, v.sector, r);
    const trouble = !q ? 'Noch keine Kursdaten.' : q.error ? 'Der letzte Abruf ist fehlgeschlagen.' : q.problem ?? (Number.isFinite(f) ? null : 'Der Wechselkurs fehlt.');
    return { name: v.name, setup, entry: round(prices[v.name] ?? NaN), stop: round(lastLow(b, r) / f), earnings: q?.earnings ?? null, trouble };
  });
  const euroBars = (n: string) => { const q = fxQuote(n); return q === null ? history[n] : toEuro(history[n], q?.bars ?? []); };
  // Ohne eigenen Index der Währung wird in Euro mit dem Weltindex verglichen
  const versus = (n: string) => {
    const usable = (s?: string) => { const q = d.quotes[s ?? '']; return q && !q.problem && q.bars.length ? q.bars : null; }, own = usable(d.bench[by.get(n)?.currency ?? '']);
    return own ? { bars: history[n], index: own } : { bars: euroBars(n), index: usable(d.bench.EUR) ?? [] };
  };
  return {
    real: true, today, ledger: d.ledger, book: readLedger(d.ledger, r), values: d.values, candidates, history, prices, rate,
    euroBars, versus, splits: n => quote(n)?.splits ?? [],
    rs: n => { const x = versus(n); return x.index.length && x.bars.length ? relativeStrength(x.bars, x.index, 126) : NaN; },
    high: n => (history[n].length ? distanceToHigh(history[n]) : NaN),
    dataAt: d.status.finishedAt,
  };
}

/** Position mit Einstieg in Börsenwährung, umgerechnet zum Kurs des Kauftags. Für Vergleiche mit den Kerzen. */
export function native(p: Position, w: World): Position {
  const eu = w.euroBars(p.name), i = eu.map(b => b.date <= p.openedAt).lastIndexOf(true), date = eu[i]?.date;
  const raw = w.history[p.name].find(b => b.date === date);
  return raw ? { ...p, entry: p.entry * raw.close / eu[i].close } : p;
}
