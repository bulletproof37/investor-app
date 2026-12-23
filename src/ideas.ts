import { num } from './bookings';
import { pct } from './engine/evaluate';
import { FOLLOW, tally, type Idea, type IdeaState } from './engine/ideas';
import { fromFound, type Found } from './engine/scan';
import type { Rules, Value } from './engine/types';
import type { World } from './world';

const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const day = (d: string) => d.split('-').reverse().join('.');
const money = (x: number, c: string) => x.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ' + (c === 'EUR' ? '€' : esc(c));
const points = (x: number) => `${x < 0 ? '−' : '+'}${Math.abs(x).toFixed(0)} Punkte`;
const later = (d: string, n: number) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
export const markText = (i: Idea, mark = i.mark) => (i.dir === 'up' ? `über ${money(mark, i.currency)} steigt` : `auf ${money(mark, i.currency)} fällt`);

/** Zustand der Eingabe. Bleibt beim Neuzeichnen erhalten. */
export const I = { q: '', sel: null as Value | null, found: null as Value[] | null, searching: false, note: '' };
export const ideaReset = () => { I.q = ''; I.sel = null; I.found = null; I.note = ''; };

const pick = (v: Value, from: string, k: number, known: boolean) => `<div class="row"><div><b>${esc(v.name)}</b><br><span class="mut">${esc(v.data_symbol ?? '')}, Handel in ${esc(v.currency ?? '')}${known ? ', auf der Watchlist' : ''}${v.leverage !== 1 ? '. <b class="WARN">Gehebelt, laut deinen Regeln nicht handelbar</b>' : ''}</span></div><button data-a="i-pick" data-from="${from}" data-id="${k}" aria-label="${esc(v.name)}, ${esc(v.data_symbol ?? '')} auswählen">Auswählen</button></div>`;

/** Bekannte Werte: Watchlist zuerst, dann alle durchsuchten. */
export function localHits(q: string, w: World, names: Value[]): Value[] {
  const s = q.trim().toLowerCase();
  if (s.length < 2) return [];
  const have = new Set(w.values.map(v => v.data_symbol)), rank = (v: Value) => (v.name.toLowerCase().startsWith(s) || v.data_symbol?.toLowerCase() === s ? 0 : 1);
  return [...w.values, ...names.filter(v => !have.has(v.data_symbol))].filter(v => [v.name, v.data_symbol, v.isin].some(x => x?.toLowerCase().includes(s))).sort((a, b) => rank(a) - rank(b)).slice(0, 6);
}
export function hitList(w: World, names: Value[]): string {
  const have = new Set(w.values.map(v => v.data_symbol)), l = localHits(I.q, w, names), long = I.q.trim().length > 1;
  return `${l.map((v, k) => pick(v, 'local', k, have.has(v.data_symbol))).join('')}
${long && !l.length ? '<p class="mut">Unter den bekannten Werten nicht gefunden.</p>' : ''}
${long && w.real ? `<div class="acts"><button data-a="i-lookup"${I.searching ? ' disabled' : ''}>${I.searching ? 'Suche läuft, etwa eine Minute …' : 'Weltweit suchen'}</button></div>` : ''}
${I.note ? `<p role="alert">${esc(I.note)}</p>` : ''}${I.found ? `<h3>Weltweit gefunden</h3><p class="mut">Wähle die Börse, die der Analyst meint. Dort wird die Kursmarke geprüft.</p>${I.found.map((v, k) => pick(v, 'found', k, have.has(v.data_symbol))).join('')}` : ''}`;
}
export const foundValues = (l: Found[], isin: string | null) => l.map(f => fromFound(f, isin));

function form(w: World, r: Rules, busy: boolean, sources: string[]): string {
  const v = I.sel;
  if (!v) return `<label for="i-q">Um welchen Wert geht es?</label><input id="i-q" autocomplete="off" spellcheck="false" placeholder="Name, Kürzel oder ISIN" value="${esc(I.q)}"><div id="i-hits">${hitList(w, [])}</div>`;
  const known = w.values.some(x => x.data_symbol === v.data_symbol && x.name === v.name), cur = v.currency ?? 'EUR';
  const themes = [...new Set([v.cluster, ...w.values.map(x => x.cluster), 'Technologie', 'Finanzen', 'Industrie', 'Energie', 'Konsum', 'Pharma', 'Rohstoffe', 'Sonstige'])];
  return `<p><b>${esc(v.name)}</b> <span class="mut">${esc(v.data_symbol ?? '')}, Handel in ${esc(cur)}</span> <button data-a="i-reset">Anderer Wert</button></p>
<div class="form fi"><label>Quelle<input id="i-source" list="i-sources" autocomplete="off" maxlength="80" placeholder="Wer, wo"></label><datalist id="i-sources">${sources.map(s => `<option value="${esc(s)}">`).join('')}</datalist>
<label>Interessant, wenn der Kurs<select id="i-dir"><option value="up">steigt über</option><option value="down">fällt auf</option></select></label>
<label>Kursmarke<input id="i-mark" inputmode="decimal" autocomplete="off"></label>
<label>Währung der Marke<select id="i-cur">${[...new Set([cur, 'EUR'])].map(c => `<option>${esc(c)}</option>`).join('')}</select></label>
<label>Gilt bis<input id="i-until" type="date" value="${later(w.today, r.ideas.expire_days)}"></label>
${known ? '' : `<label>Thema fürs Klumpenrisiko<select id="i-cluster">${themes.map(t => `<option>${esc(t)}</option>`).join('')}</select></label>`}</div>
<details><summary>Begründung, Stopp und Ziel des Analysten</summary><div class="form fi"><label>Warum<input id="i-text" autocomplete="off" maxlength="300"></label><label>Sein Stopp<input id="i-stop" inputmode="decimal" autocomplete="off"></label><label>Sein Ziel<input id="i-target" inputmode="decimal" autocomplete="off"></label></div><p class="mut">Wird nur notiert und ändert keine deiner Regeln.</p></details>
${cur === 'GBP' ? '<p class="mut">Londoner Kurse stehen oft in Pence. Hier bitte in Pfund eintragen: 2150 Pence sind 21,50.</p>' : ''}
<div class="acts"><button class="pri" data-a="i-save"${busy ? ' disabled' : ''}>Idee speichern</button></div>${known ? '' : '<p class="mut">Der Wert kommt damit auf deine Watchlist, zunächst nur zum Beobachten.</p>'}`;
}

/** Liest das Formular. Wirft bei unklaren Eingaben. */
export function ideaEntry(get: (id: string) => string, name: string, today: string): Record<string, unknown> {
  const source = get('i-source').trim().replace(/\s+/g, ' '), mark = num(get('i-mark')), until = get('i-until'), text = get('i-text').trim();
  if (!source) throw new Error('Bitte die Quelle eintragen, zum Beispiel „Analyst X, Podcast“.');
  if (!(mark > 0)) throw new Error('Kursmarke: Bitte eine Zahl größer null eingeben, zum Beispiel 12,50.');
  if (!/^\d{4}-\d\d-\d\d$/.test(until) || until <= today) throw new Error('Gilt bis: Bitte ein Datum in der Zukunft wählen.');
  const optional = (id: string, what: string) => { const t = get(id).trim(); if (!t) return {}; const x = num(t); if (!(x > 0)) throw new Error(`${what}: Bitte eine Zahl eingeben oder das Feld leer lassen.`); return { [id.slice(2)]: x }; };
  return { type: 'idea', name, source, dir: get('i-dir') === 'down' ? 'down' : 'up', mark, currency: get('i-cur'), until, ...(text ? { text } : {}), ...optional('i-stop', 'Stopp'), ...optional('i-target', 'Ziel') };
}

const past = (s: IdeaState, today: string, r: Rules) => !!s.idea.ended || s.state === 'abgelaufen' || (s.state === 'erreicht' && s.age > r.ideas.watch_days) || (s.state === 'wartet' && s.idea.until < today);

export function ideasPage(w: World, all: IdeaState[], r: Rules, busy: boolean): string {
  const rank = (s: IdeaState) => (s.ready ? 0 : s.state === 'erreicht' ? 1 : s.state === 'offen' ? 2 : 3);
  const now = all.filter(s => !past(s, w.today, r)).sort((a, b) => rank(a) - rank(b) || a.distance - b.distance), ready = now.filter(s => s.ready).length;
  const gone = all.filter(s => !s.idea.ended && past(s, w.today, r) && !s.hit), hits = all.filter(s => s.hit).sort((a, b) => b.hit!.localeCompare(a.hit!)), sum = tally(all);
  const card = (s: IdeaState) => {
    const i = s.idea, v = w.values.find(x => x.name === i.name), split = s.mark !== i.mark;
    const chk = (cls: string, word: string, title: string, text: string) => `<div class="chk"><b class="${cls}">${word}</b><p><b>${title}:</b> ${text}</p></div>`;
    return `<section class="idea"><h3>${esc(i.name)}</h3><p class="mut">${esc(i.source)}, ${day(i.date)}: interessant, wenn der Kurs ${markText(i, s.mark)}${split ? ' (an einen Aktiensplit angepasst)' : ''}. Gilt bis ${day(i.until)}.${i.text ? ' ' + esc(i.text) : ''}${i.stop ? ` Sein Stopp: ${money(i.stop, i.currency)}.` : ''}${i.target ? ` Sein Ziel: ${money(i.target, i.currency)}.` : ''}</p>
${s.state === 'wartet' ? chk('WARN', 'Wartet', 'Kursdaten', 'Sie kommen mit dem nächsten Abruf, meist in ein bis zwei Minuten.')
      : (s.hit ? chk('OK', 'Ja', 'Kursmarke erreicht', `am ${day(s.hit)}, der Kurs ist jetzt ${pct(s.distance)} davon entfernt.${s.late ? ' ' + s.late : ''}`) : chk('mut', 'Offen', 'Kursmarke', `noch ${pct(s.distance)} entfernt.`))
      + chk(s.locks.length ? 'FAIL' : 'OK', s.locks.length ? 'Gesperrt' : 'Frei', 'Deine Regeln', s.locks.length ? esc(s.locks.join(' ')) : 'keine Sperre.')
      + (v && !v.tr_confirmed ? '<p class="mut">Noch nicht zum Handel freigegeben.</p>' : '')}
<div class="acts">${s.state === 'wartet' ? '' : `<button data-a="open" data-n="${esc(i.name)}" aria-label="${esc(i.name)} prüfen">Prüfen</button>`}<button data-a="i-end" data-id="${esc(i.id)}" aria-label="Idee zu ${esc(i.name)} entfernen"${busy ? ' disabled' : ''}>Entfernen</button></div></section>`;
  };
  const months = ['1 Monat', '3 Monaten', '6 Monaten'];
  const follow = (f: (number | null)[], from?: number[]) => f.map((x, k) => `${x === null ? '<span class="mut">offen</span>' : `<b>${points(x)}</b>`} <span class="mut">nach ${months[k]}${from && x !== null ? `, aus ${from[k]} ${from[k] === 1 ? 'Idee' : 'Ideen'}` : ''}</span>`).join('<br>');
  return `<h2>${ready ? `${ready} von ${now.length} Ideen: Marke erreicht, keine Sperre` : now.length ? 'Noch keine Idee ist so weit' : 'Noch keine offenen Ideen'}</h2>
<p>Hier merkst du dir Tipps von Analysten. Die App prüft zwei Dinge getrennt: Ist die Kursmarke erreicht? Und sperrt eine deiner Regeln? Die Meinung des Analysten ändert keine Regel.</p>
${now.map(card).join('')}
<h3>Neue Idee</h3>${form(w, r, busy, [...new Set(all.map(s => s.idea.source))])}
${gone.length ? `<details><summary>Abgelaufen, Marke nie erreicht (${gone.length})</summary>${gone.map(s => `<div class="row"><div><b>${esc(s.idea.name)}</b><br><span class="mut">${esc(s.idea.source)}, bis ${day(s.idea.until)}</span></div></div>`).join('')}</details>` : ''}
<h3>Was wurde aus den Ideen?</h3><p class="mut">Gemessen ab dem Schlusskurs des Tages, an dem die Marke erreicht war, im Vergleich zum Index. Auch entfernte und abgelaufene Ideen zählen mit, sonst sähe das Ergebnis zu gut aus.</p>
${hits.length ? `${hits.length < r.ideas.min_sample ? `<p><b class="WARN">Noch nicht aussagekräftig:</b> ${hits.length} von mindestens ${r.ideas.min_sample} Ideen.</p>` : ''}
<h3>Durchschnitt</h3>${sum.map(t => `<div class="row"><div><b>${esc(t.label)}</b><br><span class="mut">${t.count} ${t.count === 1 ? 'Idee' : 'Ideen'}</span></div><div>${follow(t.mean, t.measured)}</div></div>`).join('')}
<h3>Einzeln</h3>${hits.map(s => `<div class="row"><div><b>${esc(s.idea.name)}</b><br><span class="mut">${esc(s.idea.source)}, Marke erreicht am ${day(s.hit!)}</span></div><div>Deine Chartregeln damals:<br><span class="mut">${s.then!.locked ? 'gesperrt. ' + esc(s.then!.reason) : 'keine Sperre'}</span></div><div>${follow(s.follow)}</div></div>`).join('')}` : `<p>Noch hat keine Idee ihre Marke erreicht. Danach stehen hier die Ergebnisse nach etwa 1, 3 und 6 Monaten (${FOLLOW.join(', ')} Handelstage).</p>`}`;
}
