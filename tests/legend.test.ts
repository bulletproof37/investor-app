import { expect, it } from 'vitest';
import { legend, strength } from '../src/legend';
import { rules } from './helpers';

it('sagt in Worten, ob der Wert besser oder schlechter als der Index lief', () => {
  expect(strength(31.8)).toEqual({ value: '+32 Punkte', text: 'besser als der Index in 6 Monaten' });
  expect(strength(-12.2)).toEqual({ value: '−12 Punkte', text: 'schlechter als der Index in 6 Monaten' });
  expect(strength(-0.3)).toMatchObject({ value: '0 Punkte' }); expect(strength(1)).toMatchObject({ value: '+1 Punkt' });
  for (const x of [null, NaN]) expect(strength(x).value).toBe('keine Angabe');
});

it('nennt die Grenzwerte aus den Regeln, nicht fest eingetippte', () => {
  const r = structuredClone(rules);
  Object.assign(r.trend, { breakout_days: 33, breakout_volume: 1.7, slope_days: 35, higher_low_max_age: 17, min_history: 251 });
  Object.assign(r.fundamentals, { revision_drop: 0.04, debt_max: 6, debt_max_heavy: 9, margin_min: 0.11, roe_min: 0.13, max_age_days: 44 });
  const text = legend(r).replace(/&nbsp;/g, ' ');
  for (const x of ['letzten 33 Handelstage', '1,7-Fache', 'vor 7 Wochen', 'höchstens 17 Handelstage', 'weniger als 251', 'höchstens 4 %', 'das 6-Fache', 'das 9-Fache', 'mindestens 11 %', 'mindestens 13 %', 'älter als 44 Tage']) expect(text, x).toContain(x);
});
