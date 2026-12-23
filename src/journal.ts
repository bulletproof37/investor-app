import { label } from './bookings';
import { readJournal, voidedIds, type Journal, type Remark, type SetupStats, type Trade } from './engine/journal';
import type { Rules, Setup } from './engine/types';
import type { World } from './world';

const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const day = (d: string) => d.split('-').reverse().join('.');
const fixed = (x: number) => { const t = Math.abs(x).toFixed(1).replace('.', ','); return (t === '0,0' ? '' : x < 0 ? '−' : '+') + t; };
const R = (x: number) => `${fixed(x)} R`;
export const percent = (x: number) => `${fixed(x * 100)} %`;
const SETUP: Record<Setup, string> = { pullback: 'Pullback', breakout: 'Breakout', sector_etf: 'Sektor-ETF' };
const setupName = (s: Setup | null) => (s ? SETUP[s] : 'Alle Setups');
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Zustand der Notiz. Bleibt erhalten, falls das Speichern scheitert. */
export const J = { name: '', text: '' };
export const journalReset = () => { J.name = J.text = ''; };
export const journal = (w: World) => readJournal(w.ledger, w.book, w.prices);

/** Entwicklung von Wert und Index seit einem Tag. null, solange kein neuerer Schlusskurs da ist. */
export function since(w: World, name: string, date: string): { value: number; index: number } | null {
  if (!w.history[name]?.length) return null;
  const v = w.versus(name), m = new Map(v.index.map(b => [b.date, b.adjClose])), both = v.bars.filter(b => m.has(b.date)), from = both.filter(b => b.date <= date).pop(), to = both[both.length - 1];
  return from && to.date > from.date ? { value: to.adjClose / from.adjClose - 1, index: m.get(to.date)! / m.get(from.date)! - 1 } : null;
}
const sinceText = (w: World, x: Remark) => { const s = since(w, x.name, x.date); return s ? `Seitdem ${percent(s.value)}, Index ${percent(s.index)}` : 'Entwicklung noch offen'; };
const statText = (s: SetupStats) => `${count(s.count, 'Trade', 'Trades')}, ${s.wins} mit Gewinn (${Math.round(s.wins / s.count * 100)} %)`;
const period = (t: Trade) => (t.closed ? `${t.opened ? day(t.opened) + ' bis ' : 'verkauft am '}${day(t.closed)}` : t.opened ? `seit ${day(t.opened)}` : t.setup ? t.status : 'im Bestand');
const thin = (j: Journal, r: Rules) => (j.stats.length && j.stats[0].count < r.journal.min_sample ? `${j.stats[0].count} von mindestens ${r.journal.min_sample} Trades` : '');

export function journalPage(w: World, r: Rules, busy: boolean): string {
  const j = journal(w), done = j.trades.filter(t => t.status === 'abgeschlossen'), open = j.trades.filter(t => t.status === 'offen' || t.status === 'geplant'), off = j.trades.filter(t => t.status === 'gestrichen');
  const max = Math.max(2, ...done.map(t => Math.abs(t.r!)));
  const steps = (t: Trade) => `<details><summary aria-label="Verlauf von ${esc(t.name)}">Verlauf</summary>${t.steps.map(s => `<p class="mut">${day(s.date)}: ${s.text}</p>`).join('')}</details>`;
  const row = (t: Trade) => `<div class="row"><div><b>${esc(t.name)}</b><br><span class="mut">${t.setup ? SETUP[t.setup] + ', ' : ''}${period(t)}</span>${t.setup ? steps(t) : ''}</div>${t.r !== null ? `<div class="rbar" aria-hidden="true"><i class="${t.r < 0 ? 'neg' : ''}" style="width:${Math.abs(t.r) / max * 50}%"></i></div>` : ''}<div class="val">${t.r !== null ? `<b>${R(t.r)}</b><br>` : ''}${t.result === null ? '' : `<span class="mut">${percent(t.result)}${t.closed ? '' : ' seit Einstieg'}</span>`}</div></div>`;
  const remark = (x: Remark, extra = '') => `<div class="row"><div><b>${esc(x.name)}</b><br>${esc(x.text)}${x.voided ? ' <span class="mut">(aufgehoben)</span>' : ''}<br><span class="mut">${day(x.date)}</span></div>${extra ? `<div class="val mut">${extra}</div>` : ''}</div>`;
  const names = [...new Set([...j.trades, ...j.holdings, ...j.rejects].map(x => x.name).concat(w.values.map(v => v.name)))], less = thin(j, r);
  return `<h2>${j.stats.length ? `${count(done.length, 'abgeschlossener Trade', 'abgeschlossene Trades')}, im Schnitt ${R(j.stats[0].mean)}` : 'Noch kein Trade abgeschlossen'}</h2>
<p>1 R ist der Verlust, den du beim Kauf höchstens eingeplant hast. +2 R heißt: doppelt so viel gewonnen, wie du riskiert hast. −1 R heißt: genau am Stopp verkauft. Gebühren sind abgezogen.</p>
${j.stats.length ? `${less ? `<p><b class="WARN">Noch nicht aussagekräftig:</b> ${less}.</p>` : ''}<h3>Welches Setup funktioniert bei dir?</h3>${j.stats.map(s => `<div class="row"><div><b>${setupName(s.setup)}</b><br><span class="mut">${statText(s)}</span></div><div class="val"><b>${R(s.mean)}</b><br><span class="mut">im Schnitt</span></div></div>`).join('')}
<h3>Abgeschlossen</h3>${done.map(row).join('')}` : ''}
${open.length ? '<h3>Laufend</h3>' + open.map(row).join('') : ''}
${j.holdings.length ? '<h3>Langfristiger Bestand</h3><p class="mut">Ohne Stopp, deshalb ohne R. Zählt oben nicht mit.</p>' + j.holdings.map(row).join('') : ''}
<h3>Verworfen</h3><p class="mut">Was wurde aus Werten, die du nicht gekauft hast?</p>${j.rejects.map(x => remark(x, sinceText(w, x))).join('') || '<p>Noch nichts verworfen. Das geht unter „Prüfen“.</p>'}
<h3>Regelverstöße</h3>${j.violations.map(x => remark(x)).join('') || '<p>Bisher keine.</p>'}
${off.length ? `<details><summary>Gestrichene Pläne (${off.length})</summary>${off.map(row).join('')}</details>` : ''}
<h3>Notizen</h3><p class="mut">Notizen und Ablehnungsgründe sind auf dieser Seite sichtbar. Schreibe keine Eurobeträge hinein, wenn du sie jemandem zeigst.</p>
<div class="form fi"><label>Wert<select id="j-name">${names.map(n => `<option${n === J.name ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></label><label>Was willst du dir merken?<input id="j-text" autocomplete="off" maxlength="500" value="${esc(J.text)}"></label></div><div class="acts"><button data-a="j-note"${busy ? ' disabled' : ''}>Notiz speichern</button></div>
${j.notes.map(x => remark(x)).join('')}
<h3>Exportieren</h3><div class="split even"><div class="box"><b>Zum Teilen</b><p>Nur Prozent und R. Ohne Eurobeträge, Stückzahlen, Kurse und ohne deine eigenen Texte.</p><div class="acts"><button class="pri" data-a="j-export" data-id="share-md">Als Text</button><button data-a="j-export" data-id="share-csv">Als Tabelle</button></div></div>
<div class="box"><b>Privat</b><p>Alles, mit Eurobeträgen und Stückzahlen. Nur für dich.</p><div class="acts"><button data-a="j-export" data-id="private-md">Für Obsidian</button><button data-a="j-export" data-id="private-csv">Als Tabelle</button><button data-a="j-export" data-id="private-json">Als Sicherung</button></div></div></div>`;
}

const md = (s: string) => s.replace(/\s+/g, ' ').replace(/[\\`*_[\]<>#|]/g, '\\$&');
/** Tabelle für deutsches Excel. Texte, die wie Formeln aussehen, werden entschärft. */
const csv = (rows: (string | number | null | undefined)[][]) => '\ufeff' + rows.map(l => l.map(x => {
  if (typeof x === 'number') return String(x).replace('.', ',');
  const t = (x ?? '').replace(/\s+/g, ' ');
  return `"${(/^[=+\-@]/.test(t) ? "'" + t : t).replace(/"/g, '""')}"`;
}).join(';')).join('\r\n') + '\r\n';
const one = (x: number | null, f = 1) => (x === null ? null : Math.round(x * f * 10) / 10);
const list = (title: string, l: string[]) => (l.length ? `\n## ${title}\n\n${l.map(x => '- ' + x).join('\n')}\n` : '');

/** Baut eine Exportdatei. „share“ liest nur aus dem Journal, das keine Beträge kennt, nie aus dem Protokoll. */
export function exportFile(kind: string, w: World, r: Rules): { name: string; type: string; text: string } {
  const [mode, ext] = kind.split('-'), j = journal(w), share = mode === 'share';
  const out = (type: string, text: string) => ({ name: `setup-depot-${w.real ? '' : 'demo-'}${share ? 'zum-teilen' : 'privat'}-${w.today}.${ext}`, type: type + ';charset=utf-8', text });
  const demo = w.real ? '' : '\nDemo: Alle Werte sind erfunden.\n';
  const line = (t: Trade) => `${md(t.name)}${t.setup ? ` (${SETUP[t.setup]})` : ''}, ${period(t)}${t.r === null ? '' : `: ${R(t.r)}`}${t.result === null ? '' : `, ${percent(t.result)}${t.closed ? '' : ' seit Einstieg'}`}`;
  const less = thin(j, r), stats = list('Auswertung', j.stats.map(s => `${setupName(s.setup)}: im Schnitt ${R(s.mean)}, ${statText(s)}`).concat(less ? [`Noch nicht aussagekräftig: ${less}`] : []));
  const done = j.trades.filter(t => t.status === 'abgeschlossen'), open = j.trades.filter(t => t.status === 'offen'), about = `1 R ist der Verlust, der beim Kauf höchstens eingeplant war. Ergebnisse abgeschlossener Trades nach Gebühren.`;
  if (kind === 'share-md') return out('text/markdown', `# Setup-Depot, ${day(w.today)}\n${demo}\n${about} Keine Anlageberatung.\n${stats}${list('Abgeschlossen', done.map(line))}${list('Laufend', open.map(line))}${list('Langfristiger Bestand', j.holdings.map(line))}${list('Verworfen', j.rejects.map(x => `${md(x.name)}, ${day(x.date)}. ${sinceText(w, x)}`))}${list('Regelverstöße', j.violations.map(x => `${md(x.name)}, ${day(x.date)}`))}`);
  if (kind === 'share-csv') return out('text/csv', csv([['Wert', 'Setup', 'Stand', 'Gekauft', 'Verkauft', 'Ergebnis in %', 'R'], ...[...done, ...open, ...j.holdings].map(t => [t.name, t.setup ? SETUP[t.setup] : 'Langfristig', t.status, t.opened, t.closed, one(t.result, 100), one(t.r)])]));
  const gone = voidedIds(w.ledger), names = new Map(w.ledger.flatMap(e => (e.type === 'plan' || e.type === 'holding' ? [[e.trade, e.name] as const] : [])));
  if (kind === 'private-md') {
    const all = w.ledger.filter(e => e.type !== 'void' && e.type !== 'idea_end').map(e => `${day(e.date)}: ${md(label(e, names))}${gone.has(e.id) ? ' (aufgehoben)' : ''}`).reverse();
    return out('text/markdown', `---\ntitle: Setup-Depot Journal\ndate: ${w.today}\n---\n\n# Setup-Depot Journal, ${day(w.today)}\n${demo}\n**Privat:** enthält Eurobeträge und Stückzahlen. ${about}\n${stats}${list('Abgeschlossen', done.map(line))}${list('Laufend', open.map(line))}${list('Langfristiger Bestand', j.holdings.map(line))}${list('Verworfen', j.rejects.map(x => `${md(x.name)}, ${day(x.date)}: ${md(x.text)}. ${sinceText(w, x)}`))}${list('Regelverstöße', j.violations.map(x => `${md(x.name)}, ${day(x.date)}: ${md(x.text)}`))}${list('Notizen', j.notes.map(x => `${md(x.name)}, ${day(x.date)}: ${md(x.text)}`))}${list('Alle Einträge', all)}`);
  }
  if (kind === 'private-csv') {
    const keys = ['qty', 'price', 'fee', 'limit', 'stop', 'amount', 'ratio', 'mark'] as const;
    return out('text/csv', csv([['Datum', 'Art', 'Wert', 'Stück', 'Kurs', 'Gebühr', 'Limit', 'Stopp', 'Betrag', 'Split', 'Kursmarke', 'Text', 'Aufgehoben', 'ID', 'Trade'], ...w.ledger.map(e => {
      const x = e as unknown as Record<string, string | number | undefined>;
      return [e.date, e.type, (x.name ?? names.get(String(x.trade)) ?? '') as string, ...keys.map(k => x[k]), x.text ?? x.source, gone.has(e.id) ? 'ja' : '', e.id, x.trade];
    })]));
  }
  if (kind === 'private-json') return out('application/json', JSON.stringify({ schema: 1, created: w.today, demo: !w.real, ledger: w.ledger }, null, 1) + '\n');
  throw new Error('Unbekannter Export');
}

export function download(f: { name: string; type: string; text: string }) {
  const a = document.createElement('a'), url = URL.createObjectURL(new Blob([f.text], { type: f.type }));
  a.href = url; a.download = f.name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
