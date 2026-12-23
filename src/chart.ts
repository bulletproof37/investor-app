import { createChart, type IChartApi, type ISeriesPrimitive, type Time } from 'lightweight-charts';
import { sma, swingLows } from './engine/indicators';
import type { Bar } from './engine/types';

export const FONT = '-apple-system, BlinkMacSystemFont, Inter, sans-serif';
export const LINES = [
  ['s20', '20-Tage-Linie', '#d6409f', 'Kurzfristiger Trend.'],
  ['s50', '50-Tage-Linie', '#f57c00', 'Mittelfristiger Trend.'],
  ['s200', '200-Tage-Linie', '#7e57c2', 'Langfristiger Trend. Darunter gilt ein Wert als schwach.'],
  ['fib', 'Fibonacci', '#8a8f98', 'Wie viel der letzten großen Bewegung ein Rücksetzer wieder abgibt.'],
  ['zone', 'Zonen', '#2a9d8f', 'Bereiche, an denen der Kurs zuletzt gedreht hat.'],
  ['vol', 'Volumen', '#9aa4b2', 'Wie viel gehandelt wurde.'],
] as const;
export type LineKey = (typeof LINES)[number][0];

export const lineButtons = (on: Record<LineKey, boolean>) => LINES.map(([k, n, col]) => `<button data-a="line" data-k="${k}" aria-pressed="${on[k]}"><i style="background:${col}"></i>${n}</button>`).join('');

const VISIBLE = 130;
let chart: IChartApi | null = null;
const de = (x: number) => x.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function drawChart(box: HTMLElement, b: Bar[], entry: number, stop: number, on: Record<LineKey, boolean>) {
  chart?.remove();
  box.replaceChildren();
  const ink = '#1d1d1f', n = b.length, close = b.map(x => x.close);
  chart = createChart(box, {
    autoSize: true, layout: { background: { color: '#ffffff' }, textColor: ink, fontFamily: FONT },
    grid: { vertLines: { color: '#ececf0' }, horzLines: { color: '#ececf0' } }, localization: { locale: 'de-DE', priceFormatter: de },
    rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.06, bottom: on.vol ? 0.2 : 0.06 } }, timeScale: { borderVisible: false },
    handleScroll: { vertTouchDrag: false }, handleScale: { mouseWheel: false },
  });
  if (on.vol) {
    const v = chart.addHistogramSeries({ priceScaleId: '', priceLineVisible: false, lastValueVisible: false, priceFormat: { type: 'volume' } });
    v.priceScale().applyOptions({ scaleMargins: { top: 0.85, bottom: 0 } });
    v.setData(b.map(x => ({ time: x.date as Time, value: x.volume, color: x.close >= x.open ? '#26a69a66' : '#ef535066' })));
  }
  const last = b[n - 1].close, near = [entry, stop].filter(x => x > last * 0.7 && x < last * 1.3);
  const s = chart.addCandlestickSeries({
    upColor: '#26a69a', downColor: '#ef5350', wickUpColor: '#26a69a', wickDownColor: '#ef5350', borderVisible: false, priceLineVisible: false, lastValueVisible: false,
    autoscaleInfoProvider: (orig: () => { priceRange: { minValue: number; maxValue: number } } | null) => {
      const r = orig();
      if (r?.priceRange) near.forEach(x => { r.priceRange.minValue = Math.min(r.priceRange.minValue, x); r.priceRange.maxValue = Math.max(r.priceRange.maxValue, x); });
      return r;
    },
  });
  s.setData(b.map(x => ({ time: x.date as Time, open: x.open, high: x.high, low: x.low, close: x.close })));
  for (const [k, len] of [['s20', 20], ['s50', 50], ['s200', 200]] as const) if (on[k]) {
    const l = chart.addLineSeries({ color: LINES.find(x => x[0] === k)![2], lineWidth: len === 200 ? 3 : 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
    l.setData(b.flatMap((x, i) => (i >= len - 1 ? [{ time: x.date as Time, value: sma(close, len, i) }] : [])));
  }

  const vis = b.slice(-VISIBLE), lo = Math.min(...vis.map(x => x.low)), hi = Math.max(...vis.map(x => x.high));
  const down = vis.findIndex(x => x.high === hi) < vis.findIndex(x => x.low === lo);
  const lows = swingLows(vis, 3), flipped = vis.map(x => ({ ...x, low: -x.high })), highs = swingLows(flipped, 3);
  const zones: [number, number, string, string, boolean][] = [];
  if (lows.length) { const p = vis[lows[lows.length - 1]].low; zones.push([p, p * 1.012, '#2a9d8f', last < p ? 'Gebrochene Unterstützung' : 'Unterstützung', false]); }
  if (highs.length) { const p = vis[highs[highs.length - 1]].high; zones.push([p * 0.988, p, last > p ? '#3987e5' : '#e05252', last > p ? 'Überwundener Widerstand' : 'Widerstand', true]); }
  const fibs = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1].map(f => [f, down ? lo + (hi - lo) * f : hi - (hi - lo) * f]);
  const Y = (p: number) => s.priceToCoordinate(p) ?? -99;
  type Scope = { context: CanvasRenderingContext2D; mediaSize: { width: number } };
  const areas = ({ context: g, mediaSize: { width: w } }: Scope) => {
    if (on.zone) zones.forEach(([p, q, c]) => { g.fillStyle = c + '38'; g.fillRect(0, Y(q), w, Y(p) - Y(q)); });
    if (on.fib) fibs.forEach(([, p]) => { const y = Math.round(Y(p)) + 0.5; g.strokeStyle = '#8a8f98'; g.lineWidth = 1; g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); });
  };
  const texts = ({ context: g, mediaSize: { width: w } }: Scope) => {
    g.font = '12px ' + FONT; g.lineJoin = 'round'; g.lineWidth = 4; g.strokeStyle = '#fff'; g.fillStyle = ink; g.textAlign = 'left';
    const T = (t: string, x: number, y: number, base: CanvasTextBaseline) => { g.textBaseline = base; g.strokeText(t, x, y); g.fillText(t, x, y); };
    if (on.zone) zones.forEach(([p, q, , t, top]) => (top ? T(t, w * 0.2, Y(q) - 3, 'bottom') : T(t, w * 0.2, Y(p) + 4, 'top')));
    if (on.fib) fibs.forEach(([f, p]) => T((f * 100).toLocaleString('de-DE') + ' %', 4, Y(p), 'middle'));
  };
  const view = (z: 'bottom' | 'top', fn: (x: Scope) => void) => ({ zOrder: () => z, renderer: () => ({ draw: (t: { useMediaCoordinateSpace(f: (x: Scope) => void): void }) => t.useMediaCoordinateSpace(fn) }) });
  s.attachPrimitive({ updateAllViews() {}, paneViews: () => [view('bottom', areas), view('top', texts)] } as unknown as ISeriesPrimitive<Time>);
  if (entry > 0) s.createPriceLine({ price: entry, title: 'Einstieg', color: '#0071e3', lineWidth: 2, lineStyle: 2, axisLabelVisible: true });
  if (stop > 0) s.createPriceLine({ price: stop, title: 'Stopp', color: '#d70015', lineWidth: 2, lineStyle: 2, axisLabelVisible: true });
  chart.timeScale().setVisibleLogicalRange({ from: n - VISIBLE, to: n + 3 });
}
