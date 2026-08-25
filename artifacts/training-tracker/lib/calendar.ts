import { SetEntry } from '@/lib/types';
import { Pattern } from '@/constants/patterns';

export function getLocalMidnight(d: Date = new Date()): Date {
  const result = new Date(d);
  result.setHours(0, 0, 0, 0);
  return result;
}

export function addDays(d: Date, days: number): Date {
  const result = new Date(d);
  result.setDate(result.getDate() + days);
  return result;
}

export function formatYYYYMMDD(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseYYYYMMDD(str: string): Date {
  const [y, m, d] = str.split('-').map(Number);
  return new Date(y, m - 1, d);
}

// Check if a date is today
export function isToday(d: Date): boolean {
  return formatYYYYMMDD(d) === formatYYYYMMDD(new Date());
}

export interface PeriodStats {
  currentReps: number;
  priorReps: number;
  dayCount: number;
  incomplete: boolean;
}

export function getWindowStats(
  sets: SetEntry[], 
  selectedDate: Date, 
  windowDays: number, 
  movementId: string | null = null
): PeriodStats {
  const currentEnd = getLocalMidnight(selectedDate);
  const currentStart = addDays(currentEnd, -(windowDays - 1));
  const priorEnd = addDays(currentStart, -1);
  const priorStart = addDays(priorEnd, -(windowDays - 1));

  let currentReps = 0;
  let priorReps = 0;

  for (const set of sets) {
    if (movementId && set.movementId !== movementId) continue;
    const d = new Date(set.performedAt);
    if (d >= currentStart && d < addDays(currentEnd, 1)) {
      currentReps += set.reps;
    } else if (d >= priorStart && d < addDays(priorEnd, 1)) {
      priorReps += set.reps;
    }
  }

  return {
    currentReps,
    priorReps,
    dayCount: windowDays,
    incomplete: isToday(selectedDate),
  };
}

export function getPercentChangeText(current: number, prior: number): { text: string; positive: boolean; neutral: boolean } {
  if (prior === 0) {
    if (current === 0) return { text: "0%", positive: true, neutral: true };
    return { text: "No baseline", positive: true, neutral: false };
  }
  const pct = Math.round(((current - prior) / prior) * 100);
  if (pct === 0) return { text: "0%", positive: true, neutral: true };
  if (pct > 0) return { text: `+${pct}%`, positive: true, neutral: false };
  return { text: `${pct}%`, positive: false, neutral: false };
}

// Pattern coverage (Mon-Sun week of the selected date)
export function getPatternCoverage(sets: SetEntry[], movementsMap: Map<string, Pattern>, selectedDate: Date) {
  const currentEnd = getLocalMidnight(selectedDate);
  const dayOfWeek = currentEnd.getDay(); // 0 is Sunday, 1 is Monday
  // Mon = 1, Tue = 2, Wed = 3, Thu = 4, Fri = 5, Sat = 6, Sun = 0
  const daysToMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
  const startOfWeek = addDays(currentEnd, -daysToMonday);
  const endOfWeek = addDays(startOfWeek, 6);

  const coverage = new Set<Pattern>();
  for (const set of sets) {
    const d = new Date(set.performedAt);
    if (d >= startOfWeek && d < addDays(endOfWeek, 1)) {
      const pattern = movementsMap.get(set.movementId);
      if (pattern) coverage.add(pattern);
    }
  }

  return { coverage, startOfWeek, endOfWeek };
}

// Hourly cumulative reps for the selected date vs prior date
export function getHourlyCumulative(sets: SetEntry[], selectedDate: Date, movementId: string | null = null) {
  const currentDay = getLocalMidnight(selectedDate);
  const priorDay = addDays(currentDay, -1);
  
  const currentHourly = new Array(24).fill(0);
  const priorHourly = new Array(24).fill(0);

  for (const set of sets) {
    if (movementId && set.movementId !== movementId) continue;
    const d = new Date(set.performedAt);
    const setMidnight = getLocalMidnight(d);
    
    if (setMidnight.getTime() === currentDay.getTime()) {
      currentHourly[d.getHours()] += set.reps;
    } else if (setMidnight.getTime() === priorDay.getTime()) {
      priorHourly[d.getHours()] += set.reps;
    }
  }

  const currentCum = new Array(24).fill(0);
  const priorCum = new Array(24).fill(0);

  let cSum = 0;
  let pSum = 0;
  for (let i = 0; i < 24; i++) {
    cSum += currentHourly[i];
    pSum += priorHourly[i];
    currentCum[i] = cSum;
    priorCum[i] = pSum;
  }

  return { currentCum, priorCum, currentDay, priorDay };
}
