import { readFileSync } from 'node:fs';
import { parseRules } from '../src/engine/config';
import type { Bar, Position } from '../src/engine/types';
export const file = (n: string) => readFileSync(new URL(`../config/${n}`, import.meta.url), 'utf8');
export const rules = parseRules(file('rules.yaml'));
export const bars = (closes: number[], opt: Partial<Record<number, Partial<Bar>>> = {}): Bar[] => {
  const d = new Date('2025-01-01T00:00:00Z');
  return closes.map((c, i) => {
    do d.setUTCDate(d.getUTCDate() + 1); while (!(d.getUTCDay() % 6));
    return { date: d.toISOString().slice(0, 10), open: c, high: c * 1.001, low: c * 0.999, close: c, adjClose: c, volume: 100, ...opt[i] };
  });
};
export const pos = (p: Partial<Position> = {}): Position => ({ id: 't', name: 'X', cluster: 'A', setup: 'pullback', qty: 10, entry: 100, initialStop: 95, initialQty: 10, stop: 95, stopSince: '2025-01-01', stopConfirmed: true, openedAt: '2025-01-01', fees: 1, realized: 0, ...p });
