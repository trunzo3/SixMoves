import React, { useMemo, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PATTERN_COLORS, PATTERNS } from '@/constants/patterns';
import { useColors } from '@/hooks/useColors';
import { useTraining } from '@/lib/store';
import { getLocalMidnight, addDays, getPercentChangeText } from '@/lib/calendar';
import type { Load, Movement, SetEntry } from '@/lib/types';
import { SetRow } from '@/components/SetRow';

const RIR_VALUES: SetEntry['rir'][] = [0, 1, 2, 3, 4];
type LoadMode = 'pounds' | 'band';

export default function LogScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const {
    ready,
    error,
    movements,
    sets,
    bands,
    logSet,
    reminders,
    reminderPermissionDenied,
    setRemindersEnabled,
  } = useTraining();
  const [reminderBusy, setReminderBusy] = useState(false);

  const toggleReminders = async () => {
    if (reminderBusy) return;
    setReminderBusy(true);
    try {
      await setRemindersEnabled(!reminders.enabled);
      if (Platform.OS !== 'web') void Haptics.selectionAsync();
    } catch (cause) {
      Alert.alert('Could not update reminders', cause instanceof Error ? cause.message : 'Unknown error');
    } finally {
      setReminderBusy(false);
    }
  };

  const sortedMovements = useMemo(() => {
    return [...movements].sort((a, b) => {
      const patternDifference = PATTERNS.indexOf(a.pattern) - PATTERNS.indexOf(b.pattern);
      if (patternDifference !== 0) return patternDifference;
      return a.name.localeCompare(b.name);
    });
  }, [movements]);

  const [movementId, setMovementId] = useState<string | null>(null);
  const [reps, setReps] = useState(10);
  const [repsText, setRepsText] = useState('10');
  const [loadExpanded, setLoadExpanded] = useState(false);
  const [loadMode, setLoadMode] = useState<LoadMode>('pounds');
  const [poundsText, setPoundsText] = useState('');
  const [bandName, setBandName] = useState('');
  const [isLogging, setIsLogging] = useState(false);
  const [flashColor, setFlashColor] = useState(colors.primary);
  const flash = useRef(new Animated.Value(0)).current;
  const [lastLoggedId, setLastLoggedId] = useState<string | null>(null);

  const selected = sortedMovements.find((movement) => movement.id === movementId) ?? null;
  const patternColor = selected ? PATTERN_COLORS[selected.pattern] : colors.primary;
  const compactTiles = sortedMovements.length > 6;

  const todayMidnight = getLocalMidnight();
  const yesterdayMidnight = addDays(todayMidnight, -1);
  const nowTime = new Date();
  const currentHour = nowTime.getHours();
  const currentMinute = nowTime.getMinutes();
  const currentSecond = nowTime.getSeconds();

  let todayReps = 0;
  let yesterdayReps = 0;
  let yesterdayRepsToNow = 0;

  for (const set of sets) {
    if (movementId && set.movementId !== movementId) continue;
    const d = new Date(set.performedAt);
    const dTime = d.getTime();

    if (dTime >= todayMidnight.getTime() && dTime < addDays(todayMidnight, 1).getTime()) {
      todayReps += set.reps;
    } else if (dTime >= yesterdayMidnight.getTime() && dTime < todayMidnight.getTime()) {
      yesterdayReps += set.reps;
      if (
        d.getHours() < currentHour ||
        (d.getHours() === currentHour && d.getMinutes() < currentMinute) ||
        (d.getHours() === currentHour && d.getMinutes() === currentMinute && d.getSeconds() <= currentSecond)
      ) {
        yesterdayRepsToNow += set.reps;
      }
    }
  }

  const tomorrowMidnight = addDays(todayMidnight, 1);
  const todayStart = todayMidnight.getTime();
  const todayEnd = tomorrowMidnight.getTime();
  const movementsById = new Map(movements.map((movement) => [movement.id, movement]));
  const todaySets: SetEntry[] = [];
  const todayRepsByMovement = new Map<string, number>();
  for (const set of sets) {
    const t = new Date(set.performedAt).getTime();
    if (t < todayStart || t >= todayEnd) continue;
    todaySets.push(set);
    todayRepsByMovement.set(set.movementId, (todayRepsByMovement.get(set.movementId) ?? 0) + set.reps);
  }
  todaySets.sort(
    (a, b) => b.performedAt.localeCompare(a.performedAt) || b.loggedAt.localeCompare(a.loggedAt),
  );

  const resetLoad = () => {
    setLoadExpanded(false);
    setLoadMode('pounds');
    setPoundsText('');
    setBandName('');
  };

  const selectMovement = (movement: Movement) => {
    let lastReps = 10;
    for (let index = sets.length - 1; index >= 0; index -= 1) {
      if (sets[index]?.movementId === movement.id) {
        lastReps = sets[index]!.reps;
        break;
      }
    }
    setMovementId(movement.id);
    setReps(lastReps);
    setRepsText(String(lastReps));

    if (movement.defaultLoad?.kind === 'pounds') {
      setLoadExpanded(true);
      setLoadMode('pounds');
      setPoundsText(String(movement.defaultLoad.pounds));
      setBandName('');
    } else if (movement.defaultLoad?.kind === 'band') {
      setLoadExpanded(true);
      setLoadMode('band');
      setBandName(movement.defaultLoad.band);
      setPoundsText('');
    } else {
      resetLoad();
    }
    if (Platform.OS !== 'web') void Haptics.selectionAsync();
  };

  const adjustReps = (delta: number) => {
    const next = Math.max(1, reps + delta);
    setReps(next);
    setRepsText(String(next));
    if (Platform.OS !== 'web') void Haptics.selectionAsync();
  };

  const onRepsText = (text: string) => {
    const clean = text.replace(/[^0-9]/g, '');
    setRepsText(clean);
    const parsed = Number.parseInt(clean, 10);
    if (Number.isFinite(parsed) && parsed > 0) setReps(parsed);
  };

  const selectedLoad = (): Load | undefined => {
    if (!loadExpanded) return undefined;
    if (loadMode === 'pounds') {
      const pounds = Number.parseFloat(poundsText);
      return Number.isFinite(pounds) && pounds > 0 ? { kind: 'pounds', pounds } : undefined;
    }
    return bandName ? { kind: 'band', band: bandName } : undefined;
  };

  const commitSet = async (rir: SetEntry['rir']) => {
    if (!selected || isLogging || reps <= 0) return;
    const load = selectedLoad();
    if (loadExpanded && !load) {
      Alert.alert(
        'Choose a load',
        loadMode === 'pounds'
          ? 'Enter a positive weight in pounds.'
          : 'Choose a resistance band.',
      );
      return;
    }

    setIsLogging(true);
    try {
      const logged = await logSet({
        movementId: selected.id,
        reps,
        rir,
        ...(load ? { load } : {}),
      });
      if (Platform.OS !== 'web') {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      }
      setLastLoggedId(logged.id);
      setFlashColor(PATTERN_COLORS[selected.pattern]);
      setMovementId(null);
      setReps(10);
      setRepsText('10');
      resetLoad();
      flash.setValue(1);
      Animated.timing(flash, {
        toValue: 0,
        duration: 900,
        useNativeDriver: true,
      }).start();
    } catch (cause) {
      Alert.alert('Could not log set', cause instanceof Error ? cause.message : 'Unknown error');
    } finally {
      setIsLogging(false);
    }
  };

  if (ready && error) {
    return (
      <View style={[styles.centered, { backgroundColor: colors.background }]}>
        <Text style={[styles.errorTitle, { color: colors.foreground }]}>Storage unavailable</Text>
        <Text style={[styles.errorText, { color: colors.mutedForeground }]}>{error.message}</Text>
      </View>
    );
  }

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: colors.background,
          paddingTop: Platform.OS === 'web' ? 67 : insets.top,
        },
      ]}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Platform.OS === 'web' ? 96 : 82 + insets.bottom * 0.25 },
        ]}
      >
        <Pressable
          testID="reminder-toggle"
          accessibilityRole="switch"
          accessibilityState={{ checked: reminders.enabled }}
          onPress={() => void toggleReminders()}
          hitSlop={6}
          style={({ pressed }) => [
            styles.reminderPill,
            {
              backgroundColor: reminders.enabled ? colors.foreground : colors.secondary,
              opacity: pressed || reminderBusy ? 0.7 : 1,
            },
          ]}
        >
          <Feather
            name={reminders.enabled ? 'bell' : 'bell-off'}
            size={13}
            color={reminders.enabled ? colors.background : colors.mutedForeground}
          />
          <Text
            style={[
              styles.reminderPillText,
              { color: reminders.enabled ? colors.background : colors.mutedForeground },
            ]}
          >
            {reminders.enabled
              ? `Reminders on · every ${reminders.intervalMinutes} min`
              : 'Reminders off'}
          </Text>
        </Pressable>
        {reminderPermissionDenied && !reminders.enabled && (
          <Text style={[styles.reminderDenied, { color: colors.mutedForeground }]}>
            Notifications are turned off for SixMoves in the iPhone Settings app.
          </Text>
        )}

        <View style={styles.header}>
          <View style={{ flex: 1 }}>
            <View style={styles.headerTop}>
              <Text style={[styles.headerLabel, { color: colors.mutedForeground }]} numberOfLines={1}>
                {selected ? selected.name.toUpperCase() : 'SELECT A MOVEMENT'}
              </Text>
              {movementId && (
                <Pressable onPress={() => setMovementId(null)} hitSlop={8}>
                  <Feather name="x" size={14} color={colors.mutedForeground} />
                </Pressable>
              )}
            </View>
            {selected && (
              <View style={styles.headerStats}>
                <Text style={[styles.headerTotal, { color: colors.foreground }]}>
                  {todayReps}{' '}
                  <Text style={[styles.headerUnit, { color: colors.mutedForeground }]}>reps today</Text>
                </Text>
                {yesterdayReps > 0 && (
                  <View style={styles.comparisonGroup}>
                    <Text style={[styles.comparisonText, { color: colors.mutedForeground }]}>
                      {todayReps > yesterdayRepsToNow
                        ? `${todayReps - yesterdayRepsToNow} ahead of yesterday`
                        : todayReps < yesterdayRepsToNow
                          ? `${yesterdayRepsToNow - todayReps} behind yesterday`
                          : 'Tied with yesterday'}
                    </Text>
                    <Text style={[styles.comparisonText, { color: colors.mutedForeground }]}>
                      {todayReps > yesterdayReps
                        ? `Beat yesterday by ${todayReps - yesterdayReps}`
                        : `${yesterdayReps - todayReps + 1} to beat the day`}
                    </Text>
                  </View>
                )}
              </View>
            )}
          </View>
          <Animated.View style={{ opacity: flash, position: 'absolute', right: 0, bottom: 8 }}>
            <Text style={[styles.loggedFlash, { color: flashColor }]}>Logged</Text>
          </Animated.View>
        </View>

        <View style={styles.repsBlock}>
          <Pressable
            onPress={() => adjustReps(-1)}
            onLongPress={() => adjustReps(-5)}
            style={({ pressed }) => [
              styles.stepBtn,
              { backgroundColor: colors.secondary, opacity: pressed ? 0.7 : 1 },
            ]}
          >
            <Text style={[styles.stepBtnText, { color: colors.foreground }]}>−</Text>
          </Pressable>
          <View style={styles.repsCenter}>
            <TextInput
              value={repsText}
              onChangeText={onRepsText}
              keyboardType="number-pad"
              returnKeyType="done"
              style={[styles.repsInput, { color: colors.foreground }]}
              maxLength={3}
              selectTextOnFocus
            />
            <Text style={[styles.repsLabel, { color: colors.mutedForeground }]}>reps</Text>
          </View>
          <Pressable
            onPress={() => adjustReps(1)}
            onLongPress={() => adjustReps(5)}
            style={({ pressed }) => [
              styles.stepBtn,
              { backgroundColor: colors.secondary, opacity: pressed ? 0.7 : 1 },
            ]}
          >
            <Text style={[styles.stepBtnText, { color: colors.foreground }]}>+</Text>
          </Pressable>
        </View>

        <View style={styles.loadArea}>
          {!loadExpanded ? (
            <Pressable
              onPress={() => setLoadExpanded(true)}
              style={({ pressed }) => [styles.addLoad, { opacity: pressed ? 0.65 : 1 }]}
            >
              <Feather name="plus" size={14} color={colors.mutedForeground} />
              <Text style={[styles.addLoadText, { color: colors.mutedForeground }]}>add load</Text>
            </Pressable>
          ) : (
            <View style={styles.loadExpanded}>
              <View style={styles.loadModeRow}>
                {(['pounds', 'band'] as const).map((mode) => {
                  const active = loadMode === mode;
                  return (
                    <Pressable
                      key={mode}
                      onPress={() => setLoadMode(mode)}
                      style={[
                        styles.loadModeBtn,
                        {
                          backgroundColor: active ? colors.foreground : colors.secondary,
                          borderColor: active ? colors.foreground : colors.border,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.loadModeText,
                          { color: active ? colors.background : colors.mutedForeground },
                        ]}
                      >
                        {mode === 'pounds' ? 'lb' : 'Band'}
                      </Text>
                    </Pressable>
                  );
                })}
                <Pressable onPress={resetLoad} hitSlop={8} style={styles.clearLoad}>
                  <Feather name="x" size={17} color={colors.mutedForeground} />
                </Pressable>
              </View>
              {loadMode === 'pounds' ? (
                <View style={styles.poundsRow}>
                  <TextInput
                    value={poundsText}
                    onChangeText={(text) => setPoundsText(text.replace(/[^0-9.]/g, ''))}
                    keyboardType="decimal-pad"
                    returnKeyType="done"
                    placeholder="0"
                    placeholderTextColor={colors.mutedForeground}
                    style={[
                      styles.poundsInput,
                      {
                        color: colors.foreground,
                        backgroundColor: colors.card,
                        borderColor: colors.border,
                      },
                    ]}
                    maxLength={6}
                  />
                  <Text style={[styles.loadUnit, { color: colors.mutedForeground }]}>lb</Text>
                </View>
              ) : bands.length > 0 ? (
                <View style={styles.bandRow}>
                  {bands.map((band) => {
                    const active = band.name === bandName;
                    return (
                      <Pressable
                        key={band.id}
                        onPress={() => setBandName(band.name)}
                        style={[
                          styles.bandBtn,
                          {
                            backgroundColor: active ? patternColor : colors.card,
                            borderColor: active ? patternColor : colors.border,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.bandBtnText,
                            { color: active ? '#141414' : colors.foreground },
                          ]}
                        >
                          {band.name}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              ) : (
                <Text style={[styles.noBands, { color: colors.mutedForeground }]}>
                  Add band names in Settings first.
                </Text>
              )}
            </View>
          )}
        </View>

        <View style={styles.movementArea}>
          <Text style={[styles.sectionLabel, { color: colors.mutedForeground }]}>MOVEMENT</Text>
          <View style={styles.movementGrid}>
            {sortedMovements.map((movement) => {
              const active = movement.id === movementId;
              const color = PATTERN_COLORS[movement.pattern];
              const tileToday = todayRepsByMovement.get(movement.id) ?? 0;
              return (
                <Pressable
                  key={movement.id}
                  onPress={() => selectMovement(movement)}
                  style={({ pressed }) => [
                    styles.movementTile,
                    compactTiles && styles.compactMovementTile,
                    {
                      backgroundColor: color,
                      borderColor: active ? colors.foreground : color,
                      borderWidth: active ? 3 : 1,
                      opacity: pressed ? 0.78 : active ? 1 : 0.84,
                    },
                  ]}
                >
                  <Text
                    style={[styles.movementName, tileToday > 0 && styles.movementNameWithToday]}
                    numberOfLines={tileToday > 0 ? 1 : 2}
                  >
                    {movement.name}
                  </Text>
                  {tileToday > 0 && <Text style={styles.movementToday}>{tileToday} today</Text>}
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={styles.rirArea}>
          <Text style={[styles.sectionLabel, { color: colors.mutedForeground }]}>
            REPS IN RESERVE · TAP TO LOG
          </Text>
          <View style={styles.rirRow}>
            {RIR_VALUES.map((value) => (
              <Pressable
                key={value}
                onPress={() => void commitSet(value)}
                disabled={!selected || isLogging}
                style={({ pressed }) => [
                  styles.rirBtn,
                  {
                    backgroundColor: selected ? colors.card : colors.secondary,
                    borderColor: selected ? patternColor : colors.border,
                    opacity: pressed ? 0.72 : selected ? 1 : 0.55,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.rirBtnText,
                    { color: selected ? colors.foreground : colors.mutedForeground },
                  ]}
                >
                  {value === 4 ? '4+' : value}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>

        <View style={styles.todayArea}>
          <Text style={[styles.sectionLabel, { color: colors.mutedForeground }]}>TODAY</Text>
          {todaySets.length > 0 ? (
            <View style={styles.todayList}>
              {todaySets.map((set) => (
                <SetRow
                  key={set.id}
                  set={set}
                  movement={movementsById.get(set.movementId)}
                  highlight={set.id === lastLoggedId}
                />
              ))}
            </View>
          ) : (
            <Text style={[styles.todayEmpty, { color: colors.mutedForeground }]}>
              No sets logged today.
            </Text>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scrollContent: { paddingHorizontal: 16 },
  reminderPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 28,
    paddingHorizontal: 11,
    borderRadius: 14,
    marginTop: 8,
  },
  reminderPillText: { fontSize: 12, fontFamily: 'Inter_600SemiBold' },
  reminderDenied: { fontSize: 12, fontFamily: 'Inter_400Regular', marginTop: 6 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  errorTitle: { fontSize: 20, fontFamily: 'Inter_700Bold' },
  errorText: {
    marginTop: 8,
    fontSize: 14,
    fontFamily: 'Inter_400Regular',
    textAlign: 'center',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    paddingTop: 8,
    position: 'relative',
    minHeight: 80,
  },
  headerTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingRight: 60,
  },
  headerStats: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 12,
    flexWrap: 'wrap',
  },
  headerLabel: { fontSize: 11, fontFamily: 'Inter_600SemiBold', letterSpacing: 1.4 },
  headerTotal: { fontSize: 34, fontFamily: 'Inter_700Bold', lineHeight: 39 },
  headerUnit: { fontSize: 16, fontFamily: 'Inter_500Medium' },
  statBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    marginBottom: 4,
  },
  statBadgeText: {
    fontSize: 13,
    fontFamily: 'Inter_600SemiBold',
  },
  comparisonGroup: {
    marginTop: 4,
    gap: 2,
  },
  comparisonText: {
    fontSize: 13,
    fontFamily: 'Inter_500Medium',
  },
  loggedFlash: { fontSize: 15, fontFamily: 'Inter_600SemiBold', paddingBottom: 6 },
  repsBlock: {
    height: 78,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  stepBtn: {
    width: 62,
    height: 62,
    borderRadius: 31,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepBtnText: { fontSize: 31, fontFamily: 'Inter_500Medium', lineHeight: 36 },
  repsCenter: { width: 138, alignItems: 'center', justifyContent: 'center' },
  repsInput: {
    width: 138,
    height: 62,
    fontSize: 54,
    lineHeight: 60,
    fontFamily: 'Inter_700Bold',
    textAlign: 'center',
    padding: 0,
  },
  repsLabel: { fontSize: 12, fontFamily: 'Inter_500Medium', marginTop: -7 },
  loadArea: { minHeight: 42, justifyContent: 'center' },
  addLoad: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  addLoadText: { fontSize: 13, fontFamily: 'Inter_600SemiBold' },
  loadExpanded: { gap: 7 },
  loadModeRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  loadModeBtn: {
    minWidth: 54,
    height: 28,
    paddingHorizontal: 12,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadModeText: { fontSize: 12, fontFamily: 'Inter_600SemiBold' },
  clearLoad: { marginLeft: 4, padding: 4 },
  poundsRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  poundsInput: {
    minWidth: 82,
    height: 36,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 4,
    textAlign: 'center',
    fontSize: 17,
    fontFamily: 'Inter_600SemiBold',
  },
  loadUnit: { fontSize: 13, fontFamily: 'Inter_500Medium' },
  bandRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 6 },
  bandBtn: {
    minHeight: 32,
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bandBtnText: { fontSize: 12, fontFamily: 'Inter_600SemiBold' },
  noBands: { fontSize: 12, fontFamily: 'Inter_400Regular', textAlign: 'center' },
  movementArea: { marginTop: 7 },
  sectionLabel: {
    fontSize: 11,
    fontFamily: 'Inter_600SemiBold',
    letterSpacing: 1.25,
    marginBottom: 7,
  },
  movementGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  movementTile: {
    width: '48.8%',
    minHeight: 52,
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  compactMovementTile: { minHeight: 44, paddingVertical: 8 },
  movementName: {
    color: '#141414',
    fontSize: 14,
    fontFamily: 'Inter_700Bold',
    textAlign: 'center',
  },
  movementNameWithToday: { lineHeight: 16 },
  movementToday: {
    color: '#141414',
    fontSize: 11,
    lineHeight: 12,
    fontFamily: 'Inter_600SemiBold',
    textAlign: 'center',
  },
  rirArea: { marginTop: 14 },
  todayArea: { marginTop: 22 },
  todayList: { gap: 10 },
  todayEmpty: { fontSize: 14, fontFamily: 'Inter_400Regular' },
  rirRow: { flexDirection: 'row', gap: 8 },
  rirBtn: {
    flex: 1,
    height: 52,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rirBtnText: { fontSize: 20, fontFamily: 'Inter_700Bold' },
});