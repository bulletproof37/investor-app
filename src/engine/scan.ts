import { judgeFund, passes, type Fund, type Grade, type Mode } from './fundamentals';
import { distanceToHigh, relativeStrength, toEuro } from './indicators';
import { judgeChart, type State } from './judge';
import { weekdaysBetween } from './time';
import type { Bar, Rules, Value } from './types';

type RawBar = [string, number, number, number, number, number, number];
interface RawQuote { bars: RawBar[]; currency: string | null; exchange?: string | null; problem: string | null; error: string | null }
export interface Member { symbol: string; name: string; industry?: string; sub?: string; cluster?: string }
export interface RawList { id: string; name: string; source?: string; asOf: string | null; note: string | null; benchmark: string; currency: string; top?: number; sector?: string; cluster?: string; members: Member[] }
export interface Raw { finishedAt: string; request: string | null; lists: RawList[]; clusters: Record<string, string>; fx: Record<string, string>; quotes: Record<string, RawQuote> }

export interface Hit { value: Value; state: State | 'Prüfen'; reason: string; rs: number | null; high: number | null; also: string[] }
export interface ScanList { id: string; name: string; source: string | null; asOf: string | null; note: string | null; top: number | null; total: number; excluded: number; failed: number; signals: number; /** Treffer je Schalterstellung */ counts?: Record<Mode, number>; hits: Hit[] }
export interface Scan { schema: 1; finishedAt: string; request: string | null; lists: ScanList[]; bars: Record<string, RawBar[]> }

const bar = (b: RawBar): Bar => ({ date: b[0], open: b[1], high: b[2], low: b[3], close: b[4], adjClose: b[5], volume: b[6] });

/** [Branche, Thema] aus der groben Einteilung der Indexlisten. */
export function classify(m: Member): [string, string] {
  const i = m.industry ?? '', s = m.sub ?? '';
  if (/^Health/i.test(i)) return ['pharma_healthcare', 'Pharma'];
  if (/^Semiconductor/.test(s)) return ['ki_semiconductors', 'KI-Thema'];
  if (/^Aerospace/.test(s)) return ['defence', 'Defence'];
  const t: [RegExp, string, string][] = [[/^(Information|Technology)/, 'technology', 'Technologie'], [/^Communication/, 'communication', 'Kommunikation'], [/^Financ/, 'financials', 'Finanzen'], [/^Consumer/, 'consumer', 'Konsum'],
    [/^Industrial/, 'industrials', 'Industrie'], [/^Energy/, 'energy', 'Energie'], [/^Utilit/, 'utilities', 'Versorger'], [/^Real/, 'real_estate', 'Immobilien'], [/^(Basic )?Material/, 'materials', 'Rohstoffe']];
  const hit = t.find(x => x[0].test(i));
  return hit ? [hit[1], hit[2]] : ['other', 'Sonstige'];
}

const VENUE: Record<string, string> = { DE: 'XETR', PA: 'EURONEXT', AS: 'EURONEXT', BR: 'EURONEXT', MI: 'MIL', MC: 'BME', HE: 'OMXHEX', ST: 'OMXSTO', OL: 'OSL', L: 'LSE', KS: 'KRX', T: 'TSE', HK: 'HKEX', SZ: 'SZSE', SS: 'SSE', SW: 'SIX', CO: 'OMXCOP', TO: 'TSX', WA: 'GPW', AX: 'ASX', VI: 'VIE' };
/** Nur für Börsen, deren Schreibweise geprüft ist. Sonst null und damit kein Link. */
export function tradingview(symbol: string, exchange?: string | null): string | null {
  const [, base, end] = /^(.*?)(?:\.([A-Z]+))?$/.exec(symbol)!;
  if (!end) { const x = /^Nasdaq/.test(exchange ?? '') ? 'NASDAQ' : exchange === 'NYSE' ? 'NYSE' : null; return x && `${x}:${base.replace('-', '.')}`; }
  if (!VENUE[end]) return null;
  return `${VENUE[end]}:${end === 'L' && base.length === 2 ? base + '.' : end === 'HK' ? base.replace(/^0+/, '') : base.replace('-', '_')}`;
}

/** Stammdaten eines Listenmitglieds. Die Einteilung einer Themenliste ist genauer als die Branche im Index. */
function valueOf(raw: Raw, m: Member): Value {
  const q = raw.quotes[m.symbol], theme = raw.lists.find(l => !l.top && l.members.some(x => x.symbol === m.symbol)), tm = theme?.members.find(x => x.symbol === m.symbol);
  const [sec, clu] = classify(m), sector = sec === 'pharma_healthcare' ? sec : theme?.sector ?? sec, cur = q?.currency ?? null;
  return { name: tm?.name ?? m.name, isin: null, type: 'stock', sector, cluster: tm?.cluster ?? theme?.cluster ?? raw.clusters[m.symbol] ?? clu, data_symbol: m.symbol, currency: cur, leverage: 1, tradingview_symbol: tradingview(m.symbol, q?.exchange), tr_confirmed: false, ...(cur === 'USD' ? { us: true } : {}) };
}
/** Alle durchsuchten Werte einmal, damit neue Ideen sie sofort beim Namen finden. */
export const directory = (raw: Raw): Value[] => [...new Map(raw.lists.flatMap(l => l.members.map(m => [m.symbol, valueOf(raw, m)] as const))).values()].filter(v => v.currency);

/** Treffer der weltweiten Suche, wie fetch/lookup.py sie liefert. */
export interface Found { symbol: string; name: string; exchange: string; currency: string; type: 'stock' | 'etf'; sector: string; industry: string }
const LEVERED = /\b\d+(\.\d+)?x\b|leverag|\bultra(pro|short)?\b|inverse|\bbear\b|\bshort\b(?![- ](term|duration|maturity))/i;
export function fromFound(f: Found, isin: string | null): Value {
  const [sector, cluster] = classify({ symbol: f.symbol, name: f.name, industry: f.sector, sub: f.industry });
  return { name: f.name, isin, type: f.type, sector, cluster, data_symbol: f.symbol, currency: f.currency, leverage: f.type === 'etf' && LEVERED.test(f.name) ? 2 : 1, tradingview_symbol: tradingview(f.symbol, f.exchange), tr_confirmed: false, ...(f.currency === 'USD' ? { us: true } : {}) };
}

const byStrength = (a: Hit, b: Hit) => (b.rs ?? -1e9) - (a.rs ?? -1e9);
/** Bei Indizes die stärksten passenden Treffer, bei Themen alle Werte mit den passenden zuerst. */
export function pickHits(l: Pick<ScanList, 'top' | 'hits'>, mode: Mode, grade: (h: Hit) => Grade): Hit[] {
  const fits = (h: Hit) => h.state !== 'Prüfen' && passes(mode, h.state, grade(h));
  if (l.top) return l.hits.filter(fits).sort(byStrength).slice(0, l.top);
  const chart = ['Signal', 'Prüfen', 'Ruhig', 'Gesperrt'], fund = ['Solide', 'Gemischt', 'Offen', 'Schwach'];
  const rank = (h: Hit) => (mode === 'fund' ? fund.indexOf(grade(h)) : chart.indexOf(h.state));
  return [...l.hits].sort((a, b) => Number(fits(b)) - Number(fits(a)) || rank(a) - rank(b) || byStrength(a, b));
}

export function scan(raw: Raw, r: Rules, today: string, funds: Record<string, Fund> = {}): Scan {
  const grade = (h: Hit) => judgeFund('stock', funds[h.value.data_symbol!], r, today).grade;
  const bars = new Map(Object.entries(raw.quotes).map(([s, q]) => [s, q.bars.map(bar)]));
  const get = (s: string) => bars.get(s) ?? [];
  const themes = raw.lists.filter(l => !l.top), shown = new Set(themes.flatMap(l => l.members.map(m => m.symbol)));
  const lists = raw.lists.map((l): ScanList => {
    const index = raw.quotes[l.benchmark], idx = index && !index.error && !index.problem ? get(l.benchmark) : [];
    const all = l.members.map((m): Hit => {
      const q = raw.quotes[m.symbol], b = get(m.symbol), last = b[b.length - 1];
      const value = valueOf(raw, m), sector = value.sector, cur = value.currency;
      const also = raw.lists.filter(x => x.id !== l.id && x.members.some(y => y.symbol === m.symbol)).map(x => x.name);
      const trouble = !q || q.error ? 'Kein Abruf möglich.' : q.problem ?? (!last ? 'Keine Kursdaten.' : weekdaysBetween(last.date, today) > r.data.max_stale_weekdays ? 'Kurse sind veraltet.' : null);
      if (trouble) return { value, state: 'Prüfen', reason: trouble, rs: null, high: null, also };
      const mine = cur === l.currency ? b : l.currency === 'EUR' ? toEuro(b, get(raw.fx[cur ?? ''] ?? '')) : [];
      const rs = mine.length && idx.length ? relativeStrength(mine, idx, 126) : NaN;
      const j = judgeChart(b, 'stock', sector, r);
      return { value, state: j.state, reason: j.reason, rs: Number.isFinite(rs) ? rs : null, high: distanceToHigh(b), also };
    });
    const pool = all.filter(h => h.value.sector !== 'pharma_healthcare'), sig = pool.filter(h => h.state === 'Signal');
    const modes: Mode[] = ['chart', 'fund', 'both'], free = l.top ? pool.filter(h => !shown.has(h.value.data_symbol!)) : pool;
    const hits = l.top ? [...new Set(modes.flatMap(m => pickHits({ top: l.top!, hits: free }, m, grade)))].sort(byStrength) : pickHits({ top: null, hits: pool }, 'chart', grade);
    const counts = Object.fromEntries(modes.map(m => [m, pool.filter(h => h.state !== 'Prüfen' && passes(m, h.state, grade(h))).length])) as Record<Mode, number>;
    if (l.top) hits.forEach(h => shown.add(h.value.data_symbol!));
    return { id: l.id, name: l.name, source: l.source ?? null, asOf: l.asOf, note: l.note, top: l.top ?? null, total: all.length, excluded: all.length - pool.length, failed: pool.filter(h => h.state === 'Prüfen').length, signals: sig.length, counts, hits };
  });
  const need = new Set(lists.flatMap(l => l.hits.map(h => h.value.data_symbol!)));
  return { schema: 1, finishedAt: raw.finishedAt, request: raw.request, lists, bars: Object.fromEntries([...need].map(s => [s, raw.quotes[s]?.bars ?? []])) };
}

export function parseScan(text: string): Scan {
  const x = JSON.parse(text) as Scan;
  if (x?.schema !== 1 || !Array.isArray(x.lists) || typeof x.bars !== 'object' || !x.lists.every(l => typeof l.name === 'string' && Array.isArray(l.hits) && l.hits.every(h => typeof h.value?.name === 'string' && typeof h.value.data_symbol === 'string')))
    throw new Error('scan.json hat ein unbekanntes Format');
  return x;
}
export const scanBars = (s: Scan, symbol: string) => (s.bars[symbol] ?? []).map(bar);
