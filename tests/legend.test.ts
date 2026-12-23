import { expect, it } from 'vitest';
import { strength } from '../src/legend';

it('sagt in Worten, ob der Wert besser oder schlechter als der Index lief', () => {
  expect(strength(31.8)).toEqual({ value: '+32 Punkte', text: 'besser als der Index in 6 Monaten' });
  expect(strength(-12.2)).toEqual({ value: '−12 Punkte', text: 'schlechter als der Index in 6 Monaten' });
  expect(strength(-0.3)).toMatchObject({ value: '0 Punkte' }); expect(strength(1)).toMatchObject({ value: '+1 Punkt' });
  for (const x of [null, NaN]) expect(strength(x).value).toBe('keine Angabe');
});
