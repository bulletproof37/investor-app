import type { Fund } from './engine/fundamentals';
import type { Entry } from './engine/ledger';
import type { Bar, Setup, Value } from './engine/types';

/** Alles hier ist erfunden. Die Kurse sind simuliert, laufen aber durch die echte Regel-Engine. */
export const TODAY = '2026-12-22';
const N = 430;

export const DATES: string[] = (() => {
  const out: string[] = [], d = new Date(`${TODAY}T00:00:00Z`);
  while (out.length < N) { if (d.getUTCDay() % 6) out.unshift(d.toISOString().slice(0, 10)); d.setUTCDate(d.getUTCDate() - 1); }
  return out;
})();

type Path = [t: number, level: number][];
function series(seed: number, price: number, path: Path, lastVolume = 1): Bar[] {
  const rnd = (i: number) => { const x = Math.sin(i * 127.1 + seed * 311.7) * 43758.5453; return x - Math.floor(x); };
  const level = (t: number) => {
    const k = Math.max(1, path.findIndex(p => p[0] >= t)), [a, x] = path[k - 1], [b, y] = path[k];
    return x + (y - x) * (t - a) / (b - a);
  };
  const close = DATES.map((_, i) => price * level(i / (N - 1)) * (1 + ((rnd(i) - 0.5) * 0.016 + Math.sin(i * 0.45 + seed) * 0.006) * Math.max(0, Math.min(1, (N - 26 - i) / 15))));
  return DATES.map((date, i) => {
    const o = i ? close[i - 1] : close[0], c = close[i];
    return { date, open: o, close: c, adjClose: c, high: Math.max(o, c) * (1.0005 + 0.002 * rnd(i + 900)), low: Math.min(o, c) * (0.9995 - 0.001 * rnd(i + 1800)), volume: Math.round(1e5 * (i === N - 1 ? lastVolume : 0.7 + 0.6 * rnd(i + 2700))) };
  });
}
const PULL: Path = [[0, 0.62], [0.8, 0.88], [0.93, 0.94], [0.955, 0.985], [0.972, 0.958], [1, 1]];
const BREAK: Path = [[0, 0.62], [0.8, 0.9], [0.94, 0.98], [0.996, 0.982], [1, 1]];
const FALL: Path = [[0, 1.05], [0.72, 1.28], [1, 1]];
const HOLD: Path = [[0, 0.6], [0.85, 0.89], [0.965, 1.02], [1, 1]];
const RISE: Path = [[0, 0.6], [0.9, 0.95], [0.965, 0.98], [1, 1]];

export const INDEX = series(9, 100, [[0, 0.8], [1, 1]]);
const val = (name: string, type: 'stock' | 'etf', sector: string, cluster: string, extra: Partial<Value> = {}): Value =>
  ({ name, type, sector, cluster, isin: 'DEMO', data_symbol: 'DEMO', currency: 'EUR', leverage: 1, tradingview_symbol: null, tr_confirmed: true, ...extra });

export const UNIVERSE: Value[] = [
  val('Beispiel Halbleiter AG', 'stock', 'ki_semiconductors', 'KI-Thema'),
  val('Beispiel Cyber AG', 'stock', 'cybersecurity', 'Cybersecurity'),
  val('Beispiel Pharma ETF', 'etf', 'pharma_healthcare', 'Pharma'),
  val('Beispiel Robotik AG', 'stock', 'robotics_automation', 'KI-Thema'),
  val('Beispiel Chip Inc.', 'stock', 'ki_semiconductors', 'KI-Thema', { us: true }),
  val('Beispiel Defence ETF', 'etf', 'defence', 'Defence', { group: 'defence' }),
  val('Beispiel Biotech AG', 'stock', 'pharma_healthcare', 'Pharma'),
  val('Beispiel Rüstung AG', 'stock', 'defence', 'Defence'),
];

export interface Candidate { name: string; setup: Setup; entry: number; stop: number; earnings: string | null }
export const CANDIDATES: Candidate[] = [
  { name: 'Beispiel Robotik AG', setup: 'pullback', entry: 64.2, stop: 60.8, earnings: '2027-02-11' },
  { name: 'Beispiel Chip Inc.', setup: 'breakout', entry: 188.5, stop: 181.9, earnings: '2026-12-27' },
  { name: 'Beispiel Defence ETF', setup: 'sector_etf', entry: 31.4, stop: 29.9, earnings: null },
  { name: 'Beispiel Biotech AG', setup: 'breakout', entry: 52.6, stop: 49.9, earnings: '2027-03-04' },
  { name: 'Beispiel Rüstung AG', setup: 'pullback', entry: 88.3, stop: 83.5, earnings: null },
];

export const HISTORY: Record<string, Bar[]> = {
  'Beispiel Halbleiter AG': series(1, 156.4, HOLD),
  'Beispiel Cyber AG': series(2, 80.1, RISE),
  'Beispiel Pharma ETF': series(3, 14.55, RISE),
  'Beispiel Robotik AG': series(4, 64.2, PULL),
  'Beispiel Chip Inc.': series(5, 188.5, BREAK, 1.7),
  'Beispiel Defence ETF': series(6, 31.4, PULL),
  'Beispiel Biotech AG': series(7, 52.6, BREAK, 1.6),
  'Beispiel Rüstung AG': series(8, 88.3, FALL),
};
export const PRICES: Record<string, number> = Object.fromEntries(Object.entries(HISTORY).map(([k, b]) => [k, Math.round(b[b.length - 1].close * 100) / 100]));

const fund = (o: Partial<Fund> = {}): Fund => ({ at: TODAY, kind: '', quarter: '2026-09-30', growth: 0.14, income: 80, fcf: 60, eps: 4.1, eps90: 4, net_debt: 90, ebitda: 140, margin: 0.17, roe: 0.19, pe: 24, ...o });
export const FUNDS: Record<string, Fund> = {
  'Beispiel Halbleiter AG': fund({ growth: 0.31, margin: 0.34, net_debt: -50, pe: 38 }), 'Beispiel Cyber AG': fund({ growth: -0.04, eps: 3.5, margin: 0.05, pe: 61 }),
  'Beispiel Robotik AG': fund(), 'Beispiel Chip Inc.': fund({ eps: 3.7, pe: 45 }), 'Beispiel Biotech AG': fund({ income: -20, fcf: -30, pe: null }), 'Beispiel Rüstung AG': fund({ growth: 0.22, pe: 29 }),
};

const D = (i: number) => DATES[i];
/** Abgeschlossener Trade: Stück zu Kurs, Verkäufe als [Tag, Stück, Kurs] */
const past = (t: string, day: number, name: string, cluster: string, setup: Setup, qty: number, limit: number, stop: number, sells: [number, number, number][]): Entry[] => [
  { id: t + 'p', date: D(day), type: 'plan', trade: t, name, cluster, setup, qty, limit, stop },
  { id: t + 'b', date: D(day), type: 'buy', trade: t, qty, price: limit, fee: 1 },
  { id: t + 'c', date: D(day), type: 'stop_confirmed', trade: t },
  ...sells.map(([d, q, price], i): Entry => ({ id: t + 's' + i, date: D(d), type: 'sell', trade: t, qty: q, price, fee: 1 })),
];
export const LEDGER: Entry[] = [
  { id: 'd1', date: D(300), type: 'deposit', amount: 4000 },
  { id: 'd2', date: D(330), type: 'cash_adjust', amount: -40.4 },
  ...past('x1', 304, 'Beispiel Robotik AG', 'KI-Thema', 'pullback', 10, 55, 52, [[325, 4, 60], [341, 6, 62]]),
  ...past('x2', 316, 'Beispiel Chip Inc.', 'KI-Thema', 'breakout', 4, 165, 158, [[322, 4, 158]]),
  ...past('x3', 335, 'Beispiel Defence ETF', 'Defence', 'sector_etf', 30, 27, 25.8, [[362, 30, 28.1]]),
  ...past('x4', 345, 'Beispiel Biotech AG', 'Pharma', 'breakout', 12, 46, 43.5, [[358, 12, 45]]),
  { id: 'r1', date: D(350), type: 'reject', name: 'Beispiel Rüstung AG', text: 'Fällt seit Monaten.' },
  { id: 'r2', date: D(396), type: 'reject', name: 'Beispiel Chip Inc.', text: 'Quartalszahlen zu nah.' },
  { id: 'n1', date: D(359), type: 'note', name: 'Beispiel Biotech AG', text: 'Zu früh verkauft, der Stopp hatte noch gehalten.' },
  { id: 'v1', date: D(398), type: 'violation', name: 'Beispiel Halbleiter AG', text: 'Versuch, den Stopp zu senken. Stopps dürfen nur steigen.' },
  { id: 'p1', date: D(375), type: 'plan', trade: 't1', name: 'Beispiel Halbleiter AG', cluster: 'KI-Thema', setup: 'pullback', qty: 6, limit: 142, stop: 134.5 },
  { id: 'b1', date: D(375), type: 'buy', trade: 't1', qty: 6, price: 142, fee: 1 },
  { id: 's1', date: D(405), type: 'stop', trade: 't1', stop: 139 },
  { id: 'c1', date: D(405), type: 'stop_confirmed', trade: 't1' },
  { id: 'p2', date: D(414), type: 'plan', trade: 't2', name: 'Beispiel Cyber AG', cluster: 'Cybersecurity', setup: 'breakout', qty: 10, limit: 78.4, stop: 74.9 },
  { id: 'b2', date: D(414), type: 'buy', trade: 't2', qty: 10, price: 78.4, fee: 1 },
  { id: 'c2', date: D(414), type: 'stop_confirmed', trade: 't2' },
  { id: 'p3', date: D(412), type: 'plan', trade: 't3', name: 'Beispiel Pharma ETF', cluster: 'Pharma', setup: 'sector_etf', qty: 40, limit: 14.2, stop: 13.4 },
  { id: 'b3', date: D(412), type: 'buy', trade: 't3', qty: 40, price: 14.2, fee: 1 },
  { id: 'c3', date: D(412), type: 'stop_confirmed', trade: 't3' },
  { id: 'i1', date: D(310), type: 'idea', name: 'Beispiel Cyber AG', source: 'Analyst A, Podcast', dir: 'up', mark: 72, currency: 'EUR', until: D(400) },
  { id: 'i2', date: D(340), type: 'idea', name: 'Beispiel Rüstung AG', source: 'Analyst B, Börsenbrief', dir: 'down', mark: 100, currency: 'EUR', until: D(425) },
  { id: 'i3', date: D(415), type: 'idea', name: 'Beispiel Robotik AG', source: 'Analyst A, Podcast', dir: 'up', mark: 63.5, currency: 'EUR', until: '2027-03-10', text: 'Neue Großaufträge.' },
  { id: 'i4', date: D(410), type: 'idea', name: 'Beispiel Rüstung AG', source: 'Analyst B, Börsenbrief', dir: 'down', mark: 90, currency: 'EUR', until: '2027-03-03', text: 'Dann günstig bewertet.' },
  { id: 'i5', date: D(420), type: 'idea', name: 'Beispiel Chip Inc.', source: 'Analyst A, Podcast', dir: 'up', mark: 195, currency: 'EUR', until: '2027-03-17', text: 'Ausbruch auf neues Hoch.' },
];
