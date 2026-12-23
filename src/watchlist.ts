import { drawChart, lineButtons, type LineKey } from './chart';
import { addValue, confirmValue, parseBenchmarks, parseFx, parseUniverse } from './engine/config';
import { pct } from './engine/evaluate';
import { judgeFund, parseFunds, passes, sellReasons, type Fund } from './engine/fundamentals';
import { judgeChart } from './engine/judge';
import { parseScan, type Found, type Scan } from './engine/scan';
import { readIdeas } from './engine/ideas';
import { formatLedger, parseLedger, readLedger, type Entry } from './engine/ledger';
import { distanceToHigh, relativeStrength } from './engine/indicators';
import { weekdaysBetween } from './engine/time';
import type { Rules, Value } from './engine/types';
import { legend, strength } from './legend';
import { fundDetails, M, modeBar, verdict } from './mode';
import { GitHubError, Repo, validRepo } from './github';
import { parsePrices, parseStatus, refresh, withScan, type Quote } from './market';
import type { Data } from './world';

const KEY = 'setup-depot.token', REPO = 'setup-depot.repo', WAIT = 120_000;
const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const store = (kind: 'sessionStorage' | 'localStorage') => ({
  get: (k: string) => { try { return window[kind].getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { window[kind].setItem(k, v); } catch { /* privater Modus: gilt dann nur bis zum Neuladen */ } },
  del: (k: string) => { try { window[kind].removeItem(k); } catch { /* nichts gespeichert */ } },
});
const session = store('sessionStorage'), local = store('localStorage');

const owner = /^([a-z0-9-]+)\.github\.io$/i.exec(location.hostname)?.[1];
const W = {
  token: session.get(KEY) ?? local.get(KEY) ?? '', repo: local.get(REPO) ?? (owner ? `${owner}/investor-data` : ''),
  data: null as Data | null, scan: null as Scan | null, funds: {} as Record<string, Fund>, scanning: false, names: [] as Value[],
  loading: false, refreshing: false, lastRefresh: 0, error: '', info: '', filter: 'Alle', open: '',
};
const SECTOR: Record<string, string> = { ki_semiconductors: 'Halbleiter', robotics_automation: 'Robotik', datacenter_energy: 'Rechenzentren', defence: 'Defence', big_tech: 'Big Tech', technology: 'Technologie', communication: 'Kommunikation', financials: 'Finanzen', consumer: 'Konsum', industrials: 'Industrie', energy: 'Energie', utilities: 'Versorger', real_estate: 'Immobilien', materials: 'Rohstoffe', cybersecurity: 'Cybersecurity', pharma_healthcare: 'Pharma', other: 'Sonstige' };
const money = (x: number, c: string) => x.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ' + c;
const signed = (x: number) => (Number.isFinite(x) ? (x < 0 ? '−' : '+') + pct(Math.abs(x)) : 'keine Angabe');
const when = (iso: string) => new Date(iso).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const day = (d: string) => d.split('-').reverse().join('.');

/** Die Suche ist Zugabe: Fehlt sie oder ist sie beschädigt, läuft der Rest trotzdem. */
async function loadScan(r: Repo) {
  await Promise.all([
    r.text('scan.json', 'scan').then(t => { W.scan = parseScan(t); }).catch(() => { /* alter Stand bleibt */ }),
    r.text('fundamentals.json', 'scan').then(t => { W.funds = parseFunds(t); }).catch(() => { /* ohne Fundamentaldaten gilt „Offen“ */ }),
  ]);
  if (W.data) W.data = { ...W.data, funds: W.funds };
}
/** Wartet im Hintergrund, bis auch die Suche zu dieser Anfrage fertig ist. */
async function followScan(id: string) {
  const r = new Repo(W.repo, W.token);
  W.scanning = true;
  for (let i = 0; i < 30 && W.token; i++) {
    await new Promise(f => setTimeout(f, 8000));
    try { if ((JSON.parse(await r.text('scan-status.json', 'scan')) as { request?: string }).request === id) { await loadScan(r); break; } } catch { /* Zweig wird gerade ersetzt */ }
  }
  W.scanning = false; again();
}
async function loadAll() {
  const r = new Repo(W.repo, W.token);
  const [uni, prices, status, led] = await Promise.all([r.text('config/universe.yaml'), r.text('prices.json', 'prices'), r.text('status.json', 'prices'), r.file('ledger.json'), loadScan(r)]);
  const values = parseUniverse(uni);
  W.data = { values, bench: parseBenchmarks(uni), fx: parseFx(uni), ledger: led ? parseLedger(led.text) : [], quotes: withScan(parsePrices(prices), values, W.scan), status: parseStatus(status), funds: W.funds };
}
/** Hängt Buchungen an den neuesten Stand auf GitHub an. Rechnet vorher durch, ob das Ledger damit noch stimmt. */
export async function append(add: Entry[], r: Rules) {
  const repo = new Repo(W.repo, W.token);
  for (let i = 0; ; i++) {
    const f = await repo.file('ledger.json'), cur = f ? parseLedger(f.text) : [];
    const next = cur.some(e => e.id === add[0].id) ? cur : [...cur, ...add];
    if (next !== cur) {
      if (readLedger(next, r).cash < -0.005) throw new Error('Dafür reicht das Cash in der App nicht. Bitte zuerst unter Buchungen abgleichen.');
      try { await repo.write('ledger.json', formatLedger(next), f?.sha ?? null, 'Buchung aus der App'); }
      catch (e) { if (i === 0 && e instanceof GitHubError && (e.kind === 'conflict' || e.kind === 'network')) continue; throw e; }
    }
    if (W.data) W.data = { ...W.data, ledger: next };
    return;
  }
}
const pause = (ms: number) => new Promise<void>(f => setTimeout(f, ms));
/** Namen aller durchsuchten Werte, erst wenn jemand eine Idee eintragen will. */
export async function loadNames() {
  if (W.names.length || !W.token) return;
  try { const x: unknown = JSON.parse(await new Repo(W.repo, W.token).text('names.json', 'scan')); if (Array.isArray(x)) W.names = (x as Value[]).filter(v => typeof v?.name === 'string' && typeof v.data_symbol === 'string'); } catch { /* dann eben nur Watchlist und weltweite Suche */ }
}
/** Weltweite Suche über eine GitHub Action, denn der Browser darf die Kursquelle nicht direkt fragen. */
export async function lookup(q: string): Promise<Found[]> {
  const repo = new Repo(W.repo, W.token), id = crypto.randomUUID(), path = 'requests/lookup.json';
  await repo.write(path, JSON.stringify({ id, q }) + '\n', await repo.sha(path), 'Wert suchen');
  for (let i = 0; i < 36; i++) {
    await pause(5000);
    let x: { id?: string; error?: string | null; results?: Found[] };
    try { x = JSON.parse(await repo.text('lookup.json', 'lookup')) as typeof x; } catch { continue; } // Zweig fehlt noch oder wird ersetzt
    if (x.id !== id) continue;
    if (x.error || !Array.isArray(x.results)) throw new Error('Die Kursquelle antwortet gerade nicht. Bitte später noch einmal versuchen.');
    return x.results.filter(f => [f.symbol, f.name, f.currency, f.exchange, f.sector, f.industry].every(t => typeof t === 'string'));
  }
  throw new Error('Die Suche dauert ungewöhnlich lange. Bitte später noch einmal versuchen.');
}
/** Ein neuer Wert löst auf GitHub von selbst einen Abruf aus. Hier warten, bis seine Kurse da sind. */
export async function followPrices(symbol: string) {
  const repo = new Repo(W.repo, W.token);
  for (let i = 0; i < 30 && W.token && !W.data?.quotes[symbol]; i++) {
    await pause(8000);
    try { if (parseStatus(await repo.text('status.json', 'prices')).finishedAt !== W.data?.status.finishedAt) await loadAll(); } catch { /* nächster Versuch */ }
  }
  again();
}
export async function observe(v: Value) {
  const repo = new Repo(W.repo, W.token), f = await repo.file('config/universe.yaml');
  if (!f) throw new Error('universe.yaml fehlt');
  const text = addValue(f.text, v);
  if (text !== f.text) await repo.write('config/universe.yaml', text, f.sha, `${v.name} zur Watchlist`);
  if (W.data) { const values = parseUniverse(text); W.data = { ...W.data, values, quotes: withScan(W.data.quotes, values, W.scan) }; }
}
export async function approve(name: string, isin?: string) {
  const repo = new Repo(W.repo, W.token), f = await repo.file('config/universe.yaml');
  if (!f) throw new Error('universe.yaml fehlt');
  const text = confirmValue(f.text, name, isin);
  if (text !== f.text) await repo.write('config/universe.yaml', text, f.sha, `${name} zum Handel freigegeben`);
  if (W.data) W.data = { ...W.data, values: parseUniverse(text) };
}
export const live = () => ({ data: W.data, connected: !!W.token, loading: W.loading, error: W.error, scan: W.scan, funds: W.funds, scanning: W.scanning, names: W.names });
export const refreshBar = () => { const s = W.data!.status, n = Object.keys(s.failed).length, cool = Date.now() - W.lastRefresh < WAIT; return `<div class="acts" style="align-items:center"><button class="pri" data-a="w-refresh"${W.refreshing || cool ? ' disabled' : ''}>${W.refreshing ? 'Kurse werden geholt …' : 'Kurse jetzt aktualisieren'}</button><span class="mut">${W.refreshing ? 'Das dauert meist ein bis zwei Minuten. Du kannst weiterarbeiten.' : `Zuletzt abgerufen: ${when(s.finishedAt)} Uhr${n ? `, ${n} von ${s.total} fehlgeschlagen` : ''}`}</span></div>${note()}`; };
export const load = () => { if (W.token && !W.data && !W.loading && !W.error) document.dispatchEvent(new CustomEvent('w-load')); };

async function run(work: () => Promise<void>, flag: 'loading' | 'refreshing', render: () => void) {
  if (W.loading || W.refreshing) return;
  W[flag] = true; W.error = W.info = ''; render();
  try { await work(); } catch (e) { W.error = e instanceof Error ? e.message : String(e); }
  W[flag] = false; render();
}

const connect = () => `<h2>Mit deinem Speicher verbinden</h2><p>Die echten Kurse liegen in deinem privaten Repository. Dafür braucht dieses Gerät einmal deinen Zugangsschlüssel.</p>
<details><summary>So erstellst du den Schlüssel</summary><ol><li>Öffne <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener noreferrer">GitHub: neuer Fine-grained Token</a>.</li><li>Name: Setup-Depot. Ablauf: zum Beispiel 90 Tage.</li><li>Repository access: „Only select repositories“ und dort nur <b>investor-data</b>.</li><li>Permissions: „Contents“ auf „Read and write“. Sonst nichts.</li><li>Erstellen, kopieren und hier einfügen.</li></ol></details>
<div class="form fi" style="margin-top:14px"><label>Repository<input id="w-repo" autocomplete="off" spellcheck="false" value="${esc(W.repo)}" placeholder="name/investor-data"></label><label>Zugangsschlüssel<input id="w-token" type="password" autocomplete="off" spellcheck="false"></label></div>
<label style="display:flex;gap:10px;align-items:center"><input type="checkbox" id="w-keep" style="width:24px;min-height:24px;flex:none;margin:0">Auf diesem Gerät merken. Nur auf eigenen Geräten ankreuzen.</label>
<div class="acts"><button class="pri" data-a="w-connect"${W.loading ? ' disabled' : ''}>${W.loading ? 'Verbinde …' : 'Verbinden'}</button></div>${note()}`;
const note = () => (W.error ? `<p role="alert"><b class="FAIL">Fehler:</b> ${esc(W.error)}</p>` : W.info ? `<p>${esc(W.info)}</p>` : '');

function judge(v: Value, q: Quote | undefined, r: Rules, bench: Quote | undefined) {
  const b = q?.bars ?? [], last = b[b.length - 1];
  if (!q || !last) return null;
  const today = new Date().toLocaleDateString('sv-SE'), stale = weekdaysBetween(last.date, today) > r.data.max_stale_weekdays;
  const c = judgeChart(b, v.type, v.sector, r);
  const trouble = q.error ? `Abruf fehlgeschlagen: ${q.error}. Letzter gültiger Stand vom ${day(last.date)}.` : q.problem ?? (stale ? `Kurse sind veraltet, Stand ${day(last.date)}.` : '');
  const state = trouble ? 'Prüfen' : c.state, reason = trouble || c.reason;
  return { last, state, reason, change: b.length > 1 ? last.close / b[b.length - 2].close - 1 : NaN, rs: bench?.bars.length && !bench.problem ? relativeStrength(b, bench.bars, 126) : NaN, high: distanceToHigh(b) };
}

export function watchlist(r: Rules): string {
  if (!W.token || (!W.data && !W.loading && W.error)) return connect();
  if (!W.data) {
    if (!W.loading) queueMicrotask(() => document.dispatchEvent(new CustomEvent('w-load')));
    return '<h2>Kurse werden geladen …</h2>';
  }
  const today = new Date().toLocaleDateString('sv-SE'), { values, quotes, bench } = W.data, book = readLedger(W.data.ledger, r);
  const rows = values.map(v => ({ v, q: v.data_symbol ? quotes[v.data_symbol] : undefined })).map(x => ({ ...x, j: judge(x.v, x.q, r, quotes[bench[x.v.currency ?? '']]) })).map(x => ({ ...x, f: judgeFund(x.v.type, W.funds[x.v.data_symbol ?? ''], r, today) }));
  const order = ['Signal', 'Prüfen', 'Ruhig', 'Gesperrt'], grades = ['Solide', 'Gemischt', 'Offen', 'Schwach', 'ETF'];
  const fits = (x: (typeof rows)[number]) => !!x.j && x.j.state !== 'Prüfen' && passes(M.mode, x.j.state, x.f.grade), rank = (x: (typeof rows)[number]) => (M.mode === 'fund' ? grades.indexOf(x.f.grade) : order.indexOf(x.j?.state ?? 'Prüfen'));
  const shown = rows.filter(x => W.filter === 'Alle' || (W.filter === 'ETFs' ? x.v.type === 'etf' : x.v.sector === W.filter))
    .sort((a, b) => Number(fits(b)) - Number(fits(a)) || rank(a) - rank(b) || (b.j?.rs || -1e9) - (a.j?.rs || -1e9));
  const signals = rows.filter(fits).length, mine = new Set([...book.holdings, ...book.positions].map(p => p.name));
  const tips = new Set(readIdeas(W.data.ledger).filter(i => !i.ended && i.until >= today).map(i => i.name));
  return `<h2>${signals} von ${rows.length} Werten ${M.mode === 'chart' ? 'mit Chartsignal' : M.mode === 'fund' ? 'mit soliden Fundamentaldaten' : 'passen bei beidem'}</h2>
${modeBar(!Object.keys(W.funds).length)}
${refreshBar()}
<p class="mut">Signale entstehen nur aus abgeschlossenen Handelstagen. Der laufende Kurs steht getrennt daneben und kann verzögert sein. Ein Chartsignal ist keine Empfehlung.</p>
${legend(r)}
<div class="acts" role="group" aria-label="Filtern">${['Alle', 'ETFs', ...new Set(values.map(v => v.sector))].map(f => `<button data-a="w-filter" data-f="${esc(f)}" aria-pressed="${f === W.filter}"${f === W.filter ? ' class="pri"' : ''}>${esc(SECTOR[f] ?? f)}</button>`).join('')}</div>
${shown.map(({ v, q, j, f }) => {
    const see = verdict(j?.state ?? 'Prüfen', j?.reason ?? (q?.error ? 'Abruf fehlgeschlagen: ' + q.error : 'Noch keine Kursdaten.'), f), sell = mine.has(v.name) && j && j.state !== 'Prüfen' ? sellReasons(M.mode, q!.bars, f) : [], cur = v.currency ?? '', open = W.open === v.name;
    return `<div class="row"><span class="st">${see.badge}</span><div><b>${esc(v.name)}</b>${mine.has(v.name) ? ` <span class="mut">im Depot</span>${sell.length ? ' <b class="FAIL">Verkauf prüfen</b>' : ''}` : ''}${tips.has(v.name) ? ' <span class="mut">mit Idee</span>' : ''}<br><span class="mut">${see.why}</span></div>${j ? `<div><b>${money(j.last.close, cur)}</b> ${signed(j.change)}<br><span class="mut">Schluss ${day(j.last.date)}${q!.live ? `, aktuell ${money(q!.live.price, cur)} (${when(q!.live.time)})` : ''}</span></div><div><b>${strength(j.rs).value}</b><br><span class="mut">${strength(j.rs).text}, ${pct(Math.abs(j.high))} unter Hoch</span></div><button data-a="w-open" data-n="${esc(v.name)}" aria-expanded="${open}" aria-label="Chart zu ${esc(v.name)}">${open ? 'Schließen' : 'Chart'}</button>` : ''}</div>${open && j ? `<div class="box" style="background:none;padding:14px 0"><div id="w-chart" style="height:460px" role="img" aria-label="Kerzenchart ${esc(v.name)}"></div><div class="lns" role="group" aria-label="Linien im Chart">@@LINES@@</div>${fundDetails(f)}<p class="mut">${v.type === 'stock' ? `Quartalszahlen: ${q!.earnings ? day(q!.earnings) : 'Termin unbekannt'}. ` : ''}${v.isin ? `ISIN ${esc(v.isin)}. ` : 'ISIN noch nicht belegt. '}${v.tr_confirmed ? 'Zum Handel freigegeben.' : 'Wird nur beobachtet, noch nicht freigegeben.'}</p><div class="acts">${v.tradingview_symbol ? `<a class="btn" style="text-decoration:none" target="_blank" rel="noopener noreferrer" href="https://de.tradingview.com/chart/?symbol=${encodeURIComponent(v.tradingview_symbol)}">In TradingView öffnen</a>` : ''}</div><p class="mut">Chart: <a href="https://www.tradingview.com/" target="_blank" rel="noopener noreferrer" style="color:inherit">TradingView Lightweight Charts</a></p></div>` : ''}`;
  }).join('')}
<div class="acts"><button data-a="w-logout">Verbindung auf diesem Gerät trennen</button></div>`;
}

export function watchlistPaint(on: Record<LineKey, boolean>) {
  const box = document.getElementById('w-chart'), v = W.data?.values.find(x => x.name === W.open);
  if (!box || !v?.data_symbol) return;
  const l = box.nextElementSibling;
  if (l?.textContent === '@@LINES@@') l.innerHTML = lineButtons(on);
  drawChart(box, W.data!.quotes[v.data_symbol].bars, NaN, NaN, on);
}
export const closeSettings = () => { W.open = ''; if (W.data) W.error = W.info = ''; };

let again: () => void = () => {};
export const watchlistStart = (render: () => void) => { again = render; };
document.addEventListener('w-load', () => { void run(loadAll, 'loading', again); });

export function watchlistClick(b: HTMLElement, render: () => void) {
  const val = (id: string) => (document.getElementById(id) as HTMLInputElement).value.trim();
  switch (b.dataset.a) {
    case 'w-connect': {
      const repo = val('w-repo'), token = val('w-token'), keep = (document.getElementById('w-keep') as HTMLInputElement).checked;
      if (!validRepo(repo) || !token) { W.error = 'Bitte Repository (name/investor-data) und Schlüssel eintragen.'; W.repo = repo; render(); return; }
      W.repo = repo; W.token = token; W.data = null;
      void run(async () => {
        try { await loadAll(); } catch (e) { W.token = ''; throw e; }
        // erst speichern, wenn der Schlüssel nachweislich funktioniert
        local.set(REPO, repo); (keep ? local : session).set(KEY, token); (keep ? session : local).del(KEY);
      }, 'loading', render);
      return;
    }
    case 'w-logout': session.del(KEY); local.del(KEY); W.token = ''; W.data = null; W.scan = null; W.names = []; W.error = W.info = W.open = ''; break;
    case 'w-filter': W.filter = b.dataset.f!; W.open = ''; break;
    case 'w-open': W.open = W.open === b.dataset.n ? '' : b.dataset.n!; break;
    case 'w-refresh':
      if (Date.now() - W.lastRefresh < WAIT) return;
      W.lastRefresh = Date.now(); setTimeout(render, WAIT + 100);
      void run(async () => {
        const id = crypto.randomUUID(), s = await refresh(new Repo(W.repo, W.token), id, ms => new Promise(f => setTimeout(f, ms)));
        await loadAll();
        void followScan(id);
        const n = Object.keys(s.failed).length;
        W.info = n ? `Aktualisiert. ${n} Werte konnten nicht geladen werden und zeigen den letzten gültigen Stand.` : 'Alle Kurse sind aktualisiert.';
      }, 'refreshing', render);
      return;
  }
  render();
}
