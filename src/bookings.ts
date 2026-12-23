import type { Entry } from './engine/ledger';
import { checkStopChange } from './engine/positions';
import type { Rules } from './engine/types';
import type { World } from './world';

const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const eur = (x: number) => x.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
const day = (d: string) => d.split('-').reverse().join('.');
const de = (x: number) => String(Math.round(x * 1e4) / 1e4).replace('.', ',');
/** Deutsche Eingabe. Alles Mehrdeutige wird NaN, statt still falsch gelesen zu werden. */
export const num = (v: string) => (/^\d+([.,]\d+)?$/.test(v.trim()) ? Number(v.trim().replace(',', '.')) : NaN);

const field = (id: string, label: string, value = '', type = 'text') => `<label>${label}<input id="${esc(id)}" autocomplete="off" ${type === 'date' ? 'type="date"' : 'inputmode="decimal"'} value="${esc(value)}"></label>`;
const fold = (title: string, body: string) => `<details><summary>${title}</summary>${body}</details>`;

export function label(e: Entry, names: Map<string, string>): string {
  const n = 'trade' in e ? names.get(e.trade) ?? '' : '';
  switch (e.type) {
    case 'deposit': return `Einzahlung ${eur(e.amount)}`;
    case 'cash_adjust': return `Cash-Abgleich ${eur(e.amount)}`;
    case 'holding': return `Bestand ${n}, ${de(e.qty)} Stück zu ${eur(e.price)}`;
    case 'plan': return `Geplant: ${n}, ${de(e.qty)} Stück zu ${eur(e.limit)}, Stopp ${eur(e.stop)}`;
    case 'plan_cancel': return `Plan gestrichen: ${n}`;
    case 'buy': return `Kauf ${n}, ${de(e.qty)} Stück zu ${eur(e.price)}`;
    case 'sell': return `Verkauf ${n}, ${de(e.qty)} Stück zu ${eur(e.price)}`;
    case 'stop': return `Stopp ${n} auf ${eur(e.stop)}`;
    case 'stop_confirmed': return `Stop-Order bestätigt: ${n}`;
    case 'split': return `Split ${e.name}`;
    case 'reject': return `Verworfen: ${e.name}, ${e.text}`;
    case 'violation': return `Regelverstoß: ${e.name}, ${e.text}`;
    case 'note': return `Notiz: ${e.name}, ${e.text}`;
    case 'idea': return `Idee: ${e.name}`;
    case 'idea_end': return 'Idee entfernt';
    case 'void': return 'Eintrag aufgehoben';
  }
}

/** Einzige Seite mit Eurobeträgen und Stückzahlen. Öffnet erst nach Klick und schließt beim Seitenwechsel. */
export function bookings(w: World, r: Rules, open: boolean, busy: boolean): string {
  if (!open) return `<h2>Buchungen</h2><p>Hier stehen Eurobeträge und Stückzahlen. Öffne die Seite nur, wenn niemand mitliest.</p><div class="acts"><button class="pri" data-a="b-open">Beträge anzeigen</button></div>`;
  const b = w.book, off = busy ? ' disabled' : '';
  const btn = (a: string, id: string, text: string, pri = false) => `<button data-a="${a}" data-id="${esc(id)}"${pri ? ' class="pri"' : ''}${off}>${text}</button>`;
  const sell = (id: string, name: string) => fold('Verkauf nachtragen', `<div class="form fi">${field('sd-' + id, 'Datum', w.today, 'date')}${field('sq-' + id, 'Stück')}${field('sp-' + id, 'Verkaufskurs in €', w.prices[name] ? de(Math.round(w.prices[name] * 100) / 100) : '')}${field('sf-' + id, 'Gebühr in €', de(r.fees.per_order))}</div><div class="acts">${btn('b-sell', id, 'Verkauf speichern', true)}</div>`);
  const voided = new Set(w.ledger.flatMap(e => (e.type === 'void' ? [e.ref] : [])));
  const names = new Map(w.ledger.flatMap(e => (e.type === 'plan' || e.type === 'holding' ? [[e.trade, e.name] as const] : [])));
  const recent = w.ledger.filter(e => !['void', 'idea', 'idea_end'].includes(e.type) && !voided.has(e.id)).slice(-10).reverse();
  return `<h2>Buchungen</h2><p class="mut">Hier trägst du nach, was bei Trade Republic wirklich passiert ist. Die App bestellt nichts.</p>
${b.planned.length ? '<h3>Geplant</h3>' + b.planned.map(p => `<div class="box" style="margin-bottom:14px"><b>${esc(p.name)}</b><p class="mut">Plan: ${de(p.qty)} Stück, Limit ${eur(p.limit)}, Stopp ${eur(p.stop)}</p><div class="form fi">${field('bd-' + p.id, 'Datum', w.today, 'date')}${field('bq-' + p.id, 'Stück', de(p.qty))}${field('bp-' + p.id, 'Ausführungskurs in €', de(p.limit))}${field('bf-' + p.id, 'Gebühr in €', de(r.fees.per_order))}</div><div class="acts">${btn('b-buy', p.id, 'Kauf speichern', true)}${btn('b-cancel', p.id, 'Plan streichen')}</div></div>`).join('') : ''}
${b.positions.length ? '<h3>Offene Trades</h3>' + b.positions.map(p => `<div class="box" style="margin-bottom:14px"><b>${esc(p.name)}</b><p class="mut">${de(p.qty)} Stück, Einstieg ${eur(p.entry)}, Stopp ${eur(p.stop)}</p>${p.stopConfirmed ? '' : `<p><b class="WARN">Stop-Order fehlt noch:</b> Stelle sie bei Trade Republic ein und bestätige sie hier.</p><div class="acts">${btn('b-stopok', p.id, 'Bei Trade Republic eingestellt', true)}</div>`}${fold('Stopp nachziehen', `<div class="form fi">${field('st-' + p.id, 'Neuer Stopp in €')}</div><p class="mut">Ein Stopp darf nur steigen.</p><div class="acts">${btn('b-stop', p.id, 'Stopp speichern', true)}</div>`)}${sell(p.id, p.name)}</div>`).join('') : ''}
${b.holdings.length ? '<h3>Langfristiger Bestand</h3><p class="mut">Ohne Stopp. Zählt zum Depotwert und zur Verteilung.</p>' + b.holdings.map(h => `<div class="box" style="margin-bottom:14px"><b>${esc(h.name)}</b><p class="mut">${de(h.qty)} Stück, Einstand ${eur(h.entry)}</p>${sell(h.id, h.name)}</div>`).join('') : ''}
<h3>Cash</h3><p>In der App: <b>${eur(b.cash)}</b></p><div class="split"><div class="box">${field('cash-in', 'Eingegangene Einzahlung in €')}<div class="acts">${btn('b-deposit', '', 'Einzahlung speichern', true)}</div><p class="mut">Erst eintragen, wenn das Geld da ist.</p></div>
<div class="box">${field('cash-is', 'Tatsächlicher Cash-Bestand in €')}<div class="acts">${btn('b-cash', '', 'Abgleichen', true)}</div><p class="mut">Die Differenz, etwa Zinsen, Dividenden oder Steuern, wird gebucht.</p></div></div>
<h3>Letzte Einträge</h3>${recent.map(e => `<div class="row"><div>${esc(label(e, names))}<br><span class="mut">${day(e.date)}</span></div>${btn('b-void', e.id, 'Aufheben')}</div>`).join('') || '<p class="mut">Noch keine Einträge.</p>'}`;
}

type New = Omit<Entry, 'id'> & Record<string, unknown>;
/** Übersetzt einen Klick in Buchungen. Wirft bei unklaren Eingaben, statt zu raten. */
export function book(action: string, id: string, get: (id: string) => string, w: World): { add: New[]; msg: string } {
  const cents = (x: number) => Math.round(x * 100) / 100;
  const pos = (f: string, what: string) => { const x = num(get(f)); if (!(x > 0)) throw new Error(`${what}: Bitte eine Zahl größer null eingeben, zum Beispiel 12,50.`); return x; };
  const fee = (f: string) => { const x = num(get(f)); if (!(x >= 0)) throw new Error('Gebühr: Bitte eine Zahl eingeben, zum Beispiel 1.'); return x; };
  const date = (f: string) => { const d = get(f); if (!/^\d{4}-\d\d-\d\d$/.test(d) || d > w.today) throw new Error('Datum: Bitte ein gültiges Datum wählen, das nicht in der Zukunft liegt.'); return d; };
  const one = (e: Record<string, unknown>, msg: string) => ({ add: [{ date: w.today, ...e } as New], msg });
  switch (action) {
    case 'b-buy': {
      const p = w.book.planned.find(x => x.id === id)!, qty = pos('bq-' + id, 'Stück');
      if (qty > p.qty) throw new Error('Mehr Stück als geplant. Bitte zuerst neu prüfen und planen.');
      return one({ type: 'buy', trade: id, date: date('bd-' + id), qty, price: pos('bp-' + id, 'Ausführungskurs'), fee: fee('bf-' + id) }, 'Kauf gespeichert. Jetzt die Stop-Order bei Trade Republic einstellen und hier bestätigen.');
    }
    case 'b-cancel': return one({ type: 'plan_cancel', trade: id }, 'Plan gestrichen.');
    case 'b-sell': return one({ type: 'sell', trade: id, date: date('sd-' + id), qty: pos('sq-' + id, 'Stück'), price: pos('sp-' + id, 'Verkaufskurs'), fee: fee('sf-' + id) }, 'Verkauf gespeichert. Steuern gleichst du über den Cash-Bestand ab.');
    case 'b-stopok': return one({ type: 'stop_confirmed', trade: id }, 'Stop-Order bestätigt.');
    case 'b-stop': {
      const p = w.book.positions.find(x => x.id === id)!, stop = num(get('st-' + id));
      if (!Number.isFinite(stop)) throw new Error('Stopp: Bitte eine Zahl eingeben, zum Beispiel 12,50.');
      const c = checkStopChange(p, stop, w.prices[p.name]);
      if (c.ok) return one({ type: 'stop', trade: id, stop }, 'Stopp gespeichert. Jetzt bei Trade Republic ändern und hier bestätigen.');
      if (!c.violation) throw new Error(c.reason);
      return one({ type: 'violation', name: p.name, text: `Versuch, den Stopp zu senken. ${c.reason}` }, `Nicht geändert. ${c.reason} Der Versuch steht im Protokoll.`);
    }
    case 'b-deposit': return one({ type: 'deposit', amount: pos('cash-in', 'Einzahlung') }, 'Einzahlung gespeichert.');
    case 'b-cash': {
      const is = num(get('cash-is'));
      if (!(is >= 0)) throw new Error('Cash-Bestand: Bitte eine Zahl eingeben, zum Beispiel 2100.');
      return one({ type: 'cash_adjust', amount: cents(is - w.book.cash) }, 'Cash abgeglichen.');
    }
    case 'b-void': return one({ type: 'void', ref: id }, 'Eintrag aufgehoben. Er bleibt im Protokoll erhalten.');
  }
  throw new Error('Unbekannte Aktion');
}
