import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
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
import { useRouter } from 'expo-router';
import { PATTERN_COLORS, PATTERNS } from '@/constants/patterns';
import { useColors } from '@/hooks/useColors';
import { useTraining } from '@/lib/store';
import { getLocalMidnight, addDays } from '@/lib/calendar';
import { formatClockMinutes, getReminderStatus } from '@/lib/reminders';
import { AllMovementsCelebration, MovementConfetti } from '@/components/Celebration';
import type { Load, Movement, SetEntry } from '@/lib/types';
import { SetRow } from '@/components/SetRow';

const RIR_VALUES: SetEntry['rir'][] = [0, 1, 2, 3, 4];
type LoadMode = 'pounds' | 'band';

type ProgressMode = 'first' | 'welcome' | 'beat';

interface Progress {
  mode: ProgressMode;
  today: number;
  done: boolean;
  /** Reps still needed to finish (1 for first time / welcome back). */
  toGo: number;
  /** Beat yesterday only: reps above yesterday's total. */
  over: number;
}

/**
 * Three ways to finish a movement today:
 * - first time: no sets before today; done at 1 rep.
 * - welcome back: has history but none yesterday; done at 1 rep.
 * - beat yesterday: done when today's reps exceed yesterday's.
 */
function progressFor(today: number, yesterday: number, hasHistory: boolean): Progress {
  if (yesterday > 0) {
    return {
      mode: 'beat',
      today,
      done: today > yesterday,
      toGo: yesterday - today + 1,
      over: today - yesterday,
    };
  }
  return { mode: hasHistory ? 'welcome' : 'first', today, done: today >= 1, toGo: 1, over: 0 };
}

function tileProgressText(progress: Progress): string {
  if (progress.mode === 'beat') {
    if (progress.done) return `Done · +${progress.over}`;
    return progress.today > 0
      ? `${progress.today} today · ${progress.toGo} to go`
      : `${progress.toGo} to go`;
  }
  if (!progress.done) return '1 to go';
  return progress.mode === 'welcome' ? 'Done · welcome back' : 'Done · first time';
}

function headerProgressText(progress: Progress): string | null {
  if (progress.done) {
    if (progress.mode === 'beat') return `beat yesterday by ${progress.over}`;
    return progress.mode === 'welcome' ? 'welcome back' : 'first time';
  }
  if (progress.mode === 'beat') return ` · ${progress.toGo} to beat yesterday`;
  if (progress.mode === 'welcome') return ' · 1 to come back';
  return null;
}

const CELEBRATION_TEXT: Record<ProgressMode, string> = {
  first: 'First time!',
  welcome: 'Welcome back!',
  beat: 'Beat yesterday!',
};

function reminderPillText(status: ReturnType<typeof getReminderStatus>, intervalMinutes: number): string {
  if (status.state === 'off') return 'Reminders off';
  if (status.state === 'active') return `Reminders on · every ${intervalMinutes} min`;
  const at = formatClockMinutes(status.resumesAt.getHours() * 60 + status.resumesAt.getMinutes());
  if (status.sameDay) return `Reminders paused until ${at}`;
  const day = status.resumesAt.toLocaleDateString([], { weekday: 'short' });
  return `Reminders paused until ${day} ${at}`;
}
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
    celebrationsToday,
    recordCelebration,
  } = useTraining();
  const router = useRouter();

  // Re-render each 30s so the reminder pill switches between on and paused on time.
  const [clock, setClock] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setClock(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);
  const reminderStatus = getReminderStatus(reminders, clock);

  const [reduceMotion, setReduceMotion] = useState(false);
  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((value) => {
      if (active) setReduceMotion(value);
    });
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);

  const rootRef = useRef<View>(null);
  const tileRefs = useRef(new Map<string, View>());
  const [burst, setBurst] = useState<{ key: number; x: number; y: number; color: string } | null>(
    null,
  );
  const [bigCelebration, setBigCelebration] = useState(false);
  const [flashText, setFlashText] = useState('Logged');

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
  const visibleMovements = sortedMovements.filter((movement) => !movement.hidden);
  const compactTiles = visibleMovements.length > 6;

  const todayMidnight = getLocalMidnight();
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
  // Yesterday's reps (exactly the previous calendar day) and whether any history exists.
  const yesterdayStart = addDays(todayMidnight, -1).getTime();
  const yesterdayRepsByMovement = new Map<string, number>();
  const hasHistory = new Set<string>();
  for (const set of sets) {
    const t = new Date(set.performedAt).getTime();
    if (t >= todayStart) continue;
    hasHistory.add(set.movementId);
    if (t >= yesterdayStart) {
      yesterdayRepsByMovement.set(
        set.movementId,
        (yesterdayRepsByMovement.get(set.movementId) ?? 0) + set.reps,
      );
    }
  }
  const progressOf = (id: string, extraToday = 0): Progress =>
    progressFor(
      (todayRepsByMovement.get(id) ?? 0) + extraToday,
      yesterdayRepsByMovement.get(id) ?? 0,
      hasHistory.has(id),
    );
  const selectedProgress = selected ? progressOf(selected.id) : null;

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

    // Progress before this set, for the celebrations (live logs only).
    const before = progressOf(selected.id);
    const after = progressOf(selected.id, reps);
    const becameDone = !before.done && after.done;
    const counted = visibleMovements;
    const allDoneAfter =
      counted.length >= 2 &&
      counted.some((movement) => movement.id === selected.id) &&
      counted.every((movement) =>
        movement.id === selected.id ? after.done : progressOf(movement.id).done,
      );
    const celebrateAll = becameDone && allDoneAfter && !celebrationsToday.all;
    const celebrateOne =
      becameDone && !celebrateAll && !celebrationsToday.movementIds.includes(selected.id);

    setIsLogging(true);
    try {
      const logged = await logSet({
        movementId: selected.id,
        reps,
        rir,
        ...(load ? { load } : {}),
      });
      const celebrating = celebrateAll || celebrateOne;
      if (Platform.OS !== 'web') {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        if (celebrating) {
          setTimeout(() => {
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          }, 150);
        }
      }
      if (celebrating) {
        void recordCelebration({ movementId: selected.id, all: celebrateAll }).catch(
          (cause: unknown) => console.warn('Could not save celebration', cause),
        );
      }
      if (celebrateAll) setBigCelebration(true);
      if (celebrateOne && !reduceMotion) {
        const color = PATTERN_COLORS[selected.pattern];
        const tile = tileRefs.current.get(selected.id);
        const root = rootRef.current;
        if (tile && root) {
          root.measureInWindow((rootX, rootY) => {
            tile.measureInWindow((x, y, width, height) => {
              setBurst({ key: Date.now(), x: x - rootX + width / 2, y: y - rootY + height / 2, color });
            });
          });
        }
      }
      setFlashText(celebrating ? CELEBRATION_TEXT[after.mode] : 'Logged');
      setLastLoggedId(logged.id);
      setFlashColor(PATTERN_COLORS[selected.pattern]);
      setMovementId(null);
      setReps(10);
      setRepsText('10');
      resetLoad();
      flash.stopAnimation();
      flash.setValue(1);
      if (celebrating) {
        Animated.sequence([
          Animated.delay(1500),
          Animated.timing(flash, { toValue: 0, duration: 500, useNativeDriver: true }),
        ]).start();
      } else {
        Animated.timing(flash, {
          toValue: 0,
          duration: 900,
          useNativeDriver: true,
        }).start();
      }
    } catch (cause) {
      Alert.alert('Could not log set', cause instanceof Error ? cause.message : 'Unknown error');
    } finally {
      setIsLogging(false);
    }
  };

  useEffect(() => {
    if (!burst) return;
    const timer = setTimeout(() => setBurst(null), 1600);
    return () => clearTimeout(timer);
  }, [burst]);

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
      ref={rootRef}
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
          testID="reminder-pill"
          accessibilityRole="button"
          accessibilityHint="Opens reminder settings"
          onPress={() => router.navigate({ pathname: '/settings', params: { section: 'reminders' } })}
          hitSlop={6}
          style={({ pressed }) => [
            styles.reminderPill,
            {
              backgroundColor: reminderStatus.state === 'active' ? colors.foreground : colors.secondary,
              opacity: pressed ? 0.7 : 1,
            },
          ]}
        >
          <Feather
            name={reminderStatus.state === 'off' ? 'bell-off' : 'bell'}
            size={13}
            color={reminderStatus.state === 'active' ? colors.background : colors.mutedForeground}
          />
          <Text
            style={[
              styles.reminderPillText,
              { color: reminderStatus.state === 'active' ? colors.background : colors.mutedForeground },
            ]}
          >
            {reminderPillText(reminderStatus, reminders.intervalMinutes)}
          </Text>
          <Feather
            name="chevron-right"
            size={13}
            color={reminderStatus.state === 'active' ? colors.background : colors.mutedForeground}
          />
        </Pressable>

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
            {selected && selectedProgress && (
              <View style={styles.headerStats}>
                <Text style={[styles.headerTotal, { color: colors.foreground }]}>
                  {selectedProgress.today}{' '}
                  <Text style={[styles.headerUnit, { color: colors.mutedForeground }]}>
                    reps today
                    {!selectedProgress.done ? (headerProgressText(selectedProgress) ?? '') : ''}
                  </Text>
                </Text>
                {selectedProgress.done && (
                  <View style={styles.beatRow}>
                    <Text style={[styles.headerUnit, { color: colors.mutedForeground }]}>·</Text>
                    <Feather name="check-circle" size={15} color={patternColor} />
                    <Text style={[styles.headerUnit, { color: patternColor }]}>
                      {headerProgressText(selectedProgress)}
                    </Text>
                  </View>
                )}
              </View>
            )}
          </View>
          <Animated.View style={{ opacity: flash, position: 'absolute', right: 0, bottom: 8 }}>
            <Text style={[styles.loggedFlash, { color: flashColor }]}>{flashText}</Text>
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
            {visibleMovements.map((movement) => {
              const active = movement.id === movementId;
              const color = PATTERN_COLORS[movement.pattern];
              const progress = progressOf(movement.id);
              const subtitle = tileProgressText(progress);
              return (
                <Pressable
                  key={movement.id}
                  ref={(node) => {
                    if (node) tileRefs.current.set(movement.id, node);
                    else tileRefs.current.delete(movement.id);
                  }}
                  onPress={() => selectMovement(movement)}
                  style={({ pressed }) => [
                    styles.movementTile,
                    compactTiles && styles.compactMovementTile,
                    {
                      backgroundColor: progress.done ? colors.card : color,
                      borderColor: active ? colors.foreground : color,
                      borderWidth: active ? 3 : progress.done ? 2 : 1,
                      opacity: pressed ? 0.78 : active || progress.done ? 1 : 0.84,
                    },
                  ]}
                >
                  {progress.done ? (
                    <View style={styles.doneNameRow}>
                      <Feather name="check-circle" size={14} color={color} />
                      <Text
                        style={[styles.movementName, styles.movementNameWithToday, styles.doneName, { color }]}
                        numberOfLines={1}
                      >
                        {movement.name}
                      </Text>
                    </View>
                  ) : (
                    <Text
                      style={[styles.movementName, styles.movementNameWithToday]}
                      numberOfLines={1}
                    >
                      {movement.name}
                    </Text>
                  )}
                  <Text
                    style={[styles.movementToday, progress.done && { color }]}
                    numberOfLines={1}
                  >
                    {subtitle}
                  </Text>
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

      {burst && (
        <MovementConfetti key={burst.key} x={burst.x} y={burst.y} color={burst.color} />
      )}
      <AllMovementsCelebration
        visible={bigCelebration}
        reduceMotion={reduceMotion}
        onDone={() => setBigCelebration(false)}
      />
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
  beatRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  doneNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    maxWidth: '100%',
  },
  doneName: { flexShrink: 1 },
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