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
  const t = r.trend, row = (cls: string, word: string, text: string) => `<div class="chk"><b class="${cls}">${word}</b><p>${text}</p></div>`;
  return `<details class="legend" id="legend"${legendState.open ? ' open' : ''}><summary>Was bedeuten Signal, Ruhig, Gesperrt und die Punkte?</summary>
${row('OK', 'Signal', `Der Aufwärtstrend stimmt, und am letzten Handelstag kam ein Einstiegszeichen dazu: Der Kurs dreht nach einem Rücksetzer wieder nach oben, oder er schließt über dem Hoch der letzten ${t.breakout_days} Handelstage. Bei Aktien muss dieser Ausbruch von viel Handel begleitet sein.`)}
${row('', 'Ruhig', 'Der Aufwärtstrend stimmt, aber es gibt gerade kein Einstiegszeichen. Abwarten.')}
${row('FAIL', 'Gesperrt', 'Der Aufwärtstrend fehlt. Er gilt nur, wenn der Kurs über der 200-Tage-Linie liegt, die 50-Tage-Linie ebenfalls, und die 50-Tage-Linie steigt. Auch einzelne Pharma-Aktien und Werte mit zu kurzer Kurshistorie sind gesperrt. Der genaue Grund steht beim Wert. Gesperrt heißt: kein neuer Kauf. Was du schon hast, musst du deshalb nicht verkaufen.')}
${row('WARN', 'Prüfen', 'Kursdaten fehlen oder sind auffällig. Deshalb gibt es kein Urteil.')}
${row('', 'Punkte', 'So viel besser oder schlechter als der Index lief der Wert in den letzten 6 Monaten. Beispiel: Der Wert stieg um 40&nbsp;%, der Index um 8&nbsp;%. Das sind +32 Punkte. Ein Plus heißt nicht, dass der Kurs gestiegen ist: Fällt der Wert um 5&nbsp;% und der Index um 15&nbsp;%, sind das +10 Punkte.')}
<p class="mut">Verglichen wird mit einem passenden Markt, bei US-Aktien zum Beispiel mit dem S&amp;P 500. In Themenlisten der Suche ist es ein weltweiter Index, deshalb kann derselbe Wert dort andere Punkte haben als auf der Watchlist. Die Punkte blicken nur zurück und ändern nichts an Signal, Ruhig oder Gesperrt.</p></details>`;
}
