import React, { useMemo, useState } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Svg, Polyline } from 'react-native-svg';
import { useColors } from '@/hooks/useColors';
import { PATTERN_COLORS, PATTERN_LABELS, PATTERNS, type Pattern } from '@/constants/patterns';
import { useTraining } from '@/lib/store';
import {
  getWindowStats,
  getPercentChangeText,
  getPatternCoverage,
  getHourlyCumulative,
  getLocalMidnight,
  addDays,
  formatYYYYMMDD,
  isToday,
} from '@/lib/calendar';
import { CalendarModal } from '@/components/CalendarModal';
import { formatLoad } from '@/lib/types';
import { useRouter } from 'expo-router';

export default function TrendsScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { movements, sets } = useTraining();

  const [selectedDate, setSelectedDate] = useState(new Date());
  const [showCalendar, setShowCalendar] = useState(false);
  const [filterMovementId, setFilterMovementId] = useState<string | null>(null);

  const movementsMap = useMemo(() => new Map(movements.map(m => [m.id, m])), [movements]);
  const patternMap = useMemo(() => new Map(movements.map(m => [m.id, m.pattern])), [movements]);

  const sortedMovements = useMemo(() => {
    return [...movements].sort((a, b) => {
      const pA = PATTERNS.indexOf(a.pattern);
      const pB = PATTERNS.indexOf(b.pattern);
      if (pA !== pB) return pA - pB;
      return a.name.localeCompare(b.name);
    });
  }, [movements]);

  // Hourly Chart Data
  const { currentCum, priorCum } = useMemo(
    () => getHourlyCumulative(sets, selectedDate),
    [sets, selectedDate],
  );

  // 7-day stats
  const stats7 = useMemo(() => 
    getWindowStats(sets, selectedDate, 7, filterMovementId),
  [sets, selectedDate, filterMovementId]);

  // 28-day stats
  const stats28 = useMemo(() => 
    getWindowStats(sets, selectedDate, 28, filterMovementId),
  [sets, selectedDate, filterMovementId]);

  const patternCoverage = useMemo(() => 
    getPatternCoverage(sets, patternMap, selectedDate),
  [sets, patternMap, selectedDate]);

  // Selected date history
  const selectedDateMidnight = getLocalMidnight(selectedDate).getTime();
  const historySets = useMemo(() => {
    return sets
      .filter(s => getLocalMidnight(new Date(s.performedAt)).getTime() === selectedDateMidnight)
      .sort((a, b) => a.performedAt.localeCompare(b.performedAt));
  }, [sets, selectedDateMidnight]);

  const renderStatCard = (
    title: string,
    stats: { currentReps: number; priorReps: number; dayCount: number; incomplete: boolean },
  ) => {
    const { text, positive, neutral } = getPercentChangeText(stats.currentReps, stats.priorReps);
    const c = neutral ? colors.mutedForeground : positive ? '#63c77b' : colors.destructive;
    return (
      <View style={[styles.statCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Text style={[styles.statTitle, { color: colors.mutedForeground }]}>{title}</Text>
        <View style={styles.statRow}>
          <Text style={[styles.statCurrent, { color: colors.foreground }]}>{stats.currentReps}</Text>
          <View style={[styles.statBadge, { backgroundColor: c + '22' }]}>
            <Text style={[styles.statBadgeText, { color: c }]}>{text}</Text>
          </View>
        </View>
        <Text style={[styles.statPeriod, { color: colors.foreground }]}>
          reps · {stats.dayCount} days{stats.incomplete ? ', today in progress' : ''}
        </Text>
        <Text style={[styles.statPrior, { color: colors.mutedForeground }]}>
          vs {stats.priorReps} reps in prior {stats.dayCount} days
        </Text>
      </View>
    );
  };

  const chartMax = Math.max(10, Math.max(...currentCum), Math.max(...priorCum));
  const chartHeight = 100;
  const chartWidth = 300;

  const makePolyline = (data: number[]) => {
    if (data.length === 0) return '';
    return data.map((val, i) => {
      const x = (i / (data.length - 1)) * chartWidth;
      const y = chartHeight - (val / chartMax) * chartHeight;
      return `${x},${y}`;
    }).join(' ');
  };

  const selectedIsToday = isToday(selectedDate);
  const moveSelectedDate = (days: number) => {
    setSelectedDate(addDays(getLocalMidnight(selectedDate), days));
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background, paddingTop: Platform.OS === 'web' ? 67 : insets.top }]}>
      <View style={styles.header}>
        <Text style={[styles.headerTitle, { color: colors.foreground }]}>Trends</Text>
      </View>

      <View style={styles.controls}>
        <View style={styles.dateNavigator}>
          <Pressable
            onPress={() => moveSelectedDate(-1)}
            style={({ pressed }) => [
              styles.dateArrow,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
                opacity: pressed ? 0.7 : 1,
              },
            ]}
          >
            <Feather name="chevron-left" size={22} color={colors.foreground} />
          </Pressable>
          <Pressable
            onPress={() => setShowCalendar(true)}
            style={({pressed}) => [
              styles.dateBtn,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
                opacity: pressed ? 0.7 : 1,
              },
            ]}
          >
            <Feather name="calendar" size={16} color={colors.foreground} />
            <Text style={[styles.dateBtnText, { color: colors.foreground }]}>
              {selectedIsToday ? 'Today' : selectedDate.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
            </Text>
          </Pressable>
          <Pressable
            onPress={() => moveSelectedDate(1)}
            disabled={selectedIsToday}
            style={({ pressed }) => [
              styles.dateArrow,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
                opacity: selectedIsToday ? 0.35 : pressed ? 0.7 : 1,
              },
            ]}
          >
            <Feather name="chevron-right" size={22} color={colors.foreground} />
          </Pressable>
        </View>
      </View>

      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: Platform.OS === 'web' ? 104 : 96 }]}>
        <View style={styles.historyHeader}>
          <Text style={[styles.sectionLabel, { color: colors.mutedForeground }]}>
            DAILY HISTORY · {formatYYYYMMDD(selectedDate)}
          </Text>
          <Text style={[styles.historySummary, { color: colors.foreground }]}>
            {historySets.reduce((sum, set) => sum + set.reps, 0)} reps · {historySets.length}{' '}
            {historySets.length === 1 ? 'set' : 'sets'}
          </Text>
        </View>
        {historySets.length > 0 ? (
          <View style={styles.historyList}>
            {historySets.map(item => {
              const movement = movementsMap.get(item.movementId);
              const patternColor = movement
                ? PATTERN_COLORS[movement.pattern]
                : colors.mutedForeground;
              const time = new Date(item.performedAt).toLocaleTimeString([], {
                hour: 'numeric',
                minute: '2-digit',
              });
              return (
                <Pressable
                  key={item.id}
                  onPress={() => router.push({ pathname: '/set/[id]', params: { id: item.id } })}
                  style={({ pressed }) => [
                    styles.historyRow,
                    {
                      backgroundColor: colors.card,
                      borderColor: colors.border,
                      opacity: pressed ? 0.8 : 1,
                    },
                  ]}
                >
                  <View style={[styles.historyPatternBar, { backgroundColor: patternColor }]} />
                  <View style={styles.historyBody}>
                    <Text style={[styles.historyName, { color: colors.foreground }]} numberOfLines={1}>
                      {movement?.name ?? 'Unknown movement'}
                    </Text>
                    <Text style={[styles.historyMeta, { color: colors.mutedForeground }]}>
                      {time}
                      {item.load ? ` · ${formatLoad(item.load)}` : ''}
                      {item.timestampEdited ? ' · edited' : ''}
                    </Text>
                  </View>
                  <View style={styles.historyRight}>
                    <Text style={[styles.historyReps, { color: colors.foreground }]}>{item.reps}</Text>
                    <Text style={[styles.historyRir, { color: colors.mutedForeground }]}>
                      RIR {item.rir === 4 ? '4+' : item.rir}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        ) : (
          <View style={styles.empty}>
            <Feather name="activity" size={32} color={colors.mutedForeground} />
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
              No sets logged on this date.
            </Text>
          </View>
        )}

        <Text style={[styles.sectionLabel, styles.reportSection, { color: colors.mutedForeground }]}>
          CUMULATIVE REPS BY HOUR
        </Text>
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.cardTitle, { color: colors.mutedForeground }]}>
            SELECTED DATE VS PREVIOUS DATE
          </Text>
          <View style={styles.chartArea}>
            <Svg width="100%" height={chartHeight} viewBox={`0 0 ${chartWidth} ${chartHeight}`} preserveAspectRatio="none">
              <Polyline points={makePolyline(priorCum)} fill="none" stroke={colors.mutedForeground} strokeWidth="2" strokeDasharray="4 4" />
              <Polyline points={makePolyline(currentCum)} fill="none" stroke={colors.primary} strokeWidth="3" />
            </Svg>
            <View style={styles.chartLegend}>
              <View style={styles.legendItem}>
                <View style={[styles.legendColor, { backgroundColor: colors.primary }]} />
                <Text style={[styles.legendText, { color: colors.foreground }]}>Selected Date</Text>
              </View>
              <View style={styles.legendItem}>
                <View style={[styles.legendColor, { backgroundColor: colors.mutedForeground }]} />
                <Text style={[styles.legendText, { color: colors.foreground }]}>Prior Date</Text>
              </View>
            </View>
          </View>
        </View>

        <Text style={[styles.sectionLabel, styles.reportSection, { color: colors.mutedForeground }]}>
          PERIOD COMPARISON
        </Text>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterScroll}
        >
          <Pressable
            onPress={() => setFilterMovementId(null)}
            style={({ pressed }) => [
              styles.filterChip,
              {
                backgroundColor: !filterMovementId ? colors.foreground : colors.card,
                borderColor: !filterMovementId ? colors.foreground : colors.border,
                opacity: pressed ? 0.8 : 1,
              },
            ]}
          >
            <Text style={[styles.filterChipText, { color: !filterMovementId ? colors.background : colors.foreground }]}>
              Overall
            </Text>
          </Pressable>
          {sortedMovements.map(movement => (
            <Pressable
              key={movement.id}
              onPress={() => setFilterMovementId(movement.id)}
              style={({ pressed }) => [
                styles.filterChip,
                {
                  backgroundColor: filterMovementId === movement.id ? colors.foreground : colors.card,
                  borderColor: filterMovementId === movement.id ? colors.foreground : colors.border,
                  opacity: pressed ? 0.8 : 1,
                },
              ]}
            >
              <Text style={[styles.filterChipText, { color: filterMovementId === movement.id ? colors.background : colors.foreground }]}>
                {movement.name}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
        <View style={styles.statsGrid}>
          {renderStatCard('7-DAY WINDOW', stats7)}
          {renderStatCard('28-DAY WINDOW', stats28)}
        </View>

        <Text style={[styles.sectionLabel, styles.reportSection, { color: colors.mutedForeground }]}>
          PATTERN COVERAGE
        </Text>
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.cardTitle, { color: colors.mutedForeground }]}>
            {patternCoverage.startOfWeek.toLocaleDateString(undefined, {month: 'short', day: 'numeric'})}
            {' – '}
            {patternCoverage.endOfWeek.toLocaleDateString(undefined, {month: 'short', day: 'numeric'})}
          </Text>
          <View style={styles.coverageGrid}>
            {PATTERNS.map(pattern => {
              const active = patternCoverage.coverage.has(pattern as Pattern);
              return (
                <View
                  key={pattern}
                  style={[
                    styles.coverageItem,
                    {
                      backgroundColor: active ? PATTERN_COLORS[pattern] : colors.secondary,
                      opacity: active ? 1 : 0.5,
                    },
                  ]}
                >
                  <Text style={[styles.coverageText, { color: active ? '#141414' : colors.mutedForeground }]}>
                    {PATTERN_LABELS[pattern]}
                  </Text>
                </View>
              );
            })}
          </View>
        </View>
      </ScrollView>

      <CalendarModal
        visible={showCalendar}
        selectedDate={selectedDate}
        onSelect={setSelectedDate}
        onClose={() => setShowCalendar(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 20 },
  header: {
    paddingTop: 12,
    paddingBottom: 14,
  },
  headerTitle: { fontSize: 28, fontFamily: 'Inter_700Bold' },
  controls: {
    gap: 12,
    marginBottom: 16,
  },
  dateNavigator: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  dateArrow: {
    width: 44,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dateBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  dateBtnText: {
    fontSize: 16,
    fontFamily: 'Inter_600SemiBold',
  },
  filterScroll: { gap: 8 },
  filterChip: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 16,
    borderWidth: 1,
  },
  filterChipText: {
    fontSize: 14,
    fontFamily: 'Inter_500Medium',
  },
  content: { gap: 16 },
  sectionLabel: {
    fontSize: 11,
    fontFamily: 'Inter_600SemiBold',
    letterSpacing: 1.25,
  },
  reportSection: {
    marginTop: 12,
  },
  statsGrid: {
    flexDirection: 'row',
    gap: 12,
  },
  statCard: {
    flex: 1,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
  },
  statTitle: {
    fontSize: 11,
    fontFamily: 'Inter_600SemiBold',
    letterSpacing: 1,
    marginBottom: 4,
  },
  statLabel: {
    fontSize: 12,
    fontFamily: 'Inter_500Medium',
    marginBottom: 8,
  },
  statRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  statCurrent: {
    fontSize: 28,
    fontFamily: 'Inter_700Bold',
  },
  statBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  statBadgeText: {
    fontSize: 12,
    fontFamily: 'Inter_600SemiBold',
  },
  statPeriod: {
    fontSize: 12,
    fontFamily: 'Inter_600SemiBold',
    marginTop: 4,
  },
  statPrior: {
    fontSize: 12,
    fontFamily: 'Inter_500Medium',
    marginTop: 4,
  },
  card: {
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
  },
  cardTitle: {
    fontSize: 11,
    fontFamily: 'Inter_600SemiBold',
    letterSpacing: 1,
    marginBottom: 16,
  },
  chartArea: { gap: 12 },
  chartLegend: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 16,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  legendColor: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  legendText: {
    fontSize: 12,
    fontFamily: 'Inter_500Medium',
  },
  coverageGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  coverageItem: {
    width: '47%',
    minHeight: 42,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 8,
  },
  coverageText: {
    fontSize: 13,
    fontFamily: 'Inter_600SemiBold',
    textAlign: 'center',
  },
  historyHeader: {
    gap: 5,
    marginBottom: 4,
  },
  historySummary: {
    fontSize: 13,
    fontFamily: 'Inter_600SemiBold',
  },
  historyList: { gap: 10 },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
  },
  historyPatternBar: { width: 5, alignSelf: 'stretch' },
  historyBody: { flex: 1, paddingVertical: 12, paddingHorizontal: 14 },
  historyName: { fontSize: 16, fontFamily: 'Inter_600SemiBold' },
  historyMeta: { fontSize: 13, fontFamily: 'Inter_400Regular', marginTop: 2 },
  historyRight: { alignItems: 'flex-end', paddingRight: 14 },
  historyReps: { fontSize: 22, fontFamily: 'Inter_700Bold' },
  historyRir: { fontSize: 12, fontFamily: 'Inter_500Medium' },
  empty: { alignItems: 'center', gap: 12, paddingVertical: 40 },
  emptyText: {
    fontSize: 15,
    fontFamily: 'Inter_400Regular',
    textAlign: 'center',
  },
});