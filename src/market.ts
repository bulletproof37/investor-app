import { scanBars, type Scan } from './engine/scan';
import type { Bar, Value } from './engine/types';
import type { Repo } from './github';

export interface Quote { bars: Bar[]; live: { price: number; time: string } | null; ath: number; athDate: string; currency: string | null; earnings: string | null; splits: [string, number][]; fetchedAt: string | null; problem: string | null; error: string | null }
export interface FetchStatus { finishedAt: string; request: string | null; total: number; failed: Record<string, string> }

const obj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const str = (x: unknown) => (typeof x === 'string' ? x : null);

export function parsePrices(text: string): Record<string, Quote> {
  const x: unknown = JSON.parse(text);
  if (!obj(x) || x.schema !== 1 || !obj(x.symbols)) throw new Error('prices.json hat ein unbekanntes Format');
  return Object.fromEntries(Object.entries(x.symbols).map(([s, q]) => {
    if (!obj(q) || !Array.isArray(q.bars)) throw new Error(`prices.json: ${s} ist beschädigt`);
    const bars = q.bars.map((b: unknown): Bar => {
      if (!Array.isArray(b) || typeof b[0] !== 'string' || !b.slice(1, 7).every(v => typeof v === 'number') || b.length < 7) throw new Error(`prices.json: ${s} ist beschädigt`);
      return { date: b[0], open: b[1], high: b[2], low: b[3], close: b[4], adjClose: b[5], volume: b[6] };
    });
    const live = obj(q.live) && typeof q.live.price === 'number' && typeof q.live.time === 'string' ? { price: q.live.price, time: q.live.time } : null;
    return [s, { bars, live, ath: Number(q.ath), athDate: str(q.athDate) ?? '', currency: str(q.currency), earnings: str(q.earnings), splits: Array.isArray(q.splits) ? q.splits as [string, number][] : [], fetchedAt: str(q.fetchedAt), problem: str(q.problem), error: str(q.error) }];
  }));
}
export function parseStatus(text: string): FetchStatus {
  const x: unknown = JSON.parse(text);
  if (!obj(x) || x.schema !== 1 || typeof x.finishedAt !== 'string') throw new Error('status.json hat ein unbekanntes Format');
  return { finishedAt: x.finishedAt, request: str(x.request), total: Number(x.total), failed: obj(x.failed) ? x.failed as Record<string, string> : {} };
}

/** Werte, die gerade erst aus der Suche kamen, haben bis zum nächsten Abruf die Kerzen der Suche. */
export function withScan(quotes: Record<string, Quote>, values: Value[], scan: Scan | null): Record<string, Quote> {
  const add = values.flatMap(v => {
    const s = v.data_symbol, bars = s && scan && !quotes[s]?.bars.length ? scanBars(scan, s) : [];
    const q: Quote = { bars, live: null, ath: NaN, athDate: '', currency: v.currency, earnings: null, splits: [], fetchedAt: scan?.finishedAt ?? null, problem: null, error: null };
    return bars.length ? [[s!, q] as [string, Quote]] : [];
  });
  return add.length ? { ...quotes, ...Object.fromEntries(add) } : quotes;
}

/** Löst einen Abruf aus und wartet, bis genau diese Anfrage erledigt ist. */
export async function refresh(repo: Repo, id: string, wait: (ms: number) => Promise<void>, tries = 45): Promise<FetchStatus> {
  const path = 'requests/refresh.json';
  await repo.write(path, JSON.stringify({ id, at: new Date().toISOString() }) + '\n', await repo.sha(path), 'Kurse auf Knopfdruck abrufen');
  for (let i = 0; i < tries; i++) {
    await wait(8000);
    try {
      const s = parseStatus(await repo.text('status.json', 'prices'));
      if (s.request === id) return s;
    } catch (e) { if (i === tries - 1) throw e; } // beim Ersetzen des Zweigs kann die Datei kurz fehlen
  }
  throw new Error('Der Abruf dauert ungewöhnlich lange. Bitte auf GitHub unter „Actions“ von investor-data nachsehen.');
}
