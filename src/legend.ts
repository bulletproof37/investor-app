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
  const t = r.trend, g = r.fundamentals, p = (x: number) => `${Math.round(x * 100)}&nbsp;%`, weeks = Math.round(t.slope_days / 5);
  const row = (cls: string, word: string, text: string) => `<div class="chk"><b class="${cls}">${word}</b><p>${text}</p></div>`;
  const rule = (title: string, text: string, why: string) => `<li><b>${title}:</b> ${text} <span class="mut">${why}</span></li>`;
  return `<details class="legend" id="legend"${legendState.open ? ' open' : ''}><summary>Welche Regeln gelten hier, und was bedeuten die Einstufungen?</summary>
<h3>Chart: Ist jetzt ein guter Zeitpunkt?</h3>
<p>Die 50- und die 200-Tage-Linie zeigen den Durchschnittskurs der letzten 50 und 200 Handelstage. <b>Der Aufwärtstrend stimmt, wenn alle drei Regeln erfüllt sind:</b></p>
<ol>${rule('Kurs über der 200-Tage-Linie', 'Der letzte Schlusskurs liegt darüber.', 'So kaufst du nicht in einen langen Abwärtstrend.')}
${rule('50-Tage-Linie über der 200-Tage-Linie', 'Der mittlere Trend liegt über dem langen.', 'Ein paar gute Tage allein reichen nicht.')}
${rule('Der Trend zeigt nach oben', `Die 50-Tage-Linie steht höher als vor ${weeks} Wochen. Oder der Kurs liegt wieder über ihr, und die 200-Tage-Linie steht höher als vor ${weeks} Wochen.`, 'Der zweite Weg hilft nach Korrekturen, weil die 50-Tage-Linie dann nachhinkt.')}</ol>
<p><b>Dazu braucht es ein Einstiegszeichen am letzten Handelstag, eines genügt:</b></p>
<ul>${rule('Pullback', `Nach einem Rücksetzer liegt das neue Zwischentief höher als das davor und ist höchstens ${t.higher_low_max_age} Handelstage alt. Der Kurs schließt über dem Hoch des Vortags.`, 'Die Käufer sind zurück, bevor das alte Tief erreicht wurde.')}
${rule('Breakout', `Der Kurs schließt über dem Hoch der letzten ${t.breakout_days} Handelstage. Bei Aktien muss das Handelsvolumen mindestens das ${t.breakout_volume.toLocaleString('de-DE')}-Fache des Üblichen betragen, bei ETFs nicht.`, 'Viel Handel zeigt, dass viele Käufer dahinterstehen.')}</ul>
${row('OK', 'Signal', 'Aufwärtstrend und Einstiegszeichen sind da.')}
${row('', 'Ruhig', 'Der Aufwärtstrend stimmt, aber es gibt gerade kein Einstiegszeichen. Abwarten.')}
${row('FAIL', 'Gesperrt', `Mindestens eine Trendregel ist verletzt, der genaue Grund steht beim Wert. Auch einzelne Pharma-Aktien und Werte mit weniger als ${t.min_history} Handelstagen Kursverlauf sind gesperrt. Das heißt: kein neuer Kauf. Was du schon hast, musst du deshalb nicht verkaufen.`)}
${row('WARN', 'Prüfen', 'Kursdaten fehlen oder sind auffällig. Deshalb gibt es kein Urteil.')}
<h3>Fundamentaldaten: Ist die Firma gesund?</h3>
<ol>${rule('Wächst', 'Der Umsatz ist höher als im Vorjahresquartal.', 'Ohne Wachstum fehlt meist der Grund für steigende Kurse.')}
${rule('Verdient Geld', 'Gewinn und freier Geldzufluss sind positiv. Bei Banken, Versicherern, Versorgern und Immobilienfirmen zählt nur der Gewinn.', 'Ein Gewinn auf dem Papier reicht nicht, es muss auch Geld hereinkommen.')}
${rule('Prognose hält', `Analysten haben ihre Gewinnschätzung in 90 Tagen um höchstens ${p(g.revision_drop)} gesenkt.`, 'Sinkende Schätzungen sind oft ein frühes Warnzeichen.')}
${rule('Schulden tragbar', `Schulden abzüglich Cash betragen höchstens das ${g.debt_max}-Fache eines Jahresgewinns vor Zinsen, Steuern und Abschreibungen. Bei Versorgern und Immobilienfirmen ist es das ${g.debt_max_heavy}-Fache, bei Banken und Versicherern entfällt die Regel.`, 'Hohe Schulden werden in schlechten Zeiten gefährlich.')}
${rule('Rentabel', `Vom Umsatz bleiben mindestens ${p(g.margin_min)} als Betriebsgewinn. Bei Banken und Versicherern zählen stattdessen mindestens ${p(g.roe_min)} Eigenkapitalrendite.`, 'Wer kaum etwas übrig behält, rutscht schnell in den Verlust.')}</ol>
${row('OK', 'Solide', 'Alle Regeln erfüllt.')}
${row('WARN', 'Gemischt', 'Eine Regel ist verletzt. Welche, steht beim Wert.')}
${row('FAIL', 'Schwach', 'Die Firma macht Verlust, oder mehrere Regeln sind verletzt. Das warnt dich, sperrt aber keinen Kauf.')}
${row('mut', 'Offen', `Es fehlen Daten, oder sie sind älter als ${g.max_age_days} Tage. Deshalb gibt es kein Urteil.`)}
<p class="mut">Das KGV wird nur angezeigt und zählt nicht mit. ETFs haben keine Fundamentaldaten, dort entscheidet der Chart.</p>
<h3>Verkauf prüfen</h3>
<p>Erscheint nur bei Werten in deinem Depot, wenn mindestens eines davon zutrifft:</p>
<ul><li>Kurs und 50-Tage-Linie liegen unter der 200-Tage-Linie.</li><li>Die Fundamentaldaten sind schwach.</li></ul>
<p>Das ist ein Hinweis, keine Aufforderung.</p>
<h3>Punkte: Vergleich mit dem Markt</h3>
<p>So viel besser oder schlechter als der Index lief der Wert in den letzten 6 Monaten. Beispiel: Der Wert stieg um 40&nbsp;%, der Index um 8&nbsp;%. Das sind +32 Punkte. Ein Plus heißt nicht, dass der Kurs gestiegen ist: Fällt der Wert um 5&nbsp;% und der Index um 15&nbsp;%, sind das +10 Punkte.</p>
<p class="mut">Verglichen wird mit einem passenden Markt, bei US-Aktien zum Beispiel mit dem S&amp;P 500. In Themenlisten der Suche ist es ein weltweiter Index, deshalb kann derselbe Wert dort andere Punkte haben als auf der Watchlist. Die Punkte blicken nur zurück und ändern nichts an den Einstufungen.</p>
<p class="mut">Die Regeln lehnen sich an bekannte Verfahren an, etwa von Minervini, Levermann und O’Neil. Die Grenzwerte haben wir selbst festgelegt. Ein Treffer ist keine Kaufempfehlung. Vor einem Kauf prüft die App unter „Prüfen“ zusätzlich Stopp, Risiko, Positionsgröße und Klumpenrisiko.</p></details>`;
}
