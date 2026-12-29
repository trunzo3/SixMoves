export const PATTERNS = [
  'squat',
  'hinge',
  'horizontal push',
  'vertical push',
  'horizontal pull',
  'vertical pull',
] as const;

export type Pattern = (typeof PATTERNS)[number];

/** One fixed color per movement pattern, used consistently everywhere. */
export const PATTERN_COLORS: Record<Pattern, string> = {
  squat: '#ff5536',
  hinge: '#ff8500',
  'horizontal push': '#f9b400',
  'vertical push': '#18b500',
  'horizontal pull': '#0668ff',
  'vertical pull': '#a238ee',
};

export const PATTERN_LABELS: Record<Pattern, string> = {
  squat: 'Squat',
  hinge: 'Deadlift',
  'horizontal push': 'Push forward',
  'vertical push': 'Push overhead',
  'horizontal pull': 'Pull in',
  'vertical pull': 'Pull down',
};

export const EXAMPLES: Record<Pattern, string[]> = {
  squat: ['Cossack squat', 'Deep squat', 'Split squat'],
  hinge: ['Romanian deadlift', 'Single-leg deadlift', 'Hip hinge'],
  'horizontal push': ['Push-up', 'Incline push-up', 'Chest press'],
  'vertical push': ['Pike push-up', 'Overhead press', 'Handstand push-up'],
  'horizontal pull': ['Inverted row', 'Seated row', 'Bent-over row'],
  'vertical pull': ['Pull-up', 'Chin-up', 'Lat pulldown'],
};
