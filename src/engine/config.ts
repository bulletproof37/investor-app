import { load } from 'js-yaml';
import type { Rules, Value } from './types';

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

const NUMBERS: Record<string, string[]> = {
  risk: ['per_trade', 'per_trade_min', 'per_trade_max', 'total_max', 'cash_reserve', 'position_max'],
  fees: ['per_order', 'warn_round_trip', 'warn_partial_sale'],
  trend: ['min_history', 'slope_days', 'swing_days', 'higher_low_max_age', 'breakout_days', 'breakout_volume'],
  cluster: ['warn', 'high', 'shock', 'correlation_days', 'correlation_warn'],
  take_profit: ['days_without_high', 'rejection_days', 'rejections', 'rejection_near', 'rejection_close', 'ema_flat_days', 'ema_flat'],
  ideas: ['expire_days', 'watch_days', 'near', 'min_sample'],
  journal: ['min_sample'],
  fundamentals: ['revision_drop', 'debt_max', 'debt_max_heavy', 'margin_min', 'roe_min', 'max_age_days'],
  data: ['max_stale_weekdays', 'earnings_warn_days'],
};

/** Bricht bei fehlenden oder unsinnigen Werten ab, statt still mit falschen Grenzen zu rechnen. */
export function parseRules(text: string): Rules {
  const x = load(text);
  if (!isObj(x) || x.schema !== 1) throw new Error('rules.yaml: unbekannte Schemaversion');
  for (const [group, keys] of Object.entries(NUMBERS)) {
    const g = x[group];
    if (!isObj(g)) throw new Error(`rules.yaml: Abschnitt ${group} fehlt`);
    for (const k of keys) if (typeof g[k] !== 'number' || !(g[k] >= 0)) throw new Error(`rules.yaml: ${group}.${k} ist keine gültige Zahl`);
  }
  if (!isObj(x.explain)) throw new Error('rules.yaml: Abschnitt explain fehlt');
  const r = x as unknown as Rules;
  if (r.risk.per_trade_min > r.risk.per_trade || r.risk.per_trade > r.risk.per_trade_max || r.risk.per_trade_max > r.risk.total_max)
    throw new Error('rules.yaml: Risikogrenzen widersprechen sich');
  return r;
}

/** Vergleichsindex je Währung, z. B. USD → SPY. */
export function parseBenchmarks(text: string): Record<string, string> {
  const x = load(text);
  if (!isObj(x) || !isObj(x.benchmarks)) throw new Error('universe.yaml: Abschnitt benchmarks fehlt');
  return x.benchmarks as Record<string, string>;
}

/** Prüft Aufbau und Prüfziffer, damit ein Tippfehler auffällt. */
export function validIsin(x: string): boolean {
  if (!/^[A-Z]{2}[A-Z0-9]{9}\d$/.test(x)) return false;
  const d = [...x].map(c => parseInt(c, 36)).join('');
  return [...d].reverse().reduce((a, c, i) => { const n = Number(c) * (i % 2 ? 2 : 1); return a + (n > 9 ? n - 9 : n); }, 0) % 10 === 0;
}

/** Hängt einen Wert aus der Suche an die Watchlist an, zunächst nur zum Beobachten. */
export function addValue(text: string, v: Value): string {
  const all = parseUniverse(text);
  if (all.some(x => x.data_symbol === v.data_symbol)) return text;
  if (all.some(x => x.name === v.name)) throw new Error(`${v.name} gibt es in der Watchlist schon mit einem anderen Kürzel`);
  const q = (x: string | null) => JSON.stringify(x);
  const out = `${text.trimEnd()}\n  - { name: ${q(v.name)}, isin: ${v.isin && validIsin(v.isin) ? v.isin : null}, type: ${v.type}, sector: ${q(v.sector)}, cluster: ${q(v.cluster)}, data_symbol: ${q(v.data_symbol)}, currency: ${q(v.currency)}, leverage: ${v.leverage}, tradingview_symbol: ${q(v.tradingview_symbol)}, tr_confirmed: false${v.us ? ', us: true' : ''} }\n`;
  if (parseUniverse(out).length !== all.length + 1) throw new Error('Der Wert konnte nicht eingetragen werden');
  return out;
}

/** Setzt in universe.yaml genau einen Wert auf freigegeben. Kommentare und Reihenfolge bleiben erhalten. */
export function confirmValue(text: string, name: string, isin?: string): string {
  const v = parseUniverse(text).find(x => x.name === name);
  if (!v) throw new Error(`${name} steht nicht in der Watchlist`);
  const lines = text.split('\n'), hit = lines.flatMap((l, i) => (l.includes(`name: ${JSON.stringify(name)},`) ? [i] : []));
  if (hit.length !== 1) throw new Error(`${name} ist in universe.yaml nicht eindeutig zu finden`);
  if (!v.isin) {
    if (!isin || !validIsin(isin)) throw new Error('Bitte die ISIN aus Trade Republic eingeben, zum Beispiel DE0007030009.');
    if (parseUniverse(text).some(x => x.isin === isin)) throw new Error('Diese ISIN gehört schon zu einem anderen Wert der Watchlist.');
    lines[hit[0]] = lines[hit[0]].replace('isin: null', `isin: ${isin}`);
  }
  lines[hit[0]] = lines[hit[0]].replace('tr_confirmed: false', 'tr_confirmed: true');
  const out = lines.join('\n');
  if (!parseUniverse(out).find(x => x.name === name)!.tr_confirmed) throw new Error('Freigabe konnte nicht eingetragen werden');
  return out;
}

export function parseFx(text: string): Record<string, string> {
  const x = load(text);
  if (!isObj(x) || !isObj(x.fx)) throw new Error('universe.yaml: Abschnitt fx fehlt');
  return x.fx as Record<string, string>;
}

export function parseUniverse(text: string): Value[] {
  const x = load(text);
  if (!isObj(x) || x.schema !== 1 || !Array.isArray(x.values)) throw new Error('universe.yaml: unbekanntes Format');
  return x.values.map((v: unknown, i) => {
    if (!isObj(v) || typeof v.name !== 'string' || !['stock', 'etf'].includes(v.type as string) || typeof v.sector !== 'string'
      || typeof v.cluster !== 'string' || typeof v.leverage !== 'number' || typeof v.tr_confirmed !== 'boolean')
      throw new Error(`universe.yaml: Eintrag ${i + 1} ist unvollständig`);
    if (v.tr_confirmed && (!v.isin || !v.data_symbol || !v.currency)) throw new Error(`universe.yaml: ${v.name} ist bestätigt, aber ISIN, Datensymbol oder Währung fehlt`);
    return v as unknown as Value;
  });
}
