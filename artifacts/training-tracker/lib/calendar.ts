import { SetEntry } from '@/lib/types';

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

export function getWindowStats(
  sets: SetEntry[],
  selectedDate: Date,
  windowDays: number,
  movementId: string,
) {
  const end = addDays(getLocalMidnight(selectedDate), 1);
  const start = addDays(end, -windowDays);
  const priorStart = addDays(start, -windowDays);
  let current = 0;
  let prior = 0;
  for (const set of sets) {
    if (set.movementId !== movementId) continue;
    const date = new Date(set.performedAt);
    if (date < priorStart || date >= end) continue;
    if (date >= start) current += set.reps;
    else prior += set.reps;
  }
  const today = getLocalMidnight();
  return {
    current: Math.round(current / windowDays),
    prior: Math.round(prior / windowDays),
    incomplete: start <= today && today < end,
  };
}

export function getPercentChangeText(current: number, prior: number): { text: string; positive: boolean; neutral: boolean } {
  if (prior === 0) {
    if (current === 0) return { text: "0%", positive: true, neutral: true };
    return { text: "New", positive: true, neutral: false };
  }
  const pct = Math.round(((current - prior) / prior) * 100);
  if (pct === 0) return { text: "0%", positive: true, neutral: true };
  if (pct > 0) return { text: `+${pct}%`, positive: true, neutral: false };
  return { text: `${pct}%`, positive: false, neutral: false };
}
