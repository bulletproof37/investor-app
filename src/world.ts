import * as demo from './demo';
import { trendGate } from './engine/gate';
import { distanceToHigh, relativeStrength, swingLows } from './engine/indicators';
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
  dataAt: string;
}

const round = (x: number) => Math.round(x * 100) / 100;

export function demoWorld(ledger: Entry[], r: Rules): World {
  return {
    real: false, today: demo.TODAY, ledger, book: readLedger(ledger, r), values: demo.UNIVERSE, candidates: demo.CANDIDATES.map(c => ({ ...c, trouble: null })),
    history: demo.HISTORY, prices: demo.PRICES, rate: () => 1, euroBars: n => demo.HISTORY[n],
    rs: n => relativeStrength(demo.HISTORY[n], demo.INDEX, 126), high: n => distanceToHigh(demo.HISTORY[n]), dataAt: demo.TODAY,
  };
}

export function toEuro(b: Bar[], fx: Bar[]): Bar[] {
  let k = 0;
  return b.flatMap(x => {
    while (k + 1 < fx.length && fx[k + 1].date <= x.date) k++;
    if (!fx.length || fx[k].date > x.date) return [];
    const f = fx[k].close;
    return [{ ...x, open: x.open / f, high: x.high / f, low: x.low / f, close: x.close / f, adjClose: x.adjClose / f }];
  });
}

/** Letztes bestätigtes Zwischentief unter dem Kurs. */
export function lastLow(b: Bar[], r: Rules): number {
  const last = b[b.length - 1]?.close, lows = swingLows(b, r.trend.swing_days).map(i => b[i].low).filter(x => x < last);
  return lows.length ? lows[lows.length - 1] : NaN;
}

export function realWorld(d: Data, r: Rules, today: string): World {
  const by = new Map(d.values.map(v => [v.name, v]));
  const quote = (n: string) => d.quotes[by.get(n)?.data_symbol ?? ''] as Quote | undefined;
  const fxQuote = (n: string) => { const c = by.get(n)?.currency; return c === 'EUR' ? null : d.quotes[d.fx[c ?? ''] ?? '']; };
  const now = (q: Quote | undefined) => (q ? q.live?.price ?? q.bars[q.bars.length - 1]?.close ?? NaN : NaN);
  const rate = (n: string) => { const q = fxQuote(n); return q === null ? 1 : now(q); };
  const history = Object.fromEntries(d.values.map(v => [v.name, quote(v.name)?.bars ?? []]));
  const prices = Object.fromEntries(d.values.map(v => [v.name, now(quote(v.name)) / rate(v.name)]).filter(x => Number(x[1]) > 0)) as Prices;
  const candidates = d.values.map((v): Candidate => {
    const b = history[v.name], q = quote(v.name), f = rate(v.name);
    const setup: Setup = v.type === 'etf' ? 'sector_etf' : b.length && trendGate(b, 'breakout', r).ok ? 'breakout' : 'pullback';
    const trouble = !q ? 'Noch keine Kursdaten.' : q.error ? 'Der letzte Abruf ist fehlgeschlagen.' : q.problem ?? (Number.isFinite(f) ? null : 'Der Wechselkurs fehlt.');
    return { name: v.name, setup, entry: round(prices[v.name] ?? NaN), stop: round(lastLow(b, r) / f), earnings: q?.earnings ?? null, trouble };
  });
  return {
    real: true, today, ledger: d.ledger, book: readLedger(d.ledger, r), values: d.values, candidates, history, prices, rate,
    euroBars: n => { const q = fxQuote(n); return q === null ? history[n] : toEuro(history[n], q?.bars ?? []); },
    rs: n => { const i = d.quotes[d.bench[by.get(n)?.currency ?? '']]; return i?.bars.length && !i.problem && history[n].length ? relativeStrength(history[n], i.bars, 126) : NaN; },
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
