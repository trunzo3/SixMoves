import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  AppState,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { Feather, Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { PATTERN_COLORS, PATTERN_LABELS, PATTERNS, type Pattern } from '@/constants/patterns';
import { logColors } from '@/constants/colors';
import { useColors } from '@/hooks/useColors';
import { useTraining } from '@/lib/store';
import {
  createProgressLookup,
  daySets,
  setCountLabel,
  tileState,
  type Reward,
} from '@/lib/progress';
import { formatClockMinutes, getReminderStatus } from '@/lib/reminders';
import { AllMovementsCelebration, MovementConfetti } from '@/components/Celebration';
import { SetRow } from '@/components/SetRow';
import { LogSheet } from '@/components/LogSheet';

function reminderText(status: ReturnType<typeof getReminderStatus>, minutes: number) {
  if (status.state === 'off') return 'Off';
  if (status.state === 'active') return `${minutes} min`;
  const time = formatClockMinutes(status.resumesAt.getHours() * 60 + status.resumesAt.getMinutes());
  const day = status.sameDay
    ? ''
    : status.resumesAt.toLocaleDateString('en-US', { weekday: 'short' }) + ' ';
  return `Paused until\n${day}${time}`;
}

const messages = {
  first: 'First time!',
  return: 'Welcome back!',
  target: 'Goal reached!',
  improved: 'Beat last time!',
};
const fit = { numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: 0.7 } as const;
type Notice = { pattern: Pattern; event: Reward; id: string };

export default function LogScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const small = height < 750;
  const narrow = width < 370;
  const { ready, error, movements, sets, logSet, reminders } = useTraining();
  const router = useRouter();
  const [selected, select] = useState<Pattern | null>(null);
  const rewardTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [lastId, setLastId] = useState<string>();
  const [now, setNow] = useState(() => new Date());
  const [reduced, setReduced] = useState(true);
  const [queue, setQueue] = useState<Notice[]>([]);
  const notice = queue[0];
  const dismiss = useCallback(() => setQueue((q) => q.slice(1)), []);
  const root = useRef<View>(null);
  const tiles = useRef(new Map<Pattern, View>());
  const [burst, setBurst] = useState<{ x: number; y: number; id: string }>();
  const lookup = useMemo(() => createProgressLookup(movements, sets), [movements, sets]);
  const byId = useMemo(() => new Map(movements.map((m) => [m.id, m])), [movements]);
  const today = useMemo(() => daySets(sets, now), [sets, now]);
  useEffect(() => {
    const tick = () => setNow(new Date());
    const timer = setInterval(tick, 15000);
    const app = AppState.addEventListener('change', tick);
    const motion = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduced);
    return () => {
      clearInterval(timer);
      app.remove();
      motion.remove();
      clearTimeout(rewardTimer.current);
    };
  }, []);
  useEffect(() => {
    if (!notice || notice.event === 'all') return;
    const timer = setTimeout(dismiss, 1800);
    const tile = tiles.current.get(notice.pattern);
    if (tile && !reduced)
      root.current?.measureInWindow((left, top) => {
        tile.measureInWindow((x, y, w, h) =>
          setBurst({ id: notice.id, x: x - left + w / 2, y: y - top + h / 2 }),
        );
      });
    return () => clearTimeout(timer);
  }, [notice, dismiss, reduced]);

  function choose(pattern: Pattern) {
    // Before history loads, the sheet would prefill 1 instead of the last set's count.
    if (!ready) return;
    setNow(new Date());
    select(pattern);
    if (Platform.OS !== 'web') void Haptics.selectionAsync();
  }
  async function save(pattern: Pattern, reps: number, note: string) {
    const { entry, rewards } = await logSet(pattern, reps, note);
    setNow(new Date());
    setLastId(entry.id);
    return () => {
      select(null);
      // iOS cannot present the all-six Modal while the sheet's Modal is still closing.
      rewardTimer.current = setTimeout(
        () => {
          setQueue((q) => [
            ...q,
            ...rewards.map((event) => ({ pattern, event, id: entry.id + event })),
          ]);
          if (Platform.OS !== 'web') {
            const success = () =>
              void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            success();
            if (rewards.length) setTimeout(success, 150);
          }
        },
        Platform.OS === 'ios' ? 350 : 0,
      );
    };
  }
  const latestReps = (pattern: Pattern) =>
    sets.reduce<(typeof sets)[number] | undefined>(
      (last, set) =>
        byId.get(set.movementId)?.pattern === pattern &&
        (!last || set.performedAt >= last.performedAt)
          ? set
          : last,
      undefined,
    )?.reps ?? 1;
  if (error)
    return (
      <Text style={{ padding: 50, color: colors.foreground }}>
        Storage unavailable: {error.message}
      </Text>
    );
  const fg = { color: colors.foreground },
    muted = { color: colors.mutedForeground };
  const border = { borderColor: colors.outline };
  const size = width < 345 ? 14 : narrow ? 15 : width < 390 ? 16 : 17;
  const reminder = getReminderStatus(reminders, now);
  const paused = reminder.state !== 'off' && reminder.state !== 'active';
  return (
    <View
      ref={root}
      style={{
        flex: 1,
        backgroundColor: colors.background,
        paddingTop: Platform.OS === 'web' ? 67 : insets.top,
      }}
    >
      <ScrollView
        contentContainerStyle={{
          paddingHorizontal: narrow ? 10 : 15,
          paddingTop: small ? 4 : 10,
          paddingBottom: 18,
        }}
      >
        <View style={[s.row, { marginBottom: small ? 12 : 18 }]}>
          <Text
            accessibilityRole="header"
            maxFontSizeMultiplier={1.2}
            style={[s.wordmark, fg, { fontSize: narrow ? 28 : 33 }]}
          >
            SixMoves
          </Text>
          <Pressable
            testID="reminder-pill"
            accessibilityRole="button"
            accessibilityLabel={`Reminders ${reminderText(reminder, reminders.intervalMinutes).replace('\n', ' ')}`}
            accessibilityHint="Open reminder settings"
            hitSlop={5}
            onPress={() =>
              router.navigate({ pathname: '/settings', params: { section: 'reminders' } })
            }
            style={[s.bell, border]}
          >
            <Feather
              name={reminder.state === 'off' ? 'bell-off' : 'bell'}
              color={colors.foreground}
              size={20}
            />
            <Text
              numberOfLines={paused ? 2 : 1}
              adjustsFontSizeToFit
              minimumFontScale={0.7}
              maxFontSizeMultiplier={1.3}
              style={[s.bold, fg, { flexShrink: 1, fontSize: paused ? 13 : size }]}
            >
              {reminderText(reminder, reminders.intervalMinutes)}
            </Text>
          </Pressable>
        </View>
        <View style={{ gap: small ? 8 : 12 }}>
          {[0, 2, 4].map((start) => (
            <View key={start} style={s.row}>
              {PATTERNS.slice(start, start + 2).map((pattern) => {
                const state = tileState(lookup(pattern, now));
                const checked = state !== 'zero';
                const matched = state === 'matched';
                const active = pattern === selected;
                const color = PATTERN_COLORS[pattern];
                const label = PATTERN_LABELS[pattern];
                return (
                  <Pressable
                    key={pattern}
                    ref={(el) => {
                      if (el) tiles.current.set(pattern, el);
                      else tiles.current.delete(pattern);
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={`${label}${checked ? ', checked today' : ''}`}
                    onPress={() => choose(pattern)}
                    testID={`tile-${pattern}`}
                    style={({ pressed }) => [
                      s.tile,
                      {
                        height: small ? 46 : 55,
                        gap: narrow ? 5 : 8,
                        // Less padding when selected, so the thicker border doesn't resize it.
                        paddingHorizontal: (narrow ? 6 : 9) - (active ? 2 : 0),
                        backgroundColor: matched
                          ? color + (colors.isDark ? '3b' : '24')
                          : colors.card,
                        borderColor: active ? colors.foreground : colors.outline,
                        borderStyle: checked || active ? 'solid' : 'dotted',
                        borderWidth: active ? 3 : 1,
                        opacity: pressed ? 0.7 : 1,
                      },
                    ]}
                  >
                    <View
                      style={[
                        s.circle,
                        {
                          width: narrow ? 19 : 23,
                          height: narrow ? 19 : 23,
                          borderColor: color,
                          backgroundColor: matched ? color : 'transparent',
                        },
                      ]}
                    >
                      {checked && (
                        <Ionicons
                          name="checkmark-sharp"
                          size={matched ? (narrow ? 16 : 19) : narrow ? 12 : 15}
                          color={matched ? logColors.check : color}
                        />
                      )}
                    </View>
                    <Text
                      {...fit}
                      style={[s.bold, fg, { fontSize: size, flexShrink: 1, letterSpacing: -0.55 }]}
                    >
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ))}
        </View>
        {/* Always laid out: the sheet covers it while a movement is selected, so nothing shifts. */}
        <View style={[s.prompt, border]}>
          <Feather name="arrow-up" size={22} color={colors.foreground} />
          <Text style={[s.bold, fg, { fontSize: size - 1, textAlign: 'center' }]}>
            Tap a movement to log a set
          </Text>
        </View>
        <View style={[s.row, { marginTop: 16, marginBottom: 9 }]}>
          <Text style={[s.heading, fg]}>TODAY</Text>
          <Text style={[s.bold, muted, { fontSize: 16 }]}>{setCountLabel(today.length)}</Text>
        </View>
        <View style={{ gap: 6 }}>
          {today.map((set) => (
            <SetRow
              key={set.id}
              set={set}
              movement={byId.get(set.movementId)}
              highlight={set.id === lastId}
            />
          ))}
          {!today.length && <Text style={[s.empty, muted]}>No sets logged today.</Text>}
        </View>
      </ScrollView>
      {selected && (
        <LogSheet
          key={selected}
          pattern={selected}
          progress={lookup(selected, now)}
          initialReps={latestReps(selected)}
          ready={ready}
          reduceMotion={reduced}
          onSave={(reps, note) => save(selected, reps, note)}
          onClose={() => select(null)}
        />
      )}
      {burst && burst.id === notice?.id && !reduced && (
        <MovementConfetti
          key={burst.id}
          x={burst.x}
          y={burst.y}
          color={PATTERN_COLORS[notice.pattern]}
        />
      )}
      {notice && notice.event !== 'all' && (
        <View style={[s.toast, { backgroundColor: colors.card, borderColor: colors.outline }]}>
          <Text accessibilityLiveRegion="polite" style={[s.bold, { color: colors.reward }]}>
            {PATTERN_LABELS[notice.pattern]} ·{' '}
            {notice.event === 'improved' && lookup(notice.pattern, now).mode === 'consecutive'
              ? 'Beat yesterday!'
              : messages[notice.event]}
          </Text>
        </View>
      )}
      <AllMovementsCelebration
        visible={notice?.event === 'all'}
        reduceMotion={reduced}
        onDone={dismiss}
      />
    </View>
  );
}
const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  toast: {
    position: 'absolute',
    alignSelf: 'center',
    bottom: 8,
    borderRadius: 14,
    borderWidth: 1,
    padding: 10,
    pointerEvents: 'none',
  },
  heading: { fontFamily: 'Inter_700Bold', fontSize: 21, letterSpacing: -0.45 },
  wordmark: { fontFamily: 'Inter_700Bold', letterSpacing: -1.1 },
  bold: { fontFamily: 'Inter_700Bold' },
  bell: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    borderWidth: 1,
    borderRadius: 24,
    paddingHorizontal: 16,
    minHeight: 40,
    flexShrink: 1,
  },
  tile: { flex: 1, flexDirection: 'row', alignItems: 'center', borderRadius: 10 },
  circle: { borderRadius: 20, borderWidth: 3, alignItems: 'center', justifyContent: 'center' },
  prompt: {
    minHeight: 78,
    marginTop: 18,
    padding: 10,
    borderWidth: 1,
    borderStyle: 'dotted',
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  empty: {
    fontFamily: 'Inter_500Medium',
    fontSize: 17,
    textAlign: 'center',
    marginTop: 36,
  },
});
