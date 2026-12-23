import { sma } from './indicators';
import { daysBetween } from './time';
import type { Bar, Rules, Value } from './types';

/** Rohwerte aus fetch/fundamentals.py. null heißt unbekannt. */
export interface Fund {
  at: string; kind: '' | 'bank' | 'heavy'; quarter: string | null; growth: number | null; income: number | null; fcf: number | null;
  eps: number | null; eps90: number | null; net_debt: number | null; ebitda: number | null; margin: number | null; roe: number | null; pe: number | null;
}
export type Grade = 'Solide' | 'Gemischt' | 'Schwach' | 'Offen' | 'ETF';
export interface FundCheck { title: string; /** null: Daten fehlen */ ok: boolean | null; text: string }
export interface FundVerdict { grade: Grade; reason: string; checks: FundCheck[]; pe: number | null; quarter: string | null }

const share = (x: number) => `${(x * 100).toLocaleString('de-DE', { maximumFractionDigits: Math.abs(x) < 0.0995 ? 1 : 0 }).replace(/^-0$/, '0').replace('-', '−')} %`;
const signed = (x: number) => (x > 0 ? '+' : '') + share(x);
const times = (x: number) => `${x.toLocaleString('de-DE', { maximumFractionDigits: 1 })}-Fache`;

/** Fünf Ja-Nein-Regeln, keine Punktzahl. Fehlende Daten gelten nie als bestanden. */
export function judgeFund(type: Value['type'], f: Fund | null | undefined, r: Rules, today: string): FundVerdict {
  const g = r.fundamentals, none = { checks: [], pe: null, quarter: null };
  if (type === 'etf') return { grade: 'ETF', reason: 'Bei ETFs zählt nur der Chart.', ...none };
  if (!f) return { grade: 'Offen', reason: 'Noch keine Fundamentaldaten.', ...none };
  if (daysBetween(f.at.slice(0, 10), today) > g.max_age_days) return { grade: 'Offen', reason: 'Die Fundamentaldaten sind veraltet.', ...none };
  const checks: FundCheck[] = [], add = (title: string, ok: boolean | null, text: string) => checks.push({ title, ok, text: ok === null ? 'Daten fehlen' : text });
  add('Wächst', f.growth === null ? null : f.growth > 0, `Umsatz ${signed(f.growth ?? 0)} gegenüber dem Vorjahresquartal`);
  // Banken und Firmen mit teuren Netzen oder Gebäuden: Der freie Geldzufluss sagt dort wenig aus
  const cash = f.kind === '', earns = f.income === null ? null : f.income <= 0 ? false : !cash ? true : f.fcf === null ? null : f.fcf > 0;
  add('Verdient Geld', earns, f.income !== null && f.income <= 0 ? 'macht Verlust' : !cash ? 'macht Gewinn' : earns ? 'Gewinn und freier Geldzufluss sind positiv' : 'gibt mehr Geld aus, als hereinkommt');
  const rev = f.eps === null || f.eps90 === null || f.eps90 === 0 ? null : (f.eps - f.eps90) / Math.abs(f.eps90);
  add('Prognose hält', rev === null ? null : rev >= -g.revision_drop - 1e-9, `Gewinnschätzung ${signed(rev ?? 0)} in 90 Tagen`);
  if (f.kind !== 'bank') {
    const max = f.kind === 'heavy' ? g.debt_max_heavy : g.debt_max, d = f.net_debt, e = f.ebitda;
    add('Schulden tragbar', d === null ? null : d <= 0 ? true : e === null ? null : e > 0 && d / e <= max, d !== null && d <= 0 ? 'mehr Cash als Schulden' : e !== null && e <= 0 ? 'Schulden ohne laufenden Gewinn' : `das ${times((d ?? 0) / (e || 1))} des Jahresgewinns vor Zinsen, Steuern und Abschreibungen, höchstens das ${times(max)}`);
    add('Rentabel', f.margin === null ? null : f.margin >= g.margin_min, `${share(f.margin ?? 0)} vom Umsatz bleiben als Betriebsgewinn, mindestens ${share(g.margin_min)}`);
  } else add('Rentabel', f.roe === null ? null : f.roe >= g.roe_min, `${share(f.roe ?? 0)} Eigenkapitalrendite, mindestens ${share(g.roe_min)}`);
  const bad = checks.filter(c => c.ok === false), gap = checks.filter(c => c.ok === null), loss = f.income !== null && f.income <= 0;
  const grade: Grade = loss || bad.length > 1 ? 'Schwach' : gap.length ? 'Offen' : bad.length ? 'Gemischt' : 'Solide';
  const list = (l: FundCheck[]) => l.map(c => `${c.title}: ${c.text}`).join('. ') + '.';
  return { grade, checks, pe: f.pe !== null && f.pe > 0 ? f.pe : null, quarter: f.quarter, reason: grade === 'Solide' ? `Alle ${checks.length} Regeln erfüllt.` : grade === 'Offen' ? list([...bad, ...gap]) : list(bad) };
}

export type Mode = 'chart' | 'fund' | 'both';
/** Kaufseite: Bei „Beides“ müssen beide passen. ETFs haben keine Fundamentaldaten, dort entscheidet der Chart. */
export const passes = (mode: Mode, state: string, grade: Grade) => {
  const chart = state === 'Signal', fund = grade === 'Solide';
  return mode === 'chart' ? chart : mode === 'fund' ? fund : chart && (fund || grade === 'ETF');
};

/** Hinweise für Werte im Depot. Bei „Beides“ genügt einer, damit keine Warnung untergeht. */
export function sellReasons(mode: Mode, bars: Bar[], v: FundVerdict): string[] {
  const c = bars.map(b => b.close), out: string[] = [];
  if (mode !== 'fund' && c.length >= 200) {
    const slow = sma(c, 200);
    if (c[c.length - 1] < slow && sma(c, 50) < slow) out.push('Kurs und 50-Tage-Linie liegen unter der 200-Tage-Linie.');
  }
  if (mode !== 'chart' && v.grade === 'Schwach') out.push(`Fundamentaldaten schwach. ${v.reason}`);
  return out;
}

export function parseFunds(text: string): Record<string, Fund> {
  const x = JSON.parse(text) as { schema?: number; values?: Record<string, Fund> };
  if (x?.schema !== 1 || typeof x.values !== 'object' || !x.values) throw new Error('fundamentals.json hat ein unbekanntes Format');
  const n = ['growth', 'income', 'fcf', 'eps', 'eps90', 'net_debt', 'ebitda', 'margin', 'roe', 'pe'] as const;
  return Object.fromEntries(Object.entries(x.values).filter(([, f]) => typeof f?.at === 'string' && /^\d{4}-\d\d-\d\d/.test(f.at) && n.every(k => f[k] === null || Number.isFinite(f[k]))));
}
