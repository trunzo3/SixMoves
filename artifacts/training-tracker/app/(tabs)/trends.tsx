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
import { ConsistencyGrid } from '@/components/ConsistencyGrid';
import { useColors } from '@/hooks/useColors';
import { PATTERNS } from '@/constants/patterns';
import { useTraining } from '@/lib/store';
import {
  getWindowStats,
  getPercentChangeText,
  getLocalMidnight,
  addDays,
  formatYYYYMMDD,
  isToday,
} from '@/lib/calendar';
import { CalendarModal } from '@/components/CalendarModal';
import { SetRow } from '@/components/SetRow';

export default function TrendsScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { movements, sets } = useTraining();

  const [selectedDate, setSelectedDate] = useState(new Date());
  const [showCalendar, setShowCalendar] = useState(false);
  const [chosenId, setFilterMovementId] = useState<string | null>(null);

  const movementsMap = useMemo(() => new Map(movements.map(m => [m.id, m])), [movements]);

  const sortedMovements = useMemo(() => {
    return [...movements].sort((a, b) => {
      const pA = PATTERNS.indexOf(a.pattern);
      const pB = PATTERNS.indexOf(b.pattern);
      if (pA !== pB) return pA - pB;
      return a.name.localeCompare(b.name);
    });
  }, [movements]);

  const filterMovementId = chosenId && movementsMap.has(chosenId)
    ? chosenId
    : (sortedMovements.find(m => !m.hidden) ?? sortedMovements[0])?.id;

  // Selected date history
  const selectedDateMidnight = getLocalMidnight(selectedDate).getTime();
  const historySets = useMemo(() => {
    return sets
      .filter(s => getLocalMidnight(new Date(s.performedAt)).getTime() === selectedDateMidnight)
      .sort((a, b) => a.performedAt.localeCompare(b.performedAt));
  }, [sets, selectedDateMidnight]);

  const renderStatCard = (days: number) => {
    if (!filterMovementId) return null;
    const { current, prior, incomplete } = getWindowStats(sets, selectedDate, days, filterMovementId);
    const { text, positive, neutral } = getPercentChangeText(current, prior);
    const comparison = current === prior ? 'same as before' : `${current > prior ? 'up' : 'down'} from ${prior}`;
    const c = neutral ? colors.mutedForeground : positive ? '#63c77b' : colors.destructive;
    return (
      <View style={[styles.statCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Text
          style={[styles.statTitle, { color: colors.mutedForeground }]}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.7}
        >
          {days}-DAY AVERAGE
        </Text>
        <View style={styles.statRow}>
          <Text style={[styles.statCurrent, { color: colors.foreground }]}>{current}</Text>
          <View style={[styles.statBadge, { backgroundColor: c + '22' }]}>
            <Text style={[styles.statBadgeText, { color: c }]}>{text}</Text>
          </View>
        </View>
        <Text style={[styles.statPeriod, { color: colors.foreground }]}>
          a day, {comparison}
        </Text>
        {incomplete && (
          <Text style={[styles.statPrior, { color: colors.mutedForeground }]}>today in progress</Text>
        )}
      </View>
    );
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
            {historySets.map(item => (
              <SetRow key={item.id} set={item} movement={movementsMap.get(item.movementId)} />
            ))}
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
          LAST 14 DAYS
        </Text>
        <ConsistencyGrid movements={sortedMovements} sets={sets} date={selectedDate} />

        <Text style={[styles.sectionLabel, styles.reportSection, { color: colors.mutedForeground }]}>
          PERIOD COMPARISON
        </Text>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterScroll}
        >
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
          {renderStatCard(7)}
          {renderStatCard(28)}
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
    flexWrap: 'wrap',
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
  historyHeader: {
    gap: 5,
    marginBottom: 4,
  },
  historySummary: {
    fontSize: 13,
    fontFamily: 'Inter_600SemiBold',
  },
  historyList: { gap: 10 },
  empty: { alignItems: 'center', gap: 12, paddingVertical: 40 },
  emptyText: {
    fontSize: 15,
    fontFamily: 'Inter_400Regular',
    textAlign: 'center',
  },
});