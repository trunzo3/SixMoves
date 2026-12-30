import { PATTERNS, PATTERN_LABELS, type Pattern } from '../constants/patterns';
import { addDays, getLocalMidnight } from './calendar';
import type { Movement, SetEntry } from './types';

export const categoryId = (pattern: Pattern) => `category:${pattern}`;
export function categories(createdAt: string): Movement[] {
  return PATTERNS.map((pattern) => ({
    id: categoryId(pattern),
    name: PATTERN_LABELS[pattern],
    pattern,
    createdAt,
    hidden: false,
  }));
}

// Display projection only: edits and exports always use the original records.
export function categorySets(movements: Movement[], sets: SetEntry[]) {
  const ids = new Map(movements.map((m) => [m.id, categoryId(m.pattern)]));
  return sets.map((set) => ({ ...set, movementId: ids.get(set.movementId) ?? set.movementId }));
}

export function setCountLabel(count: number) {
  return `${count} total ${count === 1 ? 'set' : 'sets'}`;
}

export function daySets(sets: SetEntry[], date: Date) {
  const start = getLocalMidnight(date);
  const end = addDays(start, 1);
  return sets
    .filter((set) => {
      const time = new Date(set.performedAt);
      return time >= start && time < end;
    })
    .reverse()
    .sort(
      (a, b) =>
        Date.parse(b.performedAt) - Date.parse(a.performedAt) ||
        Date.parse(b.loggedAt) - Date.parse(a.loggedAt),
    );
}

export function createProgressLookup(movements: Movement[], sets: SetEntry[]) {
  const totals = new Map<string, Map<number, number>>();
  for (const set of categorySets(movements, sets)) {
    const day = getLocalMidnight(new Date(set.performedAt)).getTime();
    const reps = totals.get(set.movementId) ?? new Map<number, number>();
    reps.set(day, (reps.get(day) ?? 0) + set.reps);
    totals.set(set.movementId, reps);
  }
  return (pattern: Pattern, date: Date) => {
    const day = getLocalMidnight(date);
    const reps = totals.get(categoryId(pattern));
    const today = reps?.get(day.getTime()) ?? 0;
    let last: number | undefined;
    for (const t of reps?.keys() ?? []) {
      if (t < day.getTime() && (last === undefined || t > last)) last = t;
    }
    const lastDay = last === undefined ? null : new Date(last);
    const lastReps = last === undefined ? 0 : reps!.get(last)!;
    const mode =
      last === undefined ? 'first' : last === addDays(day, -1).getTime() ? 'consecutive' : 'return';
    const target =
      mode === 'first' ? 1 : mode === 'return' ? Math.ceil(lastReps / 2) : lastReps + 1;
    return {
      mode,
      today,
      lastDay,
      lastReps,
      target,
      checked: today > 0,
      remaining: Math.max(0, target - today),
    } as const;
  };
}
export type Lookup = ReturnType<typeof createProgressLookup>;
export type Progress = ReturnType<Lookup>;

export function comparison(p: Progress, date: Date) {
  const saved = `${p.today} reps today`;
  if (!p.lastDay) return saved;
  const when =
    p.mode === 'consecutive'
      ? 'yesterday'
      : 'on ' +
        p.lastDay.toLocaleDateString(
          'en-US',
          p.lastDay >= addDays(getLocalMidnight(date), -6)
            ? { weekday: 'long' }
            : { month: 'short', day: 'numeric' },
        );
  return `${saved}  •  ${p.lastReps} ${when}`;
}
export function guidance(p: Progress) {
  if (p.mode === 'first') return p.checked ? 'First day' : 'Aim for 1 today';
  const previous = p.mode === 'consecutive' ? 'yesterday' : 'last time';
  if (p.today > p.lastReps) return `Beat ${previous} by ${p.today - p.lastReps}`;
  if (p.mode === 'return' && p.remaining)
    return p.checked ? `${p.remaining} more to reach ${p.target}` : `Aim for ${p.target} today`;
  return `${p.lastReps + 1 - p.today} more to beat ${previous}`;
}

// Movement button appearance. A first-ever day has lastReps 0, so any rep counts as matched.
export function tileState(p: Progress) {
  if (!p.checked) return 'zero';
  return p.today >= p.lastReps ? 'matched' : 'participated';
}

// The target is shown only while there is an earlier day to compare with and it is unmet.
export function todayLabel(p: Progress) {
  const showTarget = p.mode !== 'first' && p.today < p.target;
  const count = showTarget ? p.target : p.today;
  return `${p.today}${showTarget ? ` of ${p.target}` : ''} ${count === 1 ? 'rep' : 'reps'} today`;
}

export type Reward = 'first' | 'return' | 'target' | 'improved' | 'all';
// Only a live save can cross these thresholds. Edits change totals, never the event ledger.
export function liveRewards(lookup: Lookup, pattern: Pattern, date: Date, reps: number) {
  const p = lookup(pattern, date);
  const next = p.today + reps;
  const events: Reward[] = [];
  if (!p.checked && p.mode !== 'consecutive') events.push(p.mode);
  if (p.mode === 'return' && p.remaining > 0 && next >= p.target) events.push('target');
  if (p.lastDay && p.today <= p.lastReps && next > p.lastReps) events.push('improved');
  if (!p.checked && PATTERNS.every((other) => other === pattern || lookup(other, date).checked))
    events.push('all');
  const key = (event: Reward) => (event === 'all' ? event : `${pattern}:${event}`);
  return { earned: events, keys: events.map(key) };
}
