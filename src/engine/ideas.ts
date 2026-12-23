import { judgeChart } from './judge';
import type { Entry } from './ledger';
import type { Bar, Rules, Value } from './types';

export interface Idea { id: string; date: string; name: string; source: string; dir: 'up' | 'down'; mark: number; currency: string; until: string; text: string; stop: number | null; target: number | null; ended: string | null }

/** Ideen stehen im selben Protokoll wie die Buchungen. Entfernte bleiben mit Enddatum erhalten, sonst wird die Auswertung geschönt. */
export function readIdeas(ledger: Entry[]): Idea[] {
  const ends = new Map(ledger.flatMap(e => (e.type === 'idea_end' ? [[e.ref, e.date] as const] : [])));
  const voided = new Set(ledger.flatMap(e => (e.type === 'void' ? [e.ref] : [])));
  return ledger.flatMap(e => (e.type === 'idea' && !voided.has(e.id)
    ? [{ id: e.id, date: e.date, name: e.name, source: e.source, dir: e.dir, mark: e.mark, currency: e.currency, until: e.until, text: e.text ?? '', stop: e.stop ?? null, target: e.target ?? null, ended: ends.get(e.id) ?? null }] : []));
}

/** Kurse sind splitbereinigt, also muss die Marke Splits nach dem Eintrag mitmachen. */
export const splitFactor = (since: string, splits: [string, number][]) => splits.reduce((a, [d, r]) => (d > since ? a * r : a), 1);

/** Tag, an dem die Marke erreicht war. Am Eintragstag zählt nur der Schlusskurs, denn das Hoch kann vor dem Tipp gelegen haben. */
export function hitDate(i: Idea, b: Bar[], mark: number): string | null {
  const end = i.ended && i.ended < i.until ? i.ended : i.until, up = i.dir === 'up';
  const base = b.filter(x => x.date <= i.date).pop();
  if (base && (up ? base.close >= mark : base.close <= mark)) return base.date;
  return b.find(x => x.date > i.date && x.date <= end && (up ? x.high >= mark : x.low <= mark))?.date ?? null;
}

/** Handelstage nach dem Treffer, an denen gemessen wird: rund 1, 3 und 6 Monate. */
export const FOLLOW = [21, 63, 126] as const;
/** Vorsprung vor dem Index in Prozentpunkten ab dem Schlusskurs des Treffertags. null: noch nicht so weit. */
export function followUp(b: Bar[], index: Bar[], hit: string): (number | null)[] {
  const m = new Map(index.map(x => [x.date, x.adjClose])), both = b.filter(x => x.date >= hit && m.has(x.date));
  return FOLLOW.map(n => (both.length > n ? (both[n].adjClose / both[0].adjClose - m.get(both[n].date)! / m.get(both[0].date)!) * 100 : null));
}

export interface IdeaInput {
  /** Kerzen in Börsenwährung */ bars: Bar[]; /** Kerzen in der Währung der Marke */ markBars: Bar[]; /** aktueller Preis in der Währung der Marke */ price: number;
  splits: [string, number][]; versus: { bars: Bar[]; index: Bar[] }; value: Value | undefined; today: string;
  /** Aktuelle Sperren aus der Prüfung */ locks: string[];
}
export interface IdeaState {
  idea: Idea; mark: number; state: 'wartet' | 'offen' | 'erreicht' | 'abgelaufen';
  hit: string | null; /** Handelstage seit dem Treffer */ age: number; /** Abstand des Kurses zur Marke, vorzeichenlos */ distance: number;
  locks: string[]; /** Marke erreicht, keine Sperre, noch frisch und nah genug */ ready: boolean; /** warum trotz Treffer keine Meldung kommt */ late: string;
  then: { locked: boolean; reason: string } | null; follow: (number | null)[];
}

/** Zwei getrennte Antworten: Marke erreicht? Regeln in Ordnung? Sie werden nie zu einer Note verrechnet. */
export function ideaState(i: Idea, x: IdeaInput, r: Rules): IdeaState {
  const mark = i.mark / splitFactor(i.date, x.splits), distance = Math.abs(x.price / mark - 1), base = { idea: i, mark, distance, locks: x.locks };
  if (!x.markBars.length || !(x.price > 0)) return { ...base, state: 'wartet', hit: null, age: 0, ready: false, late: '', then: null, follow: [null, null, null] };
  const hit = hitDate(i, x.markBars, mark);
  if (!hit) return { ...base, state: i.until < x.today ? 'abgelaufen' : 'offen', hit, age: 0, ready: false, late: '', then: null, follow: [null, null, null] };
  const age = x.markBars.filter(b => b.date > hit).length;
  const late = age > r.ideas.watch_days ? `Die Marke wurde vor ${age} Handelstagen erreicht. Nach ${r.ideas.watch_days} meldet sich die Idee nicht mehr.` : distance > r.ideas.near ? 'Der Kurs ist inzwischen zu weit von der Marke entfernt.' : '';
  // Nur Kerzen bis zum Treffertag: So sah es damals aus, ohne Blick in die Zukunft
  const j = judgeChart(x.bars.filter(b => b.date <= hit), x.value?.type ?? 'stock', x.value?.sector ?? '', r);
  return { ...base, state: 'erreicht', hit, age, late, ready: !i.ended && !late && !x.locks.length, then: { locked: j.state !== 'Signal', reason: j.reason }, follow: followUp(x.versus.bars, x.versus.index, hit) };
}

export interface Tally { label: string; count: number; mean: (number | null)[]; measured: number[] }
/** Getrennt nach Quelle und nach dem damaligen Stand der Regeln. */
export function tally(s: IdeaState[]): Tally[] {
  const hits = s.filter(x => x.hit && x.then), one = (label: string, l: IdeaState[]): Tally => {
    const v = FOLLOW.map((_, k) => l.map(x => x.follow[k]).filter((y): y is number => y !== null));
    return { label, count: l.length, measured: v.map(y => y.length), mean: v.map(y => (y.length ? y.reduce((a, b) => a + b, 0) / y.length : null)) };
  };
  if (!hits.length) return [];
  return [one('Ohne Sperre', hits.filter(x => !x.then!.locked)), one('Gesperrt', hits.filter(x => x.then!.locked)), ...[...new Set(hits.map(x => x.idea.source))].sort().map(q => one(q, hits.filter(x => x.idea.source === q)))].filter(t => t.count);
}
