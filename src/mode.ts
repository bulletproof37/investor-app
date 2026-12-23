import type { FundVerdict, Mode } from './engine/fundamentals';

const KEY = 'setup-depot.mode', NAMES: Record<Mode, string> = { chart: 'Chart', fund: 'Fundamental', both: 'Beides' };
const HELP: Record<Mode, string> = {
  chart: 'Zählt nur den Chart.',
  fund: 'Zählt nur die Fundamentaldaten. Kaufen kannst du trotzdem erst, wenn auch der Chart passt.',
  both: 'Als Treffer zählt nur, wo Chart und Fundamentaldaten passen. Bei ETFs entscheidet der Chart.',
};
const isMode = (x: unknown): x is Mode => x === 'chart' || x === 'fund' || x === 'both';
const saved = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
const start = saved();
/** Gilt für Dashboard, Suche und Watchlist gemeinsam. */
export const M = { mode: (isMode(start) ? start : 'both') as Mode };
export function setMode(x: string | undefined) {
  if (!isMode(x)) return;
  M.mode = x;
  try { localStorage.setItem(KEY, x); } catch { /* gilt dann bis zum Neuladen */ }
}
export const modeBar = (missing = false) => `<div class="mode"><div class="seg" role="group" aria-label="Wonach soll die App schauen?">${(Object.keys(NAMES) as Mode[]).map(m => `<button data-a="mode" data-m="${m}" aria-pressed="${m === M.mode}">${NAMES[m]}</button>`).join('')}</div><span class="mut">${HELP[M.mode]}${missing ? ' <b class="WARN">Die Fundamentaldaten fehlen noch.</b> Sie kommen mit dem nächsten Abruf.' : ''}</span></div>`;

const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const TONE = { Solide: 'OK', Gemischt: 'WARN', Schwach: 'FAIL', Offen: 'mut', ETF: 'mut' };
/** Linke Spalte und Begründung einer Zeile, je nach Schalter. */
export function verdict(state: string, reason: string, f: FundVerdict): { badge: string; why: string } {
  const cls = state === 'Signal' ? 'OK' : state === 'Gesperrt' ? 'FAIL' : state === 'Ruhig' ? '' : 'WARN';
  const chart = `<span class="${cls}">${state}</span>`, fund = `<span class="${TONE[f.grade]}">${f.grade}</span>`;
  if (M.mode === 'chart') return { badge: chart, why: esc(reason) };
  if (M.mode === 'fund') return { badge: fund, why: `${esc(f.reason)} Chart: ${state}.` };
  return { badge: f.grade === 'ETF' ? chart : `${chart}<br>${fund}`, why: `${esc(reason)}${f.grade === 'ETF' ? '' : ` ${esc(f.reason)}`}` };
}
/** Alle Regeln einzeln, im aufgeklappten Bereich unter dem Chart. */
export function fundDetails(f: FundVerdict): string {
  if (!f.checks.length) return `<p class="mut">${esc(f.reason)}</p>`;
  return `<h3>Fundamentaldaten: ${f.grade}</h3>${f.checks.map(c => `<div class="chk"><b class="${c.ok === null ? 'mut' : c.ok ? 'OK' : 'FAIL'}">${c.ok === null ? 'Offen' : c.ok ? 'Ja' : 'Nein'}</b><p><b>${esc(c.title)}:</b> ${esc(c.text)}</p></div>`).join('')}
<p class="mut">${f.pe ? `KGV ${f.pe.toLocaleString('de-DE', { maximumFractionDigits: 0 })}, nur zur Information. ` : ''}${f.quarter ? `Letzter Quartalsbericht bis ${f.quarter.split('-').reverse().join('.')}. ` : ''}Daten von Yahoo, ohne Gewähr.</p>`;
}
