import type { Rules } from './engine/types';

/** Bleibt beim Neuzeichnen offen, damit niemandem der Text beim Lesen zuklappt. */
export const legendState = { open: false };

/** Vorsprung vor dem Index in ganzen Prozentpunkten, mit Klartext darunter. */
export function strength(rs: number | null): { value: string; text: string } {
  if (rs === null || !Number.isFinite(rs)) return { value: 'keine Angabe', text: 'zum Index in 6 Monaten' };
  const n = Math.round(Math.abs(rs)), unit = n === 1 ? 'Punkt' : 'Punkte';
  return n === 0 ? { value: '0 Punkte', text: 'gleichauf mit dem Index in 6 Monaten' } : rs > 0 ? { value: `+${n} ${unit}`, text: 'besser als der Index in 6 Monaten' } : { value: `−${n} ${unit}`, text: 'schlechter als der Index in 6 Monaten' };
}

export function legend(r: Rules): string {
  const t = r.trend, g = r.fundamentals, p = (x: number) => `${Math.round(x * 100)}&nbsp;%`, row = (cls: string, word: string, text: string) => `<div class="chk"><b class="${cls}">${word}</b><p>${text}</p></div>`;
  return `<details class="legend" id="legend"${legendState.open ? ' open' : ''}><summary>Was bedeuten Signal, Solide, Gesperrt und die Punkte?</summary>
<h3>Chart: Ist jetzt ein guter Zeitpunkt?</h3>
${row('OK', 'Signal', `Der Aufwärtstrend stimmt, und am letzten Handelstag kam ein Einstiegszeichen dazu: Der Kurs dreht nach einem Rücksetzer wieder nach oben, oder er schließt über dem Hoch der letzten ${t.breakout_days} Handelstage. Bei Aktien muss dieser Ausbruch von viel Handel begleitet sein.`)}
${row('', 'Ruhig', 'Der Aufwärtstrend stimmt, aber es gibt gerade kein Einstiegszeichen. Abwarten.')}
${row('FAIL', 'Gesperrt', 'Der Aufwärtstrend fehlt. Er gilt nur, wenn der Kurs über der 200-Tage-Linie liegt, die 50-Tage-Linie ebenfalls, und die 50-Tage-Linie steigt. Nach einer Korrektur reicht es auch, wenn der Kurs wieder über der 50-Tage-Linie liegt und die 200-Tage-Linie steigt. Auch einzelne Pharma-Aktien und Werte mit zu kurzer Kurshistorie sind gesperrt. Der genaue Grund steht beim Wert. Gesperrt heißt: kein neuer Kauf. Was du schon hast, musst du deshalb nicht verkaufen.')}
${row('WARN', 'Prüfen', 'Kursdaten fehlen oder sind auffällig. Deshalb gibt es kein Urteil.')}
<h3>Fundamentaldaten: Ist die Firma gesund?</h3>
${row('', '5 Regeln', `Der Umsatz wächst. Die Firma verdient Geld. Die Gewinnschätzung ist in 90 Tagen höchstens ${p(g.revision_drop)} gesunken. Die Schulden sind höchstens das ${g.debt_max}-Fache eines Jahresgewinns vor Zinsen, Steuern und Abschreibungen, bei Versorgern und Immobilien das ${g.debt_max_heavy}-Fache. Vom Umsatz bleiben mindestens ${p(g.margin_min)} als Betriebsgewinn, bei Banken zählen stattdessen ${p(g.roe_min)} Eigenkapitalrendite.`)}
${row('OK', 'Solide', 'Alle Regeln erfüllt.')}
${row('WARN', 'Gemischt', 'Eine Regel ist verletzt. Welche, steht beim Wert.')}
${row('FAIL', 'Schwach', 'Die Firma macht Verlust, oder mehrere Regeln sind verletzt. Das warnt dich, sperrt aber keinen Kauf.')}
${row('mut', 'Offen', 'Es fehlen Daten. Deshalb gibt es kein Urteil.')}
${row('FAIL', 'Verkauf prüfen', 'Erscheint nur bei Werten in deinem Depot: wenn Kurs und 50-Tage-Linie unter der 200-Tage-Linie liegen oder die Fundamentaldaten schwach sind. Das ist ein Hinweis, keine Aufforderung.')}
<h3>Vergleich mit dem Markt</h3>
${row('', 'Punkte', 'So viel besser oder schlechter als der Index lief der Wert in den letzten 6 Monaten. Beispiel: Der Wert stieg um 40&nbsp;%, der Index um 8&nbsp;%. Das sind +32 Punkte. Ein Plus heißt nicht, dass der Kurs gestiegen ist: Fällt der Wert um 5&nbsp;% und der Index um 15&nbsp;%, sind das +10 Punkte.')}
<p class="mut">Verglichen wird mit einem passenden Markt, bei US-Aktien zum Beispiel mit dem S&amp;P 500. In Themenlisten der Suche ist es ein weltweiter Index, deshalb kann derselbe Wert dort andere Punkte haben als auf der Watchlist. Die Punkte blicken nur zurück und ändern nichts an den Einstufungen.</p></details>`;
}
