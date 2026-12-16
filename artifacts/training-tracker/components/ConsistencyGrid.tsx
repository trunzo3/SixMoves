import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { PATTERNS, PATTERN_COLORS, PATTERN_LABELS } from '@/constants/patterns';
import { useColors } from '@/hooks/useColors';
import { addDays, isToday } from '@/lib/calendar';
import { createProgressLookup } from '@/lib/progress';
import type { Movement, SetEntry } from '@/lib/types';

const shortDate = (date: Date) => date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

type Props = { movements: Movement[]; sets: SetEntry[]; date: Date };

export function ConsistencyGrid({ movements, sets, date }: Props) {
  const colors = useColors();
  const progressFor = useMemo(() => createProgressLookup(movements, sets), [movements, sets]);
  const dates = useMemo(() => Array.from({ length: 14 }, (_, i) => addDays(date, i - 13)), [date]);
  const groups = useMemo(() => PATTERNS.map(pattern => {
    const rows = movements.filter(m => m.pattern === pattern).map(movement => ({
      movement,
      days: dates.map(day => progressFor(movement, day)),
    })).filter(row => !row.movement.hidden || row.days.some(day => day.today > 0));
    const covered = dates.map((_, i) => rows.some(row => row.days[i].today > 0));
    return { pattern, rows, covered };
  }), [movements, dates, progressFor]);

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      {groups.map(({ pattern, rows, covered }, index) => {
        const color = PATTERN_COLORS[pattern];
        return (
          <View key={pattern} style={[styles.group, index > 0 && {
            borderTopColor: colors.border, borderTopWidth: StyleSheet.hairlineWidth,
          }]}>
            <View style={styles.row}>
              <Text style={[styles.label, { color: colors.foreground }]}>{PATTERN_LABELS[pattern]}</Text>
              <View style={styles.days}>
                {covered.map((active, i) => (
                  <View key={i} style={[styles.mark, styles.circle, active
                    ? { backgroundColor: color, borderColor: color } : { borderColor: colors.mutedForeground, opacity: 0.36 }]} />
                ))}
              </View>
              <Text
                style={[styles.count, { color: colors.foreground }]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.7}
              >
                {covered.filter(Boolean).length}/14
              </Text>
            </View>
            {rows.length > 1 && rows.map(({ movement, days }) => (
              <View key={movement.id} style={styles.row}>
                <Text numberOfLines={1} style={[styles.label, styles.name, { color: colors.mutedForeground }]}>
                  {movement.name}
                </Text>
                <View style={styles.days}>
                  {days.map((day, i) => (
                    <View key={i} style={[styles.mark, day.today > 0
                      ? { backgroundColor: color, borderColor: color, opacity: day.done ? 1 : 0.27 }
                      : { borderColor: colors.mutedForeground, opacity: 0.36 }]} />
                  ))}
                </View>
                <View style={styles.count} />
              </View>
            ))}
          </View>
        );
      })}
      <View style={styles.axis}>
        <Text style={[styles.date, { color: colors.mutedForeground }]}>{shortDate(dates[0])}</Text>
        <Text style={[styles.date, { color: colors.mutedForeground }]}>{isToday(date) ? 'Today' : shortDate(date)}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 12, paddingTop: 4, paddingBottom: 12 },
  group: { paddingVertical: 10, gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  label: { width: 98, fontFamily: 'Inter_700Bold', fontSize: 13 },
  name: { paddingLeft: 8, fontFamily: 'Inter_400Regular', fontSize: 11 },
  days: { flex: 1, flexDirection: 'row', gap: 3, justifyContent: 'space-between' },
  mark: { flex: 1, aspectRatio: 1, borderRadius: 2, borderWidth: 1 },
  circle: { borderRadius: 20 },
  count: { width: 46, textAlign: 'right', fontSize: 12, fontFamily: 'Inter_700Bold' },
  axis: { flexDirection: 'row', justifyContent: 'space-between', marginLeft: 103, marginRight: 51 },
  date: { fontSize: 11, fontFamily: 'Inter_400Regular' },
});
