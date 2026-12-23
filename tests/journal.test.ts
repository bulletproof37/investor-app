import { describe, expect, it } from 'vitest';
import * as demo from '../src/demo';
import { readJournal } from '../src/engine/journal';
import { readLedger, type Entry } from '../src/engine/ledger';
import { exportFile, journalPage, since } from '../src/journal';
import { demoWorld } from '../src/world';
import { rules } from './helpers';

const plan = (trade: string, o: object = {}) => ({ id: 'p' + trade, date: '2026-01-02', type: 'plan', trade, name: 'Beispiel Chip Inc.', cluster: 'KI-Thema', setup: 'pullback', qty: 137, limit: 10.37, stop: 9.41, ...o }) as Entry;
const buy = (trade: string, o: object = {}) => ({ id: 'b' + trade, date: '2026-01-03', type: 'buy', trade, qty: 137, price: 10.37, fee: 1, ...o }) as Entry;
const sell = (trade: string, id: string, qty: number, price: number, date = '2026-02-01') => ({ id, date, type: 'sell', trade, qty, price, fee: 1 }) as Entry;
const read = (l: Entry[], prices = {}) => readJournal(l, readLedger(l, rules), prices);
const ROOT: Entry = { id: 'd', date: '2026-01-01', type: 'deposit', amount: 7913.57 };

describe('Journal', () => {
  it('rechnet Ergebnis und R nach Gebühren über alle Teilverkäufe', () => {
    const t = read([plan('a', { qty: 10, limit: 100, stop: 95 }), buy('a', { qty: 10, price: 100 }), sell('a', 's1', 4, 110), sell('a', 's2', 6, 120, '2026-03-01')]).trades[0];
    expect(t).toMatchObject({ status: 'abgeschlossen', opened: '2026-01-03', closed: '2026-03-01' });
    expect(t.result).toBeCloseTo(157 / 1000); expect(t.r).toBeCloseTo(157 / 52);
    expect(t.steps.map(s => s.text)).toEqual(['geplant', 'gekauft', 'Teil verkauft', 'verkauft']);
  });
  it('ein Verkauf am Stopp ist −1 R, auch nach einem Split', () => {
    const l = [plan('a', { qty: 10, limit: 100, stop: 95 }), buy('a', { qty: 10, price: 100 }), { id: 'x', date: '2026-01-20', type: 'split', name: 'Beispiel Chip Inc.', ratio: 2 } as Entry, sell('a', 's', 20, 47.5)];
    const j = read(l); expect(j.trades[0].r).toBeCloseTo(-1); expect(j.trades[0].result).toBeCloseTo(-0.052);
    expect(j.stats[0]).toMatchObject({ count: 1, wins: 0 });
  });
  it('trennt laufend, geplant, gestrichen und langfristig, nur Abgeschlossenes zählt', () => {
    const j = read([plan('a'), buy('a'), plan('b'), plan('c'), { id: 'x', date: '2026-01-04', type: 'plan_cancel', trade: 'c' }, { id: 'h', date: '2026-01-01', type: 'holding', trade: 'h', name: 'H', cluster: 'K', qty: 2, price: 50 }], { 'Beispiel Chip Inc.': 20.74, H: 60 });
    expect(Object.fromEntries(j.trades.map(t => [t.id, t.status]))).toEqual({ a: 'offen', b: 'geplant', c: 'gestrichen' });
    expect(j.trades.find(t => t.id === 'a')).toMatchObject({ r: null, result: 1 }); expect(j.holdings[0].result).toBeCloseTo(0.2); expect(j.stats).toEqual([]);
  });
  it('verkaufter Bestand bleibt sichtbar, aber ohne R', () => {
    const h = read([{ id: 'h', date: '2026-01-01', type: 'holding', trade: 'h', name: 'H', cluster: 'K', qty: 2, price: 50 }, sell('h', 's', 2, 60)]).holdings[0];
    expect(h).toMatchObject({ status: 'abgeschlossen', r: null }); expect(h.result).toBeCloseTo(0.19);
  });
  it('ein aufgehobener Verkauf zählt nicht, ein aufgehobener Verstoß bleibt sichtbar', () => {
    const j = read([plan('a'), buy('a'), sell('a', 's', 137, 12), { id: 'v', date: '2026-01-05', type: 'violation', name: 'X', text: 'T' }, { id: 'v1', date: '2026-02-02', type: 'void', ref: 's' }, { id: 'v2', date: '2026-02-02', type: 'void', ref: 'v' }]);
    expect(j.trades[0].status).toBe('offen'); expect(j.stats).toEqual([]); expect(j.violations).toMatchObject([{ voided: true }]);
  });
  it('misst Verworfenes ab dem Tag der Ablehnung gegen den Index', () => {
    const w = demoWorld(demo.LEDGER, rules), n = 'Beispiel Chip Inc.', b = demo.HISTORY[n], x = since(w, n, b[400].date)!;
    expect(x.value).toBeCloseTo(b[b.length - 1].close / b[400].close - 1); expect(x.index).toBeCloseTo(demo.INDEX[b.length - 1].close / demo.INDEX[400].close - 1);
    expect(since(w, n, demo.TODAY)).toBeNull(); expect(since(w, 'gibt es nicht', demo.TODAY)).toBeNull();
  });
});

describe('Export', () => {
  const secret: Entry[] = [ROOT, plan('a', { stop: 9.41 }), buy('a'), sell('a', 's1', 50, 11.83), sell('a', 's2', 87, 12.29), plan('b', { name: 'Beispiel Pharma ETF', qty: 213, limit: 13.17, stop: 12.09 }), buy('b', { qty: 213, price: 13.19 }),
    { id: 'h', date: '2026-01-01', type: 'holding', trade: 'h', name: 'Beispiel Cyber AG', cluster: 'K', qty: 17, price: 71.23 },
    { id: 'r', date: '2026-10-01', type: 'reject', name: 'Beispiel Rüstung AG', text: 'Wären 4711 Euro gewesen' }, { id: 'n', date: '2026-10-01', type: 'note', name: '=1+1', text: '=SUMME(4711)' }, { id: 'v', date: '2026-10-01', type: 'violation', name: 'Beispiel Cyber AG', text: '4711 €' }];
  const w = demoWorld(secret, rules), amounts = ['137', '213', '4711', '7913', '10,37', '10.37', '9,41', '9.41', '11,83', '12,29', '13,17', '13,19', '12,09', '71,23', '71.23', '€'];
  it('„zum Teilen“ enthält keine Beträge, Stückzahlen, Kurse, freien Texte oder IDs', () => {
    for (const k of ['share-md', 'share-csv']) {
      const f = exportFile(k, w, rules);
      for (const a of [...amounts, 'Euro', 'Stück', 'Einzahlung', 'SUMME']) expect(f.text + f.name, `${k}: ${a}`).not.toContain(a);
      expect(f.text).toContain('Beispiel Chip Inc.'); expect(f.text).toMatch(/1,\d/);
    }
  });
  it('die Seite selbst zeigt ebenfalls keine gebuchten Beträge', () => {
    const html = journalPage(demoWorld(secret.filter(e => !['r', 'n', 'v'].includes(e.id)), rules), rules, false);
    for (const a of amounts) expect(html, a).not.toContain(a);
  });
  it('„privat“ ist vollständig und lässt sich wieder einlesen', () => {
    expect(JSON.parse(exportFile('private-json', w, rules).text)).toMatchObject({ schema: 1, ledger: secret });
    const m = exportFile('private-md', w, rules).text; for (const a of ['137 Stück', '4711', '7.913,57']) expect(m).toContain(a);
    const c = exportFile('private-csv', w, rules).text; expect(c.trim().split('\r\n')).toHaveLength(secret.length + 1);
    expect(c).toContain(`"'=SUMME(4711)"`); expect(c).toContain(`"'=1+1"`); expect(c).toContain(';10,37;');
  });
  it('maskiert HTML in Notizen', () => {
    const html = journalPage(demoWorld([ROOT, { id: 'n', date: '2026-10-01', type: 'note', name: '<b>', text: '<img src=x>' }], rules), rules, false);
    expect(html).not.toContain('<img'); expect(html).not.toContain('<b><b>');
  });
});
