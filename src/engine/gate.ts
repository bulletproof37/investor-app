import { sma, swingLows } from './indicators';
import type { Bar, Rules, Setup } from './types';

/** trend: der Grundtrend stimmt. ok: zusätzlich liegt ein Kaufsignal vor. */
export interface GateResult { ok: boolean; trend: boolean; reasons: string[] }

const higherLow = (b: Bar[], r: Rules) => {
  const s = swingLows(b, r.trend.swing_days), i = s[s.length - 1], p = s[s.length - 2];
  return p !== undefined && b[i].low > b[p].low && b.length - 1 - i <= r.trend.higher_low_max_age;
};

/** Kein Einstieg in einen fallenden Chart: Grundtrend plus Kaufsignal des Setups. */
export function trendGate(b: Bar[], setup: Setup, r: Rules): GateResult {
  const t = r.trend, n = b.length, c = b.map(x => x.close);
  if (n < t.min_history) return { ok: false, trend: false, reasons: [`Nur ${n} Handelstage Historie, nötig sind ${t.min_history}.`] };
  const last = b[n - 1], s50 = sma(c, 50), s200 = sma(c, 200), bad: string[] = [];
  if (!(last.close > s200)) bad.push('Schluss liegt nicht über der 200-Tage-Linie.');
  if (!(s50 > s200)) bad.push('50-Tage-Linie liegt nicht über der 200-Tage-Linie.');
  // Nach einer Korrektur hinkt die 50-Tage-Linie nach: Dann genügt, dass der Kurs sie zurückerobert hat und der lange Trend steigt
  const rises = (k: number, now: number) => now > sma(c, k, n - 1 - t.slope_days), above = last.close > s50;
  if (!rises(50, s50) && !(above && rises(200, s200))) bad.push(above ? '50-Tage-Linie und 200-Tage-Linie steigen nicht.' : '50-Tage-Linie steigt nicht, und der Kurs liegt nicht darüber.');
  if (bad.length) return { ok: false, trend: false, reasons: bad };

  const pull = higherLow(b, r) && last.close > b[n - 2].high;
  const before = b.slice(n - 1 - t.breakout_days, n - 1);
  const brk = last.close > Math.max(...before.map(x => x.high));
  const ratio = last.volume / sma(before.map(x => x.volume), before.length), vol = ratio >= t.breakout_volume;
  const x = ratio.toLocaleString('de-DE', { maximumFractionDigits: 1 });

  if (setup !== 'breakout' && pull) return { ok: true, trend: true, reasons: ['Höheres Tief bestätigt, Schluss über Vortageshoch.'] };
  if (setup === 'sector_etf' && brk) return { ok: true, trend: true, reasons: [`Schluss über dem ${t.breakout_days}-Tage-Hoch.`] };
  if (setup === 'breakout' && brk && vol) return { ok: true, trend: true, reasons: [`Schluss über dem ${t.breakout_days}-Tage-Hoch, Volumen ${x}-fach.`] };
  if (setup === 'breakout') return { ok: false, trend: true, reasons: [brk ? `Ausbruch ohne genug Volumen (${x}-fach).` : `Schluss nicht über dem ${t.breakout_days}-Tage-Hoch.`] };
  return { ok: false, trend: true, reasons: ['Noch kein Kaufsignal: höheres Tief oder Schluss über Vortageshoch fehlt.'] };
}
