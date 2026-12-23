import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
import './style.css';
import rulesText from '../config/rules.yaml?raw';
import { drawChart, lineButtons, LINES, type LineKey } from './chart';
import * as demo from './demo';
import { parseRules, validIsin } from './engine/config';
import { evaluate, pct } from './engine/evaluate';
import { trendGate } from './engine/gate';
import { ideaState, readIdeas, type IdeaState } from './engine/ideas';
import { readLedger, type Entry } from './engine/ledger';
import { findHit, search, searchClose, searchOpen, searchPaint, searchPick } from './search';
import { foundValues, hitList, I, ideaEntry, ideaReset, ideasPage, localHits, markText } from './ideas';
import { append, approve, closeSettings, followPrices, live, load, loadNames, lookup, observe, refreshBar, watchlist, watchlistClick, watchlistPaint, watchlistStart } from './watchlist';
import { stopTouched, takeProfitReasons } from './engine/positions';
import { assets, clusters, depotValue, giveBack, openRisk } from './engine/risk';
import { weekdaysBetween } from './engine/time';
import { download, exportFile, J, journalPage, journalReset, percent } from './journal';
import { judgeFund, passes, sellReasons } from './engine/fundamentals';
import { M, modeBar, setMode } from './mode';
import { legend, legendState } from './legend';
import { book as booking, bookings, num } from './bookings';
import { dayChange, demoWorld, depotDay, native, realWorld, type World } from './world';

const rules = parseRules(rulesText);
const COLORS: Record<string, string> = { 'KI-Thema': '#0a84ff', Cybersecurity: '#e0560a', Pharma: '#249a4f', Defence: '#a855c7', Konsum: '#e0a100', Luftfahrt: '#0e9f9f', 'Big Tech': '#e0609a' };
const LABEL: Record<string, string> = { pullback: 'Pullback', breakout: 'Breakout', sector_etf: 'Sektor-ETF' };

const S = {
  ledger: [...demo.LEDGER] as Entry[],
  form: { name: '', entry: '', stop: '', risk: rules.risk.per_trade },
  ack: false, showQty: false, rejecting: false, msg: '', amounts: false, busy: false,
  lines: { s20: false, s50: true, s200: true, fib: true, zone: true, vol: true } as Record<LineKey, boolean>,
};
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const eur = (x: number) => x.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
const de = (x: number) => (Number.isFinite(x) ? String(x).replace('.', ',') : '');
const berlin = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });

let w: World;
/** Mit Verbindung nur echte Daten, ohne Verbindung nur Demo. */
const world = (): World => { const d = live().data; return d ? realWorld(d, rules, berlin()) : demoWorld(S.ledger, rules); };
const candidate = () => w.candidates.find(c => c.name === S.form.name) ?? w.candidates[0];
const choose = (name: string) => {
  const c = w.candidates.find(x => x.name === name) ?? w.candidates[0];
  S.form = { ...S.form, name: c.name, entry: de(c.entry), stop: de(c.stop) };
  S.ack = S.rejecting = S.showQty = false;
};
const check = (name: string, entry: number, stop: number, riskPct: number) => {
  const c = w.candidates.find(x => x.name === name)!;
  return evaluate({ ...c, entry, stop, riskPct, value: w.values.find(v => v.name === name), bars: w.history[name], today: w.today, book: w.book, prices: w.prices, history: w.history, universe: w.values, fund: w.fund(name) }, rules);
};
/** Speichert Buchungen: in der Demo nur im Speicher, sonst in investor-data. */
async function commit(add: Record<string, unknown>[], msg: string, done: () => void = () => {}) {
  if (S.busy) return;
  const entries = add.map(e => ({ id: crypto.randomUUID(), date: w.today, ...e }) as Entry);
  S.busy = true;
  try {
    if (w.real) { $('msg').textContent = 'Wird gespeichert …'; await append(entries, rules); }
    else { const next = [...S.ledger, ...entries]; if (readLedger(next, rules).cash < 0) throw new Error('Dafür reicht das Cash nicht.'); S.ledger = next; }
    S.msg = msg + (w.real ? '' : ' Im Demomodus gilt das nur bis zum Neuladen.'); done();
  } catch (e) {
    const t = e instanceof Error ? e.message : String(e);
    S.msg = 'Nicht gespeichert. ' + (t.startsWith('Ledger:') ? `Das passt nicht zu den übrigen Buchungen (${t.slice(8)}).` : t);
  }
  S.busy = false; render(); S.msg = '';
}

/** Schreibt eine Einstellung nach investor-data und zeigt das Ergebnis. */
function persist(work: () => Promise<void>, ok: string) {
  if (S.busy) return;
  S.busy = true; $('msg').textContent = 'Wird gespeichert …';
  work().then(() => { S.msg = ok; }, e => { S.msg = 'Nicht gespeichert. ' + (e instanceof Error ? e.message : String(e)); }).finally(() => { S.busy = false; render(); S.msg = ''; });
}

/** Alle Ideen mit ihren zwei getrennten Ergebnissen. Die fehlende Freigabe ist keine Sperre, sondern ein offener Schritt. */
const ideaStates = (): IdeaState[] => readIdeas(w.ledger).map(i => {
  const v = w.values.find(x => x.name === i.name), c = w.candidates.find(x => x.name === i.name), bars = v ? w.history[i.name] ?? [] : [], euro = i.currency === 'EUR';
  const locks = c && bars.length ? check(c.name, c.entry, c.stop, rules.risk.per_trade).checks.filter(k => k.blocking && k.status === 'FAIL' && !(k.id === 'universe' && !v!.tr_confirmed)).map(k => `${k.title}: ${k.result}`) : [];
  return ideaState(i, { bars, markBars: !bars.length ? [] : euro ? w.euroBars(i.name) : v!.currency === i.currency ? bars : [], price: (w.prices[i.name] ?? NaN) * (euro || !v ? 1 : w.rate(i.name)), splits: v ? w.splits(i.name) : [], versus: bars.length ? w.versus(i.name) : { bars: [], index: [] }, value: v, today: w.today, locks }, rules);
});

type Task = { name: string; text: string; go: string };
function tasks() {
  const b = w.book, must: Task[] = [], can: Task[] = [];
  const trouble = (n: string) => { const h = w.history[n], c = w.candidates.find(x => x.name === n); return !h.length || c?.trouble || weekdaysBetween(h[h.length - 1].date, w.today) > rules.data.max_stale_weekdays; };
  if (w.real) assets(b).forEach(p => { if (trouble(p.name)) must.push({ name: p.name, text: 'Kursdaten fehlen oder sind veraltet. Bitte aktualisieren.', go: '' }); });
  b.positions.forEach(p => {
    if (stopTouched(p, w.euroBars(p.name))) must.push({ name: p.name, text: 'Stopp vermutlich ausgelöst, bitte Ausführung eintragen.', go: 'buchungen' });
    if (!p.stopConfirmed) must.push({ name: p.name, text: 'Stop-Order bei Trade Republic noch nicht bestätigt.', go: 'buchungen' });
    const t = takeProfitReasons(native(p, w), w.history[p.name], rules);
    if (t.length) can.push({ name: p.name, text: 'Teilgewinn prüfen: ' + t.join(' '), go: '' });
  });
  b.planned.forEach(p => must.push({ name: p.name, text: 'Geplant. Ausführung noch nicht nachgetragen.', go: 'buchungen' }));
  assets(b).forEach(p => {
    if (trouble(p.name)) return;
    const why = sellReasons(M.mode, w.history[p.name], w.fund(p.name));
    if (why.length) can.push({ name: p.name, text: 'Verkauf prüfen: ' + why.join(' '), go: 'sell' });
  });
  let hidden = 0;
  if (M.mode !== 'fund') w.candidates.forEach(c => {
    const bad = check(c.name, c.entry, c.stop, rules.risk.per_trade).checks.filter(k => k.blocking && k.status === 'FAIL').map(k => k.id);
    // Fehlt nur die Freigabe, bleibt das Signal sichtbar
    const only = bad.length === 1 && bad[0] === 'universe' && !w.values.find(v => v.name === c.name)!.tr_confirmed;
    if ((!bad.length || only) && !passes(M.mode, 'Signal', w.fund(c.name).grade)) hidden++;
    else if (!bad.length || only) can.push({ name: c.name, text: `Chartsignal: ${LABEL[c.setup]}${M.mode === 'both' && w.fund(c.name).grade === 'Solide' ? ', Fundamentaldaten solide' : ''}${only ? '. Noch nicht zum Handel freigegeben' : ''}`, go: 'pruefen' });
  });
  ideaStates().filter(s => s.ready).forEach(s => {
    const text = `Idee von ${s.idea.source}: Marke erreicht, keine Sperre`, x = can.find(t => t.name === s.idea.name && t.go === 'pruefen');
    if (x) x.text += `. ${text}`; else can.push({ name: s.idea.name, text, go: 'pruefen' });
  });
  const cash = w.ledger.filter(e => e.type === 'deposit' || e.type === 'cash_adjust').map(e => e.date).sort().pop();
  if (w.real && cash && Date.parse(w.today) - Date.parse(cash) > 31 * 864e5) can.push({ name: 'Cash', text: 'Seit über einem Monat nicht abgeglichen.', go: 'buchungen' });
  return { must, can, hidden };
}
const headline = (t: ReturnType<typeof tasks>) => (t.must.length ? 'Heute musst du handeln' : t.can.length ? 'Heute musst du nichts tun, kannst aber' : 'Heute nichts zu tun');

function hero(t: ReturnType<typeof tasks>) {
  const b = w.book, all = assets(b), D = depotValue(b, w.prices), risk = openRisk(b.positions, b.planned, rules) / D;
  const th = Object.entries(clusters(all, [], w.prices)).sort((x, y) => y[1] - x[1]);
  let off = 0;
  const arc = (v: number, c: string, r = 170, w = 26) => { const x = `<circle cx="200" cy="200" r="${r}" pathLength="100" stroke="${c}" style="stroke-width:${w}" stroke-dasharray="${Math.max(0, v * 100 - 0.7)} 100" stroke-dashoffset="${-off}" transform="rotate(-90 200 200)"/>`; off += v * 100; return x; };
  let rings = th.map(([c, v]) => arc(v / D, COLORS[c] ?? '#8e8e93')).join('') + arc(b.cash / D, '#c7c7cc');
  off = 0; rings += arc(1, '#e8e8ed', 138, 10);
  off = 0; rings += arc(Math.min(1, risk / rules.risk.total_max), '#1d1d1f', 138, 10);
  const share = (v: number) => (v / D >= rules.cluster.high ? ', hohes Klumpenrisiko' : v / D >= rules.cluster.warn ? ', Klumpenrisiko' : '');
  $('hero').innerHTML = `<div class="hg"><h2>${headline(t)}</h2>
<div><div class="ring"><svg viewBox="0 0 400 400" role="img" aria-label="Verteilung des Depots nach Themen, innen das genutzte Gesamtrisiko">${rings}</svg><div><span class="m">Depot, Tag</span><b class="${tone(depotDay(w))}">${change(depotDay(w))}</b><span class="m">${all.length} ${all.length === 1 ? 'Position' : 'Positionen'}</span></div></div>
<div class="key">${th.map(([c, v]) => `<i style="background:${COLORS[c] ?? '#8e8e93'}"></i><span>${esc(c)}${share(v)}</span><b>${pct(v / D)}</b>`).join('')}<i style="background:#c7c7cc"></i><span>Cash</span><b>${pct(b.cash / D)}</b><i style="background:#1d1d1f"></i><span>Gesamtrisiko, höchstens ${pct(rules.risk.total_max).replace(" ", "&nbsp;")}</span><b>${pct(risk, 2)}</b></div></div>
<div>${positionTable(D)}</div></div>`;
}

const tone = (x: number) => (Math.abs(x) < 0.0005 || !Number.isFinite(x) ? '' : x > 0 ? 'OK' : 'FAIL');
const change = (x: number) => (Number.isFinite(x) ? percent(x) : '–');
/** Verlauf der letzten rund drei Monate in Euro, jede Linie auf ihre eigene Spanne gestreckt. */
function spark(name: string): string {
  const c = w.euroBars(name).slice(-63).map(b => b.close), lo = Math.min(...c), hi = Math.max(...c);
  if (c.length < 2) return '';
  return `<svg class="spark" viewBox="0 0 90 30" preserveAspectRatio="none" aria-hidden="true"><polyline points="${c.map((x, i) => `${(i / (c.length - 1) * 88 + 1).toFixed(1)},${(28 - (x - lo) / (hi - lo || 1) * 26).toFixed(1)}`).join(' ')}"/></svg>`;
}
function positionTable(D: number): string {
  const TOP = 10, b = w.book, all = [...b.positions, ...b.holdings.map(h => ({ ...h, stop: 0 }))].sort((x, y) => y.qty * w.prices[y.name] - x.qty * w.prices[x.name]);
  if (!all.length) return '<h3 style="margin-top:0">Deine Positionen</h3><p>Noch keine Positionen. Neue Trades planst du unter „Prüfen“.</p>';
  const at = (s: string) => (s.length > 10 ? new Date(s).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : s ? `Schluss ${s.slice(8)}.${s.slice(5, 7)}.` : '');
  const rows = all.slice(0, TOP).map(p => {
    const price = w.prices[p.name], day = dayChange(w, p.name), gain = price / p.entry - 1, part = pct(p.qty * price / D), stop = p.stop ? pct(Math.max(0, 1 - p.stop / price)) : 'ohne';
    return `<tr><th scope="row">${w.candidates.some(c => c.name === p.name) ? `<button data-a="open" data-n="${esc(p.name)}" aria-label="${esc(p.name)}: Chart öffnen">${esc(p.name)}</button>` : esc(p.name)}<span class="m"><i style="background:${COLORS[p.cluster] ?? '#8e8e93'}"></i>${esc(p.cluster)}</span><span class="m nar">${part} vom Depot${p.stop ? `, Stopp ${stop} entfernt` : ''}</span></th><td class="wide">${spark(p.name)}</td><td>${eur(price)}<span class="m">${at(w.last(p.name).at)}</span></td><td class="${tone(day)}">${change(day)}</td><td class="${tone(gain)}">${change(gain)}</td><td class="wide">${part}</td><td class="wide">${stop}</td></tr>`;
  }).join('');
  return `<h3 style="margin-top:0">${all.length > TOP ? `Deine ${TOP} größten Positionen` : 'Deine Positionen'}</h3><table class="pos"><thead><tr><th scope="col">Wert</th><th scope="col" class="wide">3 Monate</th><th scope="col">Kurs</th><th scope="col">Tag</th><th scope="col">Seit Kauf</th><th scope="col" class="wide">Anteil</th><th scope="col" class="wide">Bis Stopp</th></tr></thead><tbody>${rows}</tbody></table>
<p class="m">${all.length > TOP ? `${all.length - TOP} weitere stehen unter „Buchungen“. ` : ''}„Tag“ vergleicht mit dem Schlusskurs davor, umgerechnet in Euro.${b.positions.length ? ` Würden alle Trades genau am Stopp verkauft, verlöre das Depot ${pct(giveBack(b.positions, w.prices) / D)}.` : ''}</p>`;
}

const fresh = () => { const have = new Set(w.values.map(v => v.data_symbol)); return w.real ? new Set(live().scan?.lists.flatMap(l => l.hits).filter(h => h.state !== 'Prüfen' && !have.has(h.value.data_symbol) && passes(M.mode, h.state, judgeFund('stock', live().funds[h.value.data_symbol!], rules, w.today).grade)).map(h => h.value.data_symbol)).size : 0; };
function today(t: ReturnType<typeof tasks>) {
  const row = (x: Task) => `<div class="row"><div><b>${esc(x.name)}</b><br>${esc(x.text)}</div>${x.go === 'pruefen' ? `<button data-a="open" data-n="${esc(x.name)}" aria-label="${esc(x.name)} prüfen">Prüfen</button>` : x.go === 'sell' ? (w.candidates.some(c => c.name === x.name) ? `<button data-a="open" data-n="${esc(x.name)}" aria-label="${esc(x.name)} ansehen">Ansehen</button>` : '') : x.go ? '<a class="btn" style="text-decoration:none" href="#buchungen">Zu den Buchungen</a>' : ''}</div>`;
  const MOST = 12, strong = w.candidates.map(c => ({ c, rs: w.rs(c.name), d: w.high(c.name) * 100 })).filter(x => Number.isFinite(x.rs) && Number.isFinite(x.d)).sort((a, b) => b.rs - a.rs).slice(0, MOST);
  const points = strong.map(({ c, rs, d }) => {
    const locked = !trendGate(w.history[c.name], c.setup, rules).trend || check(c.name, c.entry, c.stop, rules.risk.per_trade).checks.some(k => k.status === 'FAIL' && ['data', 'pharma'].includes(k.id)), weak = M.mode !== 'chart' && w.fund(c.name).grade === 'Schwach', chart = M.mode !== 'fund' && locked;
    return { c, mark: [chart ? 'gesperrt' : '', weak ? 'schwach' : ''].filter(Boolean).join(', '), x: Math.max(4, Math.min(94, (d + 30) / 30 * 90 + 4)), y: Math.max(6, Math.min(94, (30 - rs) / 50 * 100)) };
  });
  // Beschriftungen auseinanderziehen, damit sie sich nicht überdecken
  points.forEach((p, k) => { if (k) p.y = Math.max(p.y, points[k - 1].y + 7); });
  for (let k = points.length - 1, top = 95; k >= 0; k--, top -= 7) points[k].y = Math.min(points[k].y, top);
  return `${modeBar(w.real && !Object.keys(live().funds).length)}${w.real ? refreshBar() : ''}${legend(rules)}${t.must.length ? '<h3 style="margin-top:0">Muss</h3>' + t.must.map(row).join('') : ''}
${t.can.length ? `<h3${t.must.length ? '' : ' style="margin-top:0"'}>Kann</h3>` + t.can.map(row).join('') : ''}
${t.hidden ? `<p class="mut">${t.hidden} ${t.hidden === 1 ? 'weiteres Chartsignal' : 'weitere Chartsignale'} ohne solide Fundamentaldaten. Zu sehen mit dem Schalter auf „Chart“.</p>` : ''}
${M.mode === 'fund' ? (n => `<p>${n} ${n === 1 ? 'Wert' : 'Werte'} deiner <a href="#watchlist" style="color:inherit">Watchlist</a> ${n === 1 ? 'ist' : 'sind'} fundamental solide.</p>`)(w.values.filter(v => w.fund(v.name).grade === 'Solide').length) : ''}
${(n => (n ? `<p class="mut">Außerdem in der <a href="#suche" style="color:inherit">Suche</a>: ${n} Treffer, die noch nicht auf deiner Watchlist stehen.</p>` : ''))(fresh())}
<h3>Wo gerade Stärke ist</h3><p class="mut">Weiter oben: stärker als der Index über 6 Monate. Weiter rechts: näher am 52-Wochen-Hoch. ${w.values.length > MOST ? `Gezeigt werden die ${MOST} stärksten Werte der Watchlist. ` : ''}Rot umrandet: ${M.mode === 'chart' ? 'Trend nicht in Ordnung' : M.mode === 'fund' ? 'Fundamentaldaten schwach' : 'Trend nicht in Ordnung oder Fundamentaldaten schwach'}. Das zeigt nur Kursdaten und ist keine Empfehlung. Antippen öffnet die Prüfung.</p>
<div class="map"><div class="z"></div><span class="ax" style="right:12px;top:8px">Stark und nah am Hoch</span><span class="ax" style="left:12px;bottom:8px">Schwach und weit weg</span><span class="ax" style="left:12px;top:calc(60% + 3px)">Wie der Index</span>${points.map(p => `<button data-a="open" data-n="${esc(p.c.name)}" class="pt ${p.x > 50 ? 'l' : ''} ${p.mark ? 'x' : ''}" style="${p.x > 50 ? 'right:' + (100 - p.x) : 'left:' + p.x}%;max-width:${p.x > 50 ? p.x : 100 - p.x}%;top:${p.y}%" title="${esc(p.c.name)}"><span>${esc(p.c.name.replace(/ UCITS ETF$/, ''))}${p.mark ? ', ' + p.mark : ''}</span></button>`).join('')}</div>${w.real ? '' : `<p class="mut">Datenstand ${w.today.split('-').reverse().join('.')}</p>`}`;
}

function examine() {
  const f = S.form, c = candidate(), v = w.values.find(u => u.name === c.name)!, entry = num(f.entry), stop = num(f.stop);
  const r = check(c.name, entry, stop, f.risk), b = w.book, z = r.size;
  const reserved = b.planned.reduce((a, p) => a + p.qty * p.limit + rules.fees.per_order, 0), cashAfter = b.cash - reserved - z.cost - rules.fees.per_order;
  const list = (block: boolean) => r.checks.filter(k => k.blocking === block).map(k => `<div class="chk"><b class="${k.status}">${k.status}</b><div><p><b>${esc(k.title)}:</b> ${esc(k.result)}</p><p class="why">${esc(k.why)}</p></div></div>`).join('');
  const tips = ideaStates().filter(s => s.idea.name === c.name && !s.idea.ended && s.state !== 'abgelaufen').map(s => `<p style="margin:-8px 0 16px"><b>Deine Idee von ${esc(s.idea.source)}:</b> interessant, wenn der Kurs ${markText(s.idea, s.mark)}. ${s.hit ? `Marke erreicht am ${s.hit.split('-').reverse().join('.')}.` : 'Marke noch nicht erreicht.'}</p>`).join('');
  return `<h2>${esc(c.name)}: ${r.blocked ? 'gesperrt' : 'keine Sperre, du entscheidest'}</h2>
${tips}<div class="form"><label>Kandidat<select id="cand">${w.candidates.map(x => `<option${x.name === c.name ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label><label>Einstieg in €<input id="entry" inputmode="decimal" autocomplete="off" value="${esc(f.entry)}"></label><label>Stopp in €<input id="stop" inputmode="decimal" autocomplete="off" value="${esc(f.stop)}"></label><label>Risiko<select id="risk">${[0.005, 0.0075, 0.01, 0.0125, 0.015].map(x => `<option value="${x}"${x === f.risk ? ' selected' : ''}>${de(x * 100)} %</option>`).join('')}</select></label></div>
${w.real ? `<p class="mut">Vorschlag: Einstieg zum letzten bekannten Kurs, Stopp am letzten Zwischentief. Trage vor der Entscheidung den aktuellen Kurs aus Trade Republic ein.${v.currency !== 'EUR' ? ` Der Chart läuft in ${esc(v.currency ?? '')}. Ändert sich der Wechselkurs, verschiebt sich dein Euro-Stopp gegenüber dem Chart.` : ''}</p>${v.tr_confirmed ? '' : `<div class="box" style="margin-bottom:20px"><b>Noch nicht zum Handel freigegeben</b><p>${v.isin ? `Suche in Trade Republic nach der ISIN ${esc(v.isin)}. Ist der Wert dort kaufbar, gib ihn hier frei.` : `Suche ${esc(v.name)} in Trade Republic. Ist der Wert dort kaufbar, trage die ISIN von dort ein.`}</p>${v.isin ? '' : '<label style="max-width:320px">ISIN<input id="isin" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="12"></label>'}<div class="acts"><button data-a="approve"${S.busy ? ' disabled' : ''}>Ist kaufbar, freigeben</button></div></div>`}` : ''}
<div class="split"><section>${w.history[c.name].length ? '' : '<p>Noch keine Kursdaten.</p>'}<div id="chart" style="height:460px" role="img" aria-label="Kerzenchart mit Einstieg, Stopp und Hilfslinien"></div>${w.real ? '' : '<p class="mut">Simulierter Verlauf</p>'}
<div class="lns" role="group" aria-label="Linien im Chart">${lineButtons(S.lines)}</div>
<details><summary>Was bedeuten die Linien?</summary>${LINES.map(l => `<p class="mut"><b>${l[1]}:</b> ${l[3]}</p>`).join('')}<p class="mut">Fibonacci und Zonen dienen nur der Orientierung. Bei den Prüfungen zählen sie nicht mit.</p></details>
<p class="mut">Chart: <a href="https://www.tradingview.com/" target="_blank" rel="noopener noreferrer" style="color:inherit">TradingView Lightweight Charts</a></p>
${v.tradingview_symbol ? `<a class="btn" style="text-decoration:none" target="_blank" rel="noopener noreferrer" href="https://de.tradingview.com/chart/?symbol=${encodeURIComponent(v.tradingview_symbol)}">In TradingView öffnen</a>` : '<p class="mut">Der Link zu TradingView erscheint bei echten Werten.</p>'}
<h3>Das wird geprüft</h3><p class="mut">OK heißt nur: Regel eingehalten. Es ist keine Kaufempfehlung. Wie wichtig dir ein Punkt ist, entscheidest du.</p><h3>Sperrt bei Verstoß</h3>${list(true)}<h3>Nur zur Information</h3>${list(false)}</section>
<section><div class="box"><div class="big">${r.blocked ? 'Gesperrt' : pct(z.cost / r.depot) + ' des Depots'}</div>${r.blocked ? '<p>Mindestens eine Pflichtregel ist verletzt. Das lässt sich nicht übergehen.</p>' : `<p>Begrenzt durch: ${z.limit}</p><dl><dt>Verlust am Stopp inkl. Gebühren</dt><dd>${pct(z.maxLoss / r.depot, 2)}</dd><dt>Gesamtrisiko danach</dt><dd>${pct(r.totalRisk / r.depot, 2)}</dd><dt>Cash danach</dt><dd>${pct(cashAfter / r.depot)}</dd></dl><p class="mut">Bei einer Kurslücke kann der Verlust höher ausfallen.</p>`}
${!r.blocked && r.needsClusterAck ? `<label style="display:flex;gap:10px;align-items:center"><input type="checkbox" id="ack"${S.ack ? ' checked' : ''} style="width:24px;min-height:24px;flex:none;margin:0">Ich gehe das Klumpenrisiko von ${pct(r.clusterShare)} bewusst ein</label>` : ''}
<div class="acts"><button class="pri" data-a="plan"${r.blocked || (r.needsClusterAck && !S.ack) ? ' disabled' : ''}>Trade planen</button><button data-a="reject">Verwerfen</button></div>
${S.rejecting ? '<label>Grund<input id="why" autocomplete="off" placeholder="z. B. Markt zu schwach"></label><div class="acts"><button data-a="rejectok">Ablehnung speichern</button></div>' : ''}</div>
${r.blocked ? '' : `<h3>Order für Trade Republic</h3>${S.showQty ? `<pre id="note">Kauf ${esc(c.name)}${w.real && v.isin ? `\nISIN ${esc(v.isin)}` : ''}
Limit-Order: ${z.qty} Stück zu ${eur(entry)}
Danach Stop-Order: ${z.qty} Stück bei ${eur(stop)}${v.us ? '\nErst nach US-Börsenöffnung' : ''}</pre><div class="acts"><button data-a="copy">Notiz kopieren</button><button data-a="qty">Wieder verbergen</button></div>` : '<p class="mut">Die Stückzahl ist verborgen, weil sich daraus der Depotwert errechnen lässt.</p><button data-a="qty">Stückzahl zeigen</button>'}`}</section></div>`;
}

const VIEWS = { dashboard: 'Dashboard', suche: 'Suche', ideen: 'Ideen', watchlist: 'Watchlist', pruefen: 'Prüfen', journal: 'Journal', buchungen: 'Buchungen' } as const;
const view = (): keyof typeof VIEWS => { const h = location.hash.slice(1); return Object.keys(VIEWS).includes(h) ? h as keyof typeof VIEWS : 'dashboard'; };
const paint = () => { const box = document.getElementById('chart'); if (!box) return; const n = candidate().name, f = w.rate(n); if (w.history[n].length) drawChart(box, w.history[n], num(S.form.entry) * f, num(S.form.stop) * f, S.lines); };
/** Zeichnet nur die Trefferliste neu, damit die Eingabe ungestört bleibt. */
const hits = () => { const box = document.getElementById('i-hits'); if (box) box.innerHTML = hitList(w, live().names); };
function render() {
  const v = view();
  $('nav').innerHTML = Object.entries(VIEWS).map(([k, n]) => `<a href="#${k}"${k === v ? ' aria-current="page"' : ''}>${n}</a>`).join('');
  // Auf schmalen Bildschirmen den aktiven Reiter ins Bild holen
  const tab = $('nav').querySelector<HTMLElement>('[aria-current]')!; $('nav').scrollLeft = tab.offsetLeft - $('nav').offsetLeft - ($('nav').clientWidth - tab.offsetWidth) / 2;
  $('msg').textContent = S.msg;
  const l = live();
  $('mode').textContent = l.data ? 'Echte Daten' : l.connected ? 'Verbinde …' : v === 'watchlist' ? 'Nicht verbunden' : 'Demomodus mit fiktiven Werten und simulierten Kursen';
  $('hero').innerHTML = '';
  if (v === 'watchlist') { $('app').innerHTML = watchlist(rules); watchlistPaint(S.lines); return; }
  if (v === 'suche' && !l.connected) { $('app').innerHTML = '<h2>Suche</h2><p>Durchsucht jeden Börsentag S&amp;P 500, EURO STOXX 50 und deine Themenlisten nach Chartsignalen. Dafür musst du verbunden sein.</p><a class="btn" style="text-decoration:none" href="#watchlist">Verbinden</a>'; return; }
  // Nie Demodaten zeigen, wenn echte erwartet werden
  if (l.connected && !l.data) {
    load();
    $('app').innerHTML = l.error ? `<h2>Deine Daten sind gerade nicht erreichbar</h2><p role="alert">${esc(l.error)}</p><a class="btn" style="text-decoration:none" href="#watchlist">Verbindung prüfen</a>` : '<h2>Deine Daten werden geladen …</h2>';
    return;
  }
  try {
    if (v === 'suche') { $('app').innerHTML = search(rules, l.scan, l.data!.values, refreshBar(), S.busy, l.scanning, new Set(readIdeas(l.data!.ledger).filter(i => !i.ended && i.until >= berlin()).map(i => l.data!.values.find(v => v.name === i.name)?.data_symbol ?? null)), l.funds); searchPaint(l.scan, S.lines); return; }
    const real = w?.real; w = world();
    if (real !== w.real || !S.form.name) choose('');
    if (v === 'dashboard') { const t = tasks(); hero(t); $('app').innerHTML = today(t); } else if (v === 'pruefen') { $('app').innerHTML = examine(); paint(); } else if (v === 'ideen') { void loadNames(); $('app').innerHTML = ideasPage(w, ideaStates(), rules, S.busy); hits(); } else if (v === 'journal') $('app').innerHTML = journalPage(w, rules, S.busy); else $('app').innerHTML = bookings(w, rules, S.amounts, S.busy);
  } catch (e) { $('hero').innerHTML = ''; $('app').innerHTML = `<h2>Anzeige nicht möglich</h2><p role="alert">${esc(e instanceof Error ? e.message : String(e))}</p>`; }
}

function ideaClick(b: HTMLElement) {
  const get = (id: string) => (document.getElementById(id) as HTMLInputElement | null)?.value ?? '';
  switch (b.dataset.a) {
    case 'i-reset': ideaReset(); break;
    case 'i-pick': I.sel = (b.dataset.from === 'found' ? I.found! : localHits(I.q, w, live().names))[Number(b.dataset.id)]; break;
    case 'i-end': void commit([{ type: 'idea_end', ref: b.dataset.id! }], 'Idee entfernt.'); return;
    case 'i-lookup': {
      const q = I.q.trim(), isin = validIsin(q.toUpperCase()) ? q.toUpperCase() : null;
      I.searching = true; I.found = null; I.note = ''; hits();
      lookup(q).then(l => { I.found = l.length ? foundValues(l, isin) : null; I.note = l.length ? '' : 'Weltweit nichts gefunden. Versuche es mit dem vollen Namen oder der ISIN.'; }, e => { I.note = e instanceof Error ? e.message : String(e); }).finally(() => { I.searching = false; hits(); });
      return;
    }
    case 'i-save': {
      let v = I.sel!, entry: Record<string, unknown>;
      const same = w.values.find(x => x.data_symbol === v.data_symbol);
      // Gleicher Name an anderer Börse: Kürzel anhängen, damit beides unterscheidbar bleibt
      if (!same) v = { ...v, cluster: get('i-cluster') || v.cluster, name: w.values.some(x => x.name === v.name) ? `${v.name} (${v.data_symbol})` : v.name };
      try { entry = ideaEntry(get, (same ?? v).name, w.today); } catch (e) { $('msg').textContent = e instanceof Error ? e.message : String(e); return; }
      if (same || !w.real) { void commit([entry], 'Idee gespeichert.', ideaReset); return; }
      if (S.busy) return;
      persist(async () => { await observe(v); await append([{ id: crypto.randomUUID(), date: w.today, ...entry } as Entry], rules); ideaReset(); void followPrices(v.data_symbol!); }, 'Idee gespeichert. Die Kurse kommen in ein bis zwei Minuten.');
      return;
    }
  }
  render();
}

document.addEventListener('click', ev => {
  const b = (ev.target as Element).closest<HTMLElement>('[data-a]');
  if (!b) return;
  if (b.dataset.a!.startsWith('w-')) { watchlistClick(b, update); return; }
  if (b.dataset.a === 'mode') { setMode(b.dataset.m); render(); return; }
  if (b.dataset.a === 'b-open') { S.amounts = true; render(); return; }
  if (b.dataset.a!.startsWith('b-')) {
    try { const x = booking(b.dataset.a!, b.dataset.id!, id => (document.getElementById(id) as HTMLInputElement).value, w); void commit(x.add, x.msg); }
    catch (e) { $('msg').textContent = e instanceof Error ? e.message : String(e); }
    return;
  }
  if (b.dataset.a === 's-list') { searchPick(b.dataset.id!); render(); return; }
  if (b.dataset.a === 's-open') { searchOpen(b.dataset.id!); render(); return; }
  if (b.dataset.a === 's-watch') {
    const v = findHit(live().scan, b.dataset.id!);
    if (v) persist(() => observe(v), `${v.name} steht jetzt auf der Watchlist.`);
    return;
  }
  if (b.dataset.a!.startsWith('i-')) { ideaClick(b); return; }
  if (b.dataset.a === 'j-export') {
    try { const f = exportFile(b.dataset.id!, w, rules); download(f); $('msg').textContent = `${f.name} wird heruntergeladen.`; }
    catch (e) { $('msg').textContent = 'Export nicht möglich. ' + (e instanceof Error ? e.message : String(e)); }
    return;
  }
  if (b.dataset.a === 'j-note') {
    J.name = $<HTMLSelectElement>('j-name').value;
    const text = J.text.trim().replace(/\s+/g, ' ');
    if (!text) { $('msg').textContent = 'Bitte erst eine Notiz schreiben.'; return; }
    void commit([{ type: 'note', name: J.name, text }], 'Notiz gespeichert.', journalReset);
    return;
  }
  const c = w && candidate();
  switch (b.dataset.a) {
    case 'line': { const k = b.dataset.k as LineKey; S.lines[k] = !S.lines[k]; b.setAttribute('aria-pressed', String(S.lines[k])); paint(); watchlistPaint(S.lines); searchPaint(live().scan, S.lines); return; }
    case 'copy': navigator.clipboard.writeText($('note').textContent!).then(() => { $('msg').textContent = 'Notiz kopiert.'; }, () => { $('msg').textContent = 'Kopieren nicht möglich. Bitte den Text markieren.'; }); return;
    case 'open': choose(b.dataset.n!); S.msg = ''; if (view() === 'pruefen') break; location.hash = 'pruefen'; return;
    case 'qty': S.showQty = !S.showQty; break;
    case 'reject': S.rejecting = true; break;
    case 'rejectok': { const why = $<HTMLInputElement>('why').value.trim(); if (!why) { $('msg').textContent = 'Bitte einen Grund angeben.'; return; } void commit([{ type: 'reject', name: c.name, text: why }], 'Ablehnung gespeichert.', () => { S.rejecting = false; }); return; }
    case 'approve': {
      const isin = (document.getElementById('isin') as HTMLInputElement | null)?.value.trim().toUpperCase();
      persist(() => approve(c.name, isin), `${c.name} ist freigegeben.`);
      return;
    }
    case 'plan': {
      const entry = num(S.form.entry), stop = num(S.form.stop), r = check(c.name, entry, stop, S.form.risk);
      if (r.blocked || (r.needsClusterAck && !S.ack)) return;
      const cluster = w.values.find(u => u.name === c.name)!.cluster, list: Record<string, unknown>[] = [];
      if (r.needsClusterAck) list.push({ type: 'note', name: c.name, text: `Klumpenrisiko bewusst akzeptiert: ${cluster} ${pct(r.clusterShare)}` });
      list.push({ type: 'plan', trade: crypto.randomUUID(), name: c.name, cluster, setup: c.setup, qty: r.size.qty, limit: entry, stop });
      void commit(list, 'Trade geplant. Die Order stellst du selbst bei Trade Republic ein.', () => { S.ack = S.showQty = false; });
      return;
    }
    default: return;
  }
  render(); S.msg = '';
});
document.addEventListener('toggle', ev => { const d = ev.target as HTMLDetailsElement; if (d.id === 'legend') legendState.open = d.open; }, true);
document.addEventListener('input', ev => {
  const t = ev.target as HTMLInputElement;
  if (t.id === 'i-q') { I.q = t.value; I.found = null; I.note = ''; hits(); return; }
  if (t.id === 'j-text') { J.text = t.value; return; }
  if (t.id === 'j-name') { J.name = t.value; return; }
  if (t.id === 'ack') S.ack = t.checked;
  else if (t.id === 'cand') choose(t.value);
  else if (t.id === 'risk') { S.form.risk = Number(t.value); S.ack = false; }
  else if (t.id === 'entry' || t.id === 'stop') { S.form[t.id] = t.value; S.ack = false; }
  else return;
  const at = t.type === 'text' ? t.selectionStart : null, id = t.id;
  render();
  const el = document.getElementById(id) as HTMLInputElement | null;
  el?.focus();
  if (el && at !== null) el.setSelectionRange(at, at);
});
addEventListener('hashchange', () => { S.showQty = S.amounts = false; closeSettings(); searchClose(); ideaReset(); journalReset(); render(); scrollTo(0, 0); S.msg = ''; });
/** Neue Kurse einblenden, aber niemandem mitten in der Eingabe das Formular wegnehmen. */
function update() { if (view() === 'dashboard' || view() === 'suche' || view() === 'watchlist' || (view() === 'ideen' && !I.sel && !I.q) || !document.getElementById('app')!.querySelector('input')) render(); }
watchlistStart(update);
render();
