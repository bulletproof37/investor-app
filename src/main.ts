import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
import './style.css';
import rulesText from '../config/rules.yaml?raw';
import { drawChart, lineButtons, LINES, type LineKey } from './chart';
import * as demo from './demo';
import { parseRules } from './engine/config';
import { evaluate, pct } from './engine/evaluate';
import { distanceToHigh, relativeStrength } from './engine/indicators';
import { readLedger, type Entry } from './engine/ledger';
import { closeSettings, watchlist, watchlistClick, watchlistPaint, watchlistStart, watchlistReady } from './watchlist';
import { stopTouched, takeProfitReasons } from './engine/positions';
import { clusters, crash, giveBack, marketValue, openRisk } from './engine/risk';

const rules = parseRules(rulesText);
const COLORS: Record<string, string> = { 'KI-Thema': '#0a84ff', Cybersecurity: '#e0560a', Pharma: '#249a4f', Defence: '#a855c7' };
const LABEL: Record<string, string> = { pullback: 'Pullback', breakout: 'Breakout', sector_etf: 'Sektor-ETF' };

const S = {
  ledger: [...demo.LEDGER] as Entry[],
  form: { i: 0, entry: '', stop: '', risk: rules.risk.per_trade },
  sim: { drop: 0, cluster: '' }, ack: false, showQty: false, rejecting: false, msg: '',
  lines: { s20: false, s50: true, s200: true, fib: true, zone: true, vol: true } as Record<LineKey, boolean>,
};
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const eur = (x: number) => x.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
/** Deutsche Eingabe. Alles Mehrdeutige wird NaN, statt still falsch gelesen zu werden. */
const num = (v: string) => (/^\d+([.,]\d+)?$/.test(v.trim()) ? Number(v.trim().replace(',', '.')) : NaN);
const de = (x: number) => String(x).replace('.', ',');

const choose = (i: number) => {
  const c = demo.CANDIDATES[i];
  S.form = { ...S.form, i, entry: de(c.entry), stop: de(c.stop) };
  S.ack = S.rejecting = S.showQty = false;
};
const book = () => readLedger(S.ledger, rules);
const check = (i: number, entry: number, stop: number, riskPct: number) => {
  const c = demo.CANDIDATES[i];
  return evaluate({ ...c, entry, stop, riskPct, value: demo.UNIVERSE.find(v => v.name === c.name), bars: demo.HISTORY[c.name], today: demo.TODAY, book: book(), prices: demo.PRICES, history: demo.HISTORY, universe: demo.UNIVERSE }, rules);
};
const add = (e: Record<string, unknown>) => { S.ledger.push({ id: crypto.randomUUID(), date: demo.TODAY, ...e } as Entry); };

function tasks() {
  const b = book(), must: [string, string][] = [], can: [string, string, number][] = [];
  b.positions.forEach(p => {
    if (stopTouched(p, demo.HISTORY[p.name])) must.push([p.name, 'Stopp vermutlich ausgelöst, bitte Ausführung eintragen.']);
    if (!p.stopConfirmed) must.push([p.name, 'Stop-Order bei Trade Republic noch nicht bestätigt.']);
    const t = takeProfitReasons(p, demo.HISTORY[p.name], rules);
    if (t.length) can.push([p.name, 'Teilgewinn prüfen: ' + t.join(' '), -1]);
  });
  b.planned.forEach(p => must.push([p.name, 'Geplant. Ausführung noch nicht nachgetragen.']));
  demo.CANDIDATES.forEach((c, i) => { if (!check(i, c.entry, c.stop, rules.risk.per_trade).blocked) can.push([c.name, 'Chartsignal: ' + LABEL[c.setup], i]); });
  return { must, can };
}
const headline = (t: ReturnType<typeof tasks>) => (t.must.length ? 'Heute musst du handeln' : t.can.length ? 'Heute musst du nichts tun, kannst aber' : 'Heute nichts zu tun');

function hero(t: ReturnType<typeof tasks>) {
  const b = book(), D = b.cash + marketValue(b.positions, demo.PRICES), risk = openRisk(b.positions, b.planned, rules) / D;
  const th = Object.entries(clusters(b.positions, [], demo.PRICES)).sort((x, y) => y[1] - x[1]);
  let off = 0;
  const arc = (v: number, c: string, r = 170, w = 26) => { const x = `<circle cx="200" cy="200" r="${r}" pathLength="100" stroke="${c}" style="stroke-width:${w}" stroke-dasharray="${Math.max(0, v * 100 - 0.7)} 100" stroke-dashoffset="${-off}" transform="rotate(-90 200 200)"/>`; off += v * 100; return x; };
  let rings = th.map(([c, v]) => arc(v / D, COLORS[c] ?? '#8e8e93')).join('') + arc(b.cash / D, '#c7c7cc');
  off = 0; rings += arc(1, '#e8e8ed', 138, 10);
  off = 0; rings += arc(Math.min(1, risk / rules.risk.total_max), '#1d1d1f', 138, 10);
  const left = (p: { stop: number; name: string }) => Math.max(0, (p.stop / demo.PRICES[p.name] - 1) * 100 + 30) / 0.3;
  const share = (v: number) => (v / D >= rules.cluster.high ? ', hohes Klumpenrisiko' : v / D >= rules.cluster.warn ? ', Klumpenrisiko' : '');
  $('hero').innerHTML = `<div class="hg"><h2>${headline(t)}</h2>
<div><div class="ring"><svg viewBox="0 0 400 400" role="img" aria-label="Verteilung des Depots nach Themen, innen das genutzte Gesamtrisiko">${rings}</svg><div><span class="m">Depotwert</span><b id="dv"></b><span class="m">${b.positions.length} Positionen</span></div></div>
<div class="key">${th.map(([c, v]) => `<i style="background:${COLORS[c] ?? '#8e8e93'}"></i><span>${esc(c)}${share(v)}</span><b>${pct(v / D)}</b>`).join('')}<i style="background:#c7c7cc"></i><span>Cash</span><b>${pct(b.cash / D)}</b><i style="background:#1d1d1f"></i><span>Gesamtrisiko, höchstens ${pct(rules.risk.total_max)}</span><b>${pct(risk, 2)}</b></div></div>
<div><b style="font-size:21px">Was passiert, wenn es über Nacht kracht?</b><div class="chips" role="group" aria-label="Was fällt">${['', ...th.map(x => x[0])].map(c => `<button data-a="sim" data-c="${esc(c)}">${esc(c) || 'Alles fällt'}</button>`).join('')}</div>
${b.positions.map(p => `<div class="lane"><div><b>${esc(p.name)}</b><span id="lt-${p.id}"></span></div><div class="trk"><u style="width:calc(${left(p)}% + 11px)"></u><s style="left:${left(p)}%"></s><em id="ld-${p.id}" style="background:${COLORS[p.cluster] ?? '#8e8e93'}"></em></div></div>`).join('')}
<label for="sim" class="m">Regler nach links ziehen: Kurssturz bis 30 %. Der schwarze Strich ist der Stopp.</label><input type="range" id="sim" min="-30" max="0" step="1" value="${-S.sim.drop}"><div id="out" aria-live="polite"></div></div></div>`;
  simulate();
}
function simulate() {
  const b = book(), D = b.cash + marketValue(b.positions, demo.PRICES), res = crash(b.positions, demo.PRICES, S.sim.drop / 100, S.sim.cluster);
  const loss = res.reduce((a, x) => a + x.loss, 0), hit = res.filter(x => x.stopped).length;
  res.forEach((x, i) => {
    const p = b.positions[i];
    $('ld-' + x.id).style.left = (30 - x.drop * 100) / 0.3 + '%';
    $('lt-' + x.id).textContent = x.stopped ? 'Stopp gerissen' : `Stopp ${pct(1 - p.stop / demo.PRICES[p.name])} entfernt`;
  });
  $('dv').textContent = pct(1 - loss / D);
  document.querySelectorAll<HTMLElement>('[data-a=sim]').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.c === S.sim.cluster)));
  $('out').innerHTML = S.sim.drop
    ? `<b>Das Depot verliert ${pct(loss / D)}</b><span class="m">${hit} von ${res.length} Stopps gerissen. ${hit ? 'Bei einer Kurslücke wird erst zum tieferen Kurs verkauft, nicht am Stopp.' : 'Bis hierhin ist es nur ein Buchverlust.'}</span>`
    : `<b>Noch ist alles ruhig</b><span class="m">Würden alle Positionen genau am Stopp verkauft, verlöre das Depot ${pct(giveBack(b.positions, demo.PRICES) / D)}.</span>`;
}

function today(t: ReturnType<typeof tasks>) {
  const row = (n: string, text: string, i = -1) => `<div class="row"><div><b>${esc(n)}</b><br>${esc(text)}</div>${i >= 0 ? `<button data-a="open" data-i="${i}" aria-label="${esc(n)} prüfen">Prüfen</button>` : ''}</div>`;
  const points = demo.CANDIDATES.map((c, i) => {
    const h = demo.HISTORY[c.name], rs = relativeStrength(h, demo.INDEX, 126), d = distanceToHigh(h) * 100;
    const v = demo.UNIVERSE.find(u => u.name === c.name)!, locked = check(i, c.entry, c.stop, rules.risk.per_trade).checks.some(k => k.status === 'FAIL' && k.id !== 'duplicate');
    return { c, i, v, locked, x: Math.max(4, Math.min(94, (d + 30) / 30 * 90 + 4)), y: Math.max(6, Math.min(94, (30 - rs) / 50 * 100)) };
  }).sort((a, b) => a.y - b.y);
  // Beschriftungen auseinanderziehen, damit sie sich nicht überdecken
  points.forEach((p, k) => { if (k) p.y = Math.max(p.y, points[k - 1].y + 7); });
  return `${t.must.length ? '<h3 style="margin-top:0">Muss</h3>' + t.must.map(x => row(...x)).join('') : ''}
${t.can.length ? `<h3${t.must.length ? '' : ' style="margin-top:0"'}>Kann</h3>` + t.can.map(x => row(...x)).join('') : ''}
<h3>Wo gerade Stärke ist</h3><p class="mut">Weiter oben: stärker als der Index über 6 Monate. Weiter rechts: näher am 52-Wochen-Hoch. Das zeigt nur Kursdaten und ist keine Empfehlung. Antippen öffnet die Prüfung.</p>
<div class="map"><div class="z"></div><span class="ax" style="right:12px;top:8px">Stark und nah am Hoch</span><span class="ax" style="left:12px;bottom:8px">Schwach und weit weg</span><span class="ax" style="left:12px;top:calc(60% + 3px)">Wie der Index</span>${points.map(p => `<button data-a="open" data-i="${p.i}" class="pt ${p.x > 50 ? 'l' : ''} ${p.locked ? 'x' : ''}" style="${p.x > 50 ? 'right:' + (100 - p.x) : 'left:' + p.x}%;top:${p.y}%">${esc(p.c.name)}${p.locked ? ', gesperrt' : ''}</button>`).join('')}</div>
<p class="mut">Datenstand ${demo.TODAY.split('-').reverse().join('.')}</p>`;
}

function examine() {
  const f = S.form, c = demo.CANDIDATES[f.i], v = demo.UNIVERSE.find(u => u.name === c.name)!, entry = num(f.entry), stop = num(f.stop);
  const r = check(f.i, entry, stop, f.risk), b = book(), z = r.size;
  const reserved = b.planned.reduce((a, p) => a + p.qty * p.limit + rules.fees.per_order, 0), cashAfter = b.cash - reserved - z.cost - rules.fees.per_order;
  const list = (block: boolean) => r.checks.filter(k => k.blocking === block).map(k => `<div class="chk"><b class="${k.status}">${k.status}</b><div><p><b>${esc(k.title)}:</b> ${esc(k.result)}</p><p class="why">${esc(k.why)}</p></div></div>`).join('');
  return `<h2>${esc(c.name)}: ${r.blocked ? 'gesperrt' : 'keine Sperre, du entscheidest'}</h2>
<div class="form"><label>Kandidat<select id="cand">${demo.CANDIDATES.map((x, i) => `<option value="${i}"${i === f.i ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label><label>Einstieg in €<input id="entry" inputmode="decimal" autocomplete="off" value="${esc(f.entry)}"></label><label>Stopp in €<input id="stop" inputmode="decimal" autocomplete="off" value="${esc(f.stop)}"></label><label>Risiko<select id="risk">${[0.005, 0.0075, 0.01, 0.0125, 0.015].map(x => `<option value="${x}"${x === f.risk ? ' selected' : ''}>${de(x * 100)} %</option>`).join('')}</select></label></div>
<div class="split"><section><div id="chart" style="height:460px" role="img" aria-label="Kerzenchart mit Einstieg, Stopp und Hilfslinien"></div><p class="mut">Simulierter Verlauf</p>
<div class="lns" role="group" aria-label="Linien im Chart">${lineButtons(S.lines)}</div>
<details><summary>Was bedeuten die Linien?</summary>${LINES.map(l => `<p class="mut"><b>${l[1]}:</b> ${l[3]}</p>`).join('')}<p class="mut">Fibonacci und Zonen dienen nur der Orientierung. Bei den Prüfungen zählen sie nicht mit.</p></details>
<p class="mut">Chart: <a href="https://www.tradingview.com/" target="_blank" rel="noopener noreferrer" style="color:inherit">TradingView Lightweight Charts</a></p>
${v.tradingview_symbol ? `<a class="btn" style="text-decoration:none" target="_blank" rel="noopener noreferrer" href="https://de.tradingview.com/chart/?symbol=${encodeURIComponent(v.tradingview_symbol)}">In TradingView öffnen</a>` : '<p class="mut">Der Link zu TradingView erscheint bei echten Werten.</p>'}
<h3>Das wird geprüft</h3><p class="mut">OK heißt nur: Regel eingehalten. Es ist keine Kaufempfehlung. Wie wichtig dir ein Punkt ist, entscheidest du.</p><h3>Sperrt bei Verstoß</h3>${list(true)}<h3>Nur zur Information</h3>${list(false)}</section>
<section><div class="box"><div class="big">${r.blocked ? 'Gesperrt' : pct(z.cost / r.depot) + ' des Depots'}</div>${r.blocked ? '<p>Mindestens eine Pflichtregel ist verletzt. Das lässt sich nicht übergehen.</p>' : `<p>Begrenzt durch: ${z.limit}</p><dl><dt>Verlust am Stopp inkl. Gebühren</dt><dd>${pct(z.maxLoss / r.depot, 2)}</dd><dt>Gesamtrisiko danach</dt><dd>${pct(r.totalRisk / r.depot, 2)}</dd><dt>Cash danach</dt><dd>${pct(cashAfter / r.depot)}</dd></dl><p class="mut">Bei einer Kurslücke kann der Verlust höher ausfallen.</p>`}
${!r.blocked && r.needsClusterAck ? `<label style="display:flex;gap:10px;align-items:center"><input type="checkbox" id="ack"${S.ack ? ' checked' : ''} style="width:24px;min-height:24px;flex:none;margin:0">Ich gehe das Klumpenrisiko von ${pct(r.clusterShare)} bewusst ein</label>` : ''}
<div class="acts"><button class="pri" data-a="plan"${r.blocked || (r.needsClusterAck && !S.ack) ? ' disabled' : ''}>Trade planen</button><button data-a="reject">Verwerfen</button></div>
${S.rejecting ? '<label>Grund<input id="why" autocomplete="off" placeholder="z. B. Markt zu schwach"></label><div class="acts"><button data-a="rejectok">Ablehnung speichern</button></div>' : ''}</div>
${r.blocked ? '' : `<h3>Order für Trade Republic</h3>${S.showQty ? `<pre id="note">Kauf ${esc(c.name)}
Limit-Order: ${z.qty} Stück zu ${eur(entry)}
Danach Stop-Order: ${z.qty} Stück bei ${eur(stop)}${v.us ? '\nErst nach US-Börsenöffnung' : ''}</pre><div class="acts"><button data-a="copy">Notiz kopieren</button><button data-a="qty">Wieder verbergen</button></div>` : '<p class="mut">Die Stückzahl ist verborgen, weil sich daraus der Depotwert errechnen lässt.</p><button data-a="qty">Stückzahl zeigen</button>'}`}</section></div>`;
}

const VIEWS = { heute: 'Heute', watchlist: 'Watchlist', pruefen: 'Prüfen' } as const;
const view = (): keyof typeof VIEWS => (location.hash === '#pruefen' ? 'pruefen' : location.hash === '#watchlist' ? 'watchlist' : 'heute');
const paint = () => { const box = document.getElementById('chart'); if (box) drawChart(box, demo.HISTORY[demo.CANDIDATES[S.form.i].name], num(S.form.entry), num(S.form.stop), S.lines); };
function render() {
  const v = view();
  $('nav').innerHTML = Object.entries(VIEWS).map(([k, n]) => `<a href="#${k}"${k === v ? ' aria-current="page"' : ''}>${n}</a>`).join('');
  $('msg').textContent = S.msg;
  $('mode').textContent = v === 'watchlist' ? (watchlistReady() ? 'Echte Kurse aus deinem privaten Speicher' : 'Nicht verbunden') : 'Demomodus mit fiktiven Werten und simulierten Kursen';
  if (v === 'watchlist') { $('hero').innerHTML = ''; $('app').innerHTML = watchlist(rules); watchlistPaint(S.lines); return; }
  if (v === 'heute') { const t = tasks(); hero(t); $('app').innerHTML = today(t); } else { $('hero').innerHTML = ''; $('app').innerHTML = examine(); paint(); }
}

document.addEventListener('click', ev => {
  const b = (ev.target as Element).closest<HTMLElement>('[data-a]');
  if (!b) return;
  if (b.dataset.a!.startsWith('w-')) { watchlistClick(b, () => { if (view() === 'watchlist') render(); }); return; }
  const c = demo.CANDIDATES[S.form.i];
  switch (b.dataset.a) {
    case 'sim': S.sim.cluster = b.dataset.c!; if (!S.sim.drop) S.sim.drop = 15; $<HTMLInputElement>('sim').value = String(-S.sim.drop); simulate(); return;
    case 'line': { const k = b.dataset.k as LineKey; S.lines[k] = !S.lines[k]; b.setAttribute('aria-pressed', String(S.lines[k])); paint(); watchlistPaint(S.lines); return; }
    case 'copy': navigator.clipboard.writeText($('note').textContent!).then(() => { $('msg').textContent = 'Notiz kopiert.'; }, () => { $('msg').textContent = 'Kopieren nicht möglich. Bitte den Text markieren.'; }); return;
    case 'open': choose(Number(b.dataset.i)); S.msg = ''; if (view() === 'pruefen') break; location.hash = 'pruefen'; return;
    case 'qty': S.showQty = !S.showQty; break;
    case 'reject': S.rejecting = true; break;
    case 'rejectok': { const why = $<HTMLInputElement>('why').value.trim(); if (!why) { $('msg').textContent = 'Bitte einen Grund angeben.'; return; } add({ type: 'reject', name: c.name, text: why }); S.rejecting = false; S.msg = 'Ablehnung gespeichert. Im Demomodus gilt das nur bis zum Neuladen.'; break; }
    case 'plan': {
      const entry = num(S.form.entry), stop = num(S.form.stop), r = check(S.form.i, entry, stop, S.form.risk);
      if (r.blocked || (r.needsClusterAck && !S.ack)) return;
      const cluster = demo.UNIVERSE.find(u => u.name === c.name)!.cluster;
      if (r.needsClusterAck) add({ type: 'note', name: c.name, text: `Klumpenrisiko bewusst akzeptiert: ${cluster} ${pct(r.clusterShare)}` });
      add({ type: 'plan', trade: crypto.randomUUID(), name: c.name, cluster, setup: c.setup, qty: r.size.qty, limit: entry, stop });
      S.ack = false; S.msg = 'Trade geplant. Im Demomodus gilt das nur bis zum Neuladen.'; location.hash = 'heute'; return;
    }
    default: return;
  }
  render(); S.msg = '';
});
document.addEventListener('input', ev => {
  const t = ev.target as HTMLInputElement;
  if (t.id === 'sim') { S.sim.drop = -Number(t.value); simulate(); return; }
  if (t.id === 'ack') S.ack = t.checked;
  else if (t.id === 'cand') choose(Number(t.value));
  else if (t.id === 'risk') { S.form.risk = Number(t.value); S.ack = false; }
  else if (t.id === 'entry' || t.id === 'stop') { S.form[t.id] = t.value; S.ack = false; }
  else return;
  const at = t.type === 'text' ? t.selectionStart : null, id = t.id;
  render();
  const el = document.getElementById(id) as HTMLInputElement | null;
  el?.focus();
  if (el && at !== null) el.setSelectionRange(at, at);
});
addEventListener('hashchange', () => { S.showQty = false; closeSettings(); render(); scrollTo(0, 0); S.msg = ''; });
watchlistStart(() => { if (view() === 'watchlist') render(); });
choose(0);
render();
