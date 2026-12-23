import { trendGate } from './gate';
import type { FundVerdict } from './fundamentals';
import { correlation } from './indicators';
import type { Book } from './ledger';
import { assets, clusters, depotValue, openRisk, type Prices } from './risk';
import { positionSize, type Size } from './sizing';
import { daysBetween, usOpenInBerlin, weekdaysBetween } from './time';
import type { Bar, Check, Rules, Setup, Status, Value } from './types';

export interface Input {
  name: string; value: Value | undefined; setup: Setup; bars: Bar[]; entry: number; stop: number; riskPct: number;
  /** null: kein Termin bekannt */ earnings: string | null; today: string;
  book: Book; prices: Prices; history: Record<string, Bar[]>; universe: Value[];
  /** Bekannter Mangel der Kursdaten, z. B. fehlgeschlagener Abruf */ trouble?: string | null;
  fund?: FundVerdict;
}
export interface Evaluation { checks: Check[]; blocked: boolean; size: Size; depot: number; totalRisk: number; clusterShare: number; needsClusterAck: boolean }

export const pct = (x: number, d = 1) => (x * 100).toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d }) + ' %';

const badBars = (b: Bar[]) => b.some((x, i) => ![x.open, x.high, x.low, x.close, x.adjClose].every(v => Number.isFinite(v) && v > 0)
  || !Number.isFinite(x.volume) || x.high < x.low || x.high < x.close || x.low > x.close || (i > 0 && x.date <= b[i - 1].date));

/**
 * Prüft einen Kandidaten gegen alle Regeln. Gewichtet nichts und empfiehlt nichts.
 * Texte enthalten bewusst keine Eurobeträge oder Stückzahlen aus dem Depot.
 */
export function evaluate(i: Input, r: Rules): Evaluation {
  const { value: v, book, prices } = i, checks: Check[] = [];
  const add = (id: string, blocking: boolean, status: Status, title: string, result: string) =>
    checks.push({ id, status, title, result, why: r.explain[id] ?? '', blocking });

  const planned = book.planned.reduce((a, p) => a + p.qty * p.limit + r.fees.per_order, 0);
  const depot = depotValue(book, prices), risk = openRisk(book.positions, book.planned, r);
  const size = positionSize({ depot, cash: book.cash - planned, openRisk: risk, entry: i.entry, stop: i.stop, riskPct: i.riskPct }, r);

  const last = i.bars[i.bars.length - 1], age = last ? weekdaysBetween(last.date, i.today) : Infinity;
  const broken = !last || badBars(i.bars), stale = age > r.data.max_stale_weekdays, future = !!last && last.date > i.today;
  add('data', true, broken || stale || future || i.trouble ? 'FAIL' : 'OK', 'Aktuelle Kurse', !last ? 'Keine Kursdaten vorhanden.' : broken || future ? 'Die Kursdaten sind fehlerhaft.' : i.trouble ? i.trouble : stale ? `Letzter Kurs ist ${age} Handelstage alt.` : `Stand ${last.date.split('-').reverse().join('.')}.`);

  const uni = !v ? 'Steht nicht im Universum.' : !v.tr_confirmed ? 'Wird nur beobachtet, noch nicht freigegeben.' : v.leverage !== 1 ? 'Hebelprodukte sind nicht erlaubt.'
    : (v.type === 'etf') !== (i.setup === 'sector_etf') ? 'Setup passt nicht zum Wertpapiertyp.' : '';
  add('universe', true, uni ? 'FAIL' : 'OK', 'Freigegebener Wert', uni || 'Steht im Universum, Long und ohne Hebel.');
  const pharma = v?.sector === 'pharma_healthcare';
  add('pharma', true, pharma && v!.type !== 'etf' ? 'FAIL' : 'OK', 'Pharma nur als ETF', !pharma ? 'Nicht betroffen.' : v!.type === 'etf' ? 'Ist ein ETF.' : 'Das ist eine Pharma-Einzelaktie.');

  const g = broken ? { ok: false, trend: false, reasons: ['Ohne gültige Kurse nicht prüfbar.'] } : trendGate(i.bars, i.setup, r);
  add('trend', true, g.ok ? 'OK' : 'FAIL', 'Kein fallender Chart', g.reasons.join(' '));
  add('stop', true, size.valid ? 'OK' : 'FAIL', 'Stopp vor dem Einstieg', size.valid ? `Stopp liegt ${pct(1 - i.stop / i.entry)} unter dem Einstieg.` : 'Der Stopp muss über null und unter dem Einstieg liegen.');

  const held = [...book.positions, ...book.planned].map(p => p.name);
  const twin = v?.group ? i.universe.find(u => u.group === v.group && u.name !== v.name && held.includes(u.name)) : undefined;
  const kept = book.holdings.some(h => h.name === i.name);
  add('duplicate', true, held.includes(i.name) || twin || kept ? 'FAIL' : 'OK', 'Nicht doppelt kaufen', kept ? 'Liegt schon als langfristiger Bestand im Depot.' : held.includes(i.name) ? 'Die Position ist bereits offen oder geplant.' : twin ? `${twin.name} aus derselben ETF-Gruppe ist schon offen.` : 'Noch keine offene Position.');

  const totalRisk = risk + size.maxLoss;
  if (size.valid) add('total', true, size.qty ? 'OK' : 'FAIL', 'Gesamtrisiko', size.qty ? `Danach ${pct(totalRisk / depot, 2)} von höchstens ${pct(r.risk.total_max, 2)}.` : `Position für dieses Depot zu groß. Grenze: ${size.limit}.`);

  const cl = v ? (clusters(assets(book), book.planned, prices)[v.cluster] ?? 0) + size.cost : 0, share = cl / depot;
  const lump = size.qty > 0 && share >= r.cluster.warn;
  if (size.qty) {
    const over = 2 * r.fees.per_order / size.cost > r.fees.warn_round_trip;
    add('fees', false, over ? 'WARN' : 'OK', 'Gebühren', `Kauf und Verkauf kosten ${over ? 'mehr als' : 'höchstens'} ${pct(r.fees.warn_round_trip, 0)} des Einsatzes.`);
    if (v) add('cluster', false, lump ? 'WARN' : 'OK', share >= r.cluster.high ? 'Hohes Klumpenrisiko' : 'Klumpenrisiko', `${v.cluster} danach ${pct(share)} des Depots. Minus ${pct(r.cluster.shock, 0)} darin kosten ${pct(share * r.cluster.shock)} des Depots.`);
  }
  const f = i.fund;
  if (f && f.grade !== 'ETF') add('fundamentals', false, f.grade === 'Solide' ? 'OK' : 'WARN', 'Fundamentaldaten', `${f.grade === 'Offen' ? 'Kein Urteil' : f.grade}. ${f.reason}${f.pe ? ` KGV ${f.pe.toLocaleString('de-DE', { maximumFractionDigits: 0 })}, nur zur Information.` : ''}`);
  const twins = assets(book).map(p => ({ n: p.name, c: i.history[p.name] && !broken ? correlation(i.bars, i.history[p.name], r.cluster.correlation_days) : NaN })).filter(x => x.c >= r.cluster.correlation_warn);
  add('correlation', false, twins.length ? 'WARN' : 'OK', 'Gleichlauf', twins.length ? `Läuft stark mit: ${twins.map(x => x.n).join(', ')}.` : 'Kein starker Gleichlauf mit offenen Positionen.');
  if (v?.type !== 'etf') {
    const d = i.earnings ? daysBetween(i.today, i.earnings) : null, near = d !== null && d >= 0 && d <= r.data.earnings_warn_days;
    const unknown = d === null || d < 0;
    add('earnings', false, unknown || near ? 'WARN' : 'OK', 'Quartalszahlen', unknown ? 'Termin unbekannt.' : near ? (d === 0 ? 'Heute.' : `In ${d} Tagen.`) : `Keine in den nächsten ${r.data.earnings_warn_days} Tagen.`);
  }
  if (v?.us && v.type === 'stock') add('us_hours', false, 'WARN', 'US-Handelszeit', `Erst ab ${usOpenInBerlin(i.today)} Uhr und nur mit Limit.`);

  return { checks, blocked: checks.some(c => c.blocking && c.status === 'FAIL'), size, depot, totalRisk, clusterShare: share, needsClusterAck: lump };
}
