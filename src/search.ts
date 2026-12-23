import { drawChart, lineButtons, type LineKey } from './chart';
import { pct } from './engine/evaluate';
import { scanBars, type Scan } from './engine/scan';
import type { Value } from './engine/types';

const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const day = (d: string) => d.split('-').reverse().join('.');
const Q = { list: '', open: '' };
export const searchPick = (id: string) => { Q.list = id; Q.open = ''; };
export const searchOpen = (symbol: string) => { Q.open = Q.open === symbol ? '' : symbol; };
export const searchClose = () => { Q.open = ''; };

export function search(s: Scan | null, watched: Value[], bar: string, busy: boolean, scanning: boolean, ideas: Set<string | null> = new Set()): string {
  const wait = scanning ? '<p class="mut">Die Suche läuft noch. Neue Treffer erscheinen hier von selbst.</p>' : '';
  if (!s) return `<h2>Noch kein Suchergebnis</h2><p>Die Suche läuft an jedem Börsentag nach US-Schluss und nach jedem Klick auf „Kurse jetzt aktualisieren“.</p>${bar}${wait}`;
  const l = s.lists.find(x => x.id === Q.list) ?? s.lists[0], have = new Set(watched.map(v => v.data_symbol));
  const facts = [`${l.total} Werte geprüft`, l.excluded ? `${l.excluded} Gesundheitswerte ausgeschlossen` : '', l.failed ? `${l.failed} ohne gültige Kurse` : ''].filter(Boolean).join(', ');
  return `<h2>${esc(l.name)}: ${l.signals} mit Chartsignal</h2>${bar}${wait}
<div class="acts" role="group" aria-label="Liste wählen">${s.lists.map(x => `<button data-a="s-list" data-id="${esc(x.id)}" aria-pressed="${x === l}"${x === l ? ' class="pri"' : ''}>${esc(x.name)} (${x.signals})</button>`).join('')}</div>
<p class="mut">${facts}. ${l.top ? `Gezeigt werden höchstens die ${l.top} stärksten Werte mit Chartsignal, die nicht schon in einer Themenliste stehen.` : 'Gezeigt werden alle Werte, die mit Chartsignal zuerst.'} Ein Chartsignal ist keine Empfehlung.${l.source && /^https:\/\//.test(l.source) ? ` Mitglieder: <a href="${esc(l.source)}" target="_blank" rel="noopener noreferrer" style="color:inherit">Wikipedia</a>${l.asOf ? `, Stand ${day(l.asOf)}` : ''}.` : ''}${l.note ? ` <b class="WARN">${esc(l.note)}</b>` : ''}</p>
${l.hits.map(h => {
    const v = h.value, sym = v.data_symbol!, b = s.bars[sym] ?? [], last = b[b.length - 1], prev = b[b.length - 2], open = Q.open === sym;
    const cls = h.state === 'Signal' ? 'OK' : h.state === 'Gesperrt' ? 'FAIL' : h.state === 'Ruhig' ? '' : 'WARN', ch = last && prev ? last[4] / prev[4] - 1 : NaN;
    return `<div class="row"><span class="st ${cls}">${h.state}</span><div><b>${esc(v.name)}</b> <span class="mut">${esc(v.cluster)}${h.also.length ? ', auch in ' + esc(h.also.join(', ')) : ''}${ideas.has(sym) ? ', <b>mit deiner Idee</b>' : ''}</span><br><span class="mut">${esc(h.reason)}</span></div>
<div>${last ? `<b>${last[4].toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${esc(v.currency ?? '')}</b>${Number.isFinite(ch) ? ` ${ch < 0 ? '−' : '+'}${pct(Math.abs(ch))}` : ''}<br><span class="mut">Schluss ${day(last[0])}</span>` : ''}</div>
<div><b>${h.rs === null ? 'keine Angabe' : `${h.rs < 0 ? '−' : '+'}${Math.abs(h.rs).toFixed(0)} Punkte`}</b><br><span class="mut">zum Index in 6 Monaten${h.high === null ? '' : `, ${pct(Math.abs(h.high))} unter Hoch`}</span></div>
<div class="acts" style="flex:none;margin:0">${last ? `<button data-a="s-open" data-id="${esc(sym)}" aria-expanded="${open}" aria-label="Chart zu ${esc(v.name)}">${open ? 'Schließen' : 'Chart'}</button>` : ''}${have.has(sym) ? '<span class="mut" style="align-self:center">Auf der Watchlist</span>' : `<button data-a="s-watch" data-id="${esc(sym)}" aria-label="${esc(v.name)} beobachten"${busy ? ' disabled' : ''}>Beobachten</button>`}</div></div>
${open ? `<div style="padding:14px 0"><div id="s-chart" style="height:460px" role="img" aria-label="Kerzenchart ${esc(v.name)}"></div><div class="lns" role="group" aria-label="Linien im Chart" id="s-lines"></div>${v.tradingview_symbol ? `<div class="acts"><a class="btn" style="text-decoration:none" target="_blank" rel="noopener noreferrer" href="https://de.tradingview.com/chart/?symbol=${encodeURIComponent(v.tradingview_symbol)}">In TradingView öffnen</a></div>` : ''}<p class="mut">Chart: <a href="https://www.tradingview.com/" target="_blank" rel="noopener noreferrer" style="color:inherit">TradingView Lightweight Charts</a></p></div>` : ''}`;
  }).join('') || '<p>Heute gibt es hier keine Treffer.</p>'}`;
}
export function searchPaint(s: Scan | null, on: Record<LineKey, boolean>) {
  const box = document.getElementById('s-chart');
  if (!box || !s) return;
  document.getElementById('s-lines')!.innerHTML = lineButtons(on);
  drawChart(box, scanBars(s, Q.open), NaN, NaN, on);
}
export const findHit = (s: Scan | null, symbol: string) => s?.lists.flatMap(l => l.hits).find(h => h.value.data_symbol === symbol)?.value;
