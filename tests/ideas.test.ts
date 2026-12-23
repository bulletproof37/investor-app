import { describe, expect, it } from 'vitest';
import * as demo from '../src/demo';
import { addValue, parseUniverse } from '../src/engine/config';
import { followUp, hitDate, ideaState, readIdeas, splitFactor, tally, type Idea, type IdeaInput } from '../src/engine/ideas';
import { formatLedger, parseLedger, readLedger, type Entry } from '../src/engine/ledger';
import { fromFound, tradingview } from '../src/engine/scan';
import { I, ideaEntry, ideasPage, localHits } from '../src/ideas';
import { demoWorld } from '../src/world';
import { bars, rules } from './helpers';

const B = bars([100, 102, 104, 103, 108, 110, 109]); // Hoch +0,1 %, Tief −0,1 %
const idea = (o: Partial<Idea> = {}): Idea => ({ id: 'i', date: B[1].date, name: 'X', source: 'A', dir: 'up', mark: 107, currency: 'EUR', until: '2025-12-31', text: '', stop: null, target: null, ended: null, ...o });
const input = (o: Partial<IdeaInput> = {}): IdeaInput => ({ bars: B, markBars: B, price: 109, splits: [], versus: { bars: B, index: bars(Array(7).fill(100)) }, value: undefined, today: '2025-01-15', locks: [], ...o });

describe('Kursmarke', () => {
  it('erkennt beide Richtungen am Tageshoch und Tagestief', () => {
    expect(hitDate(idea(), B, 107)).toBe(B[4].date);
    expect(hitDate(idea({ mark: 110.1 }), B, 110.1)).toBe(B[5].date);
    expect(hitDate(idea({ date: B[2].date, dir: 'down', mark: 102.9 }), B, 102.9)).toBe(B[3].date);
    expect(hitDate(idea({ mark: 120 }), B, 120)).toBeNull();
  });
  it('nimmt am Eintragstag nur den Schlusskurs und nichts von davor', () => {
    const b = bars([100, 100, 100], { 1: { high: 130 } });
    expect(hitDate(idea({ date: b[1].date }), b, 120)).toBeNull();
    expect(hitDate(idea({ date: b[1].date }), b, 99)).toBe(b[1].date);
    expect(hitDate(idea({ date: b[2].date }), b, 120)).toBeNull();
  });
  it('zählt nach Ablauf oder Entfernen nicht mehr', () => {
    expect(hitDate(idea({ until: B[3].date }), B, 107)).toBeNull();
    expect(hitDate(idea({ ended: B[3].date }), B, 107)).toBeNull();
    expect(hitDate(idea({ ended: B[5].date }), B, 107)).toBe(B[4].date);
  });
  it('passt die Marke an spätere Splits an, nicht an frühere', () => {
    expect(splitFactor('2025-01-05', [['2025-01-01', 5], ['2025-01-06', 2], ['2025-02-01', 3]])).toBe(6);
    expect(ideaState(idea({ mark: 214 }), input({ splits: [[B[3].date, 2]] }), rules)).toMatchObject({ mark: 107, state: 'erreicht' });
  });
});

describe('Zwei getrennte Ergebnisse', () => {
  it('meldet sich nur, wenn die Marke erreicht ist und nichts sperrt', () => {
    expect(ideaState(idea(), input(), rules)).toMatchObject({ state: 'erreicht', ready: true, age: 2 });
    expect(ideaState(idea(), input({ locks: ['Trend'] }), rules)).toMatchObject({ state: 'erreicht', ready: false });
    expect(ideaState(idea({ mark: 120 }), input(), rules)).toMatchObject({ state: 'offen', ready: false });
    expect(ideaState(idea({ ended: B[6].date }), input(), rules).ready).toBe(false);
  });
  it('schweigt nach 30 Handelstagen oder mehr als 5 % Abstand', () => {
    expect(ideaState(idea(), input({ price: 107 * 1.06 }), rules)).toMatchObject({ ready: false, late: expect.stringContaining('weit') });
    const long = bars([100, ...Array(33).fill(108)]);
    expect(ideaState(idea({ date: long[0].date }), input({ bars: long, markBars: long }), rules)).toMatchObject({ age: 32, ready: false, late: expect.stringContaining('32 Handelstagen') });
  });
  it('wartet ohne Kurse und erkennt den Ablauf', () => {
    expect(ideaState(idea(), input({ markBars: [], price: NaN }), rules).state).toBe('wartet');
    expect(ideaState(idea({ mark: 120, until: '2025-01-10' }), input(), rules).state).toBe('abgelaufen');
  });
  it('beurteilt die Regeln von damals ohne Blick in die Zukunft', () => {
    const n = 260, up = bars(Array.from({ length: n }, (_, i) => 100 + i)); up[n - 1].volume = 1000;
    const crash = [...up, ...bars(Array.from({ length: n + 40 }, () => 50)).slice(n)];
    const s = ideaState(idea({ date: up[n - 2].date, mark: 359 }), input({ bars: crash, markBars: crash, price: 50 }), rules);
    expect(s.hit).toBe(up[n - 1].date);
    expect(s.then).toMatchObject({ locked: false });
  });
});

describe('Auswertung', () => {
  it('misst ab dem Schluss des Treffertags gegen den Index', () => {
    const b = bars(Array.from({ length: 80 }, (_, i) => (i < 5 ? 90 : 100 + (i - 5)))), index = bars(Array.from({ length: 80 }, (_, i) => (i < 26 ? 100 : 110)));
    expect(followUp(b, index, b[5].date).map(x => x && Math.round(x))).toEqual([11, 53, null]);
  });
  it('trennt nach damaligem Regelstand und Quelle, auch mit entfernten Ideen', () => {
    const s = [ideaState(idea(), input(), rules), ideaState(idea({ id: 'j', source: 'B', ended: B[6].date }), input(), rules), ideaState(idea({ id: 'k', mark: 500 }), input(), rules)];
    expect(tally(s).map(t => [t.label, t.count])).toEqual([['Gesperrt', 2], ['A', 1], ['B', 1]]);
    expect(tally([s[2]])).toEqual([]);
  });
});

describe('Speichern und Anzeigen', () => {
  const L: Entry[] = [{ id: 'a', date: '2025-01-02', type: 'idea', name: 'X', source: 'A', dir: 'up', mark: 5, currency: 'HKD', until: '2025-04-01', target: 9 }, { id: 'b', date: '2025-01-03', type: 'idea_end', ref: 'a' }];
  it('lässt Cash und Bestand unberührt und hält das Ende fest', () => {
    expect(readLedger(L, rules)).toMatchObject({ cash: 0, positions: [], planned: [] });
    expect(readIdeas(parseLedger(formatLedger(L)))[0]).toMatchObject({ mark: 5, target: 9, stop: null, ended: '2025-01-03' });
  });
  it('prüft das Formular', () => {
    const f = (o: Record<string, string>) => ideaEntry(k => ({ 'i-source': ' A  B ', 'i-mark': '12,5', 'i-until': '2025-05-01', 'i-dir': 'down', 'i-cur': 'HKD', 'i-text': '', 'i-stop': '', 'i-target': '', ...o })[k] ?? '', 'X', '2025-01-01');
    expect(f({})).toEqual({ type: 'idea', name: 'X', source: 'A B', dir: 'down', mark: 12.5, currency: 'HKD', until: '2025-05-01' });
    expect(f({ 'i-target': '20' })).toMatchObject({ target: 20 });
    expect(() => f({ 'i-source': ' ' })).toThrow('Quelle');
    expect(() => f({ 'i-mark': '1.234,5' })).toThrow('Kursmarke');
    expect(() => f({ 'i-stop': 'x' })).toThrow('Stopp');
    expect(() => f({ 'i-until': '2024-01-01' })).toThrow('Zukunft');
  });
  it('erkennt gehebelte ETFs und lässt sie gehebelt in der Watchlist stehen', () => {
    const x = (name: string, type: 'stock' | 'etf' = 'etf') => fromFound({ symbol: 'S.TO', name, exchange: 'Toronto', currency: 'CAD', type, sector: '', industry: '' }, null);
    expect(['SavvyLong (2X) Cameco ETF', 'ProShares UltraPro QQQ', 'X Daily Bear ETF', 'iShares Short-Term Bond ETF', 'Vanguard S&P 500 ETF'].map(n => x(n).leverage)).toEqual([2, 2, 2, 1, 1]);
    expect(x('Ultra Clean', 'stock').leverage).toBe(1);
    expect(parseUniverse(addValue('schema: 1\nvalues:\n  - { name: "A", type: stock, sector: x, cluster: x, leverage: 1, tr_confirmed: false }\n', x('Bull 3x ETF')))[1].leverage).toBe(2);
    expect(['1211.HK', '0700.HK', 'NOVO-B.CO'].map(s => tradingview(s))).toEqual(['HKEX:1211', 'HKEX:700', 'OMXCOP:NOVO_B']);
  });
  it('findet bekannte Werte und macht fremde Texte unschädlich', () => {
    const w = demoWorld([...demo.LEDGER], rules);
    expect(localHits('robot', w, []).map(v => v.name)).toEqual(['Beispiel Robotik AG']);
    expect(localHits('x', w, [])).toEqual([]);
    I.sel = null;
    const s = ideaState(idea({ name: '<img src=x>', source: '<b onclick=1>', text: '"><script>' }), input(), rules);
    expect(ideasPage(w, [s], rules, false)).not.toMatch(/<img|<b onclick|<script/);
  });
});
