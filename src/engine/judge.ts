import { trendGate } from './gate';
import type { Bar, Rules, Setup } from './types';

export type State = 'Signal' | 'Ruhig' | 'Gesperrt';
export interface Verdict { state: State; reason: string; setup: Setup }

/** Chartzustand eines Werts über alle Setups, die für ihn infrage kommen. Einzige Stelle dafür: Watchlist und Suche. */
export function judgeChart(b: Bar[], type: 'stock' | 'etf', sector: string, r: Rules): Verdict {
  const setups: Setup[] = type === 'etf' ? ['sector_etf'] : ['breakout', 'pullback'];
  const gates = setups.map(s => trendGate(b, s, r)), i = gates.findIndex(g => g.ok), setup = setups[i < 0 ? setups.length - 1 : i];
  if (type === 'stock' && sector === 'pharma_healthcare') return { state: 'Gesperrt', reason: 'Pharma ist nur als ETF erlaubt.', setup };
  if (!gates[0].trend) return { state: 'Gesperrt', reason: gates[0].reasons.join(' '), setup };
  return i >= 0 ? { state: 'Signal', reason: gates[i].reasons.join(' '), setup } : { state: 'Ruhig', reason: 'Aufwärtstrend, aber noch kein Kaufsignal.', setup };
}
