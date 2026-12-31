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
  squat: [
    'Cossack squat',
    'Deep squat',
    'Chair squat',
    'Goblet squat',
    'Split squat',
    'Jump squat',
  ],
  hinge: [
    'Romanian deadlift',
    'Single-leg deadlift',
    'Hip hinge',
    'Sumo deadlift',
    'Kettlebell deadlift',
    'Trap bar deadlift',
  ],
  'horizontal push': [
    'Push-up',
    'Incline push-up',
    'Chest press',
    'Wall push-up',
    'Knee push-up',
    'Floor press',
  ],
  'vertical push': [
    'Pike push-up',
    'Overhead press',
    'Handstand push-up',
    'Arnold press',
    'Push press',
    'Seated press',
  ],
  'horizontal pull': [
    'Inverted row',
    'Seated row',
    'Bent-over row',
    'Band row',
    'Ring row',
    'One-arm row',
  ],
  'vertical pull': [
    'Pull-up',
    'Chin-up',
    'Lat pulldown',
    'Assisted pull-up',
    'Band pulldown',
    'Neutral-grip pull-up',
  ],
};
