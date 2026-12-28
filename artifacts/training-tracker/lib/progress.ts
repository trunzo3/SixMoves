import { addDays, getLocalMidnight } from './calendar';
import type { Movement, SetEntry } from './types';

export type ProgressMode = 'first' | 'welcome' | 'beat';
export interface Progress {
  mode: ProgressMode;
  today: number;
  lastDay: Date | null;
  lastReps: number;
  target: number;
  done: boolean;
  toGo: number;
  over: number;
}

/** Index all history, including hidden movements and dates before the visible grid. */
export function createProgressLookup(movements: Movement[], sets: SetEntry[]) {
  const patterns = new Map(movements.map(m => [m.id, m.pattern]));
  const touched = new Map<Movement['pattern'], Set<number>>();
  const totals = new Map<string, Map<number, number>>();
  for (const set of sets) {
    const pattern = patterns.get(set.movementId);
    if (!pattern) continue;
    const day = getLocalMidnight(new Date(set.performedAt)).getTime();
    const days = touched.get(pattern) ?? new Set<number>();
    days.add(day);
    touched.set(pattern, days);
    const reps = totals.get(set.movementId) ?? new Map<number, number>();
    reps.set(day, (reps.get(day) ?? 0) + set.reps);
    totals.set(set.movementId, reps);
  }

  return function progressFor(movement: Movement, date: Date, extraReps = 0): Progress {
    const day = getLocalMidnight(date);
    const reps = totals.get(movement.id);
    const today = (reps?.get(day.getTime()) ?? 0) + extraReps;
    let last: number | undefined;
    if (reps) {
      for (const time of reps.keys()) {
        if (time < day.getTime() && (last === undefined || time > last)) last = time;
      }
    }
    const yesterday = addDays(day, -1).getTime();
    const mode = last === undefined ? 'first' : touched.get(movement.pattern)?.has(yesterday) ? 'beat' : 'welcome';
    const lastDay = last === undefined ? null : new Date(last);
    const lastReps = last === undefined ? 0 : reps!.get(last)!;
    const baseline = mode === 'beat' ? lastReps : 0;
    const target = baseline + 1;
    return { mode, today, lastDay, lastReps, target, done: today >= target, toGo: target - today, over: today - baseline };
  };
}
