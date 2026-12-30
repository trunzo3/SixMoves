import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Alert,
  AppState,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { Feather, Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import {
  EXAMPLES,
  PATTERN_COLORS,
  PATTERN_LABELS,
  PATTERNS,
  type Pattern,
} from '@/constants/patterns';
import { logColors } from '@/constants/colors';
import { useColors } from '@/hooks/useColors';
import { useTraining } from '@/lib/store';
import {
  createProgressLookup,
  daySets,
  guidance,
  setCountLabel,
  tileState,
  type Reward,
} from '@/lib/progress';
import { formatClockMinutes, getReminderStatus } from '@/lib/reminders';
import { AllMovementsCelebration, MovementConfetti } from '@/components/Celebration';
import { SetRow } from '@/components/SetRow';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';

function reminderText(status: ReturnType<typeof getReminderStatus>, minutes: number) {
  if (status.state === 'off') return 'Reminders off';
  if (status.state === 'active') return `Every ${minutes} min`;
  const time = formatClockMinutes(status.resumesAt.getHours() * 60 + status.resumesAt.getMinutes());
  const day = status.sameDay
    ? ''
    : status.resumesAt.toLocaleDateString('en-US', { weekday: 'short' }) + ' ';
  return `Paused until ${day}${time}`;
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
  const [text, setText] = useState('1');
  const [examples, showExamples] = useState(false);
  const [saving, setSaving] = useState(false);
  const lock = useRef(false);
  const [lastId, setLastId] = useState<string>();
  const [now, setNow] = useState(() => new Date());
  const [reduced, setReduced] = useState(true);
  const [queue, setQueue] = useState<Notice[]>([]);
  const notice = queue[0];
  const dismiss = useCallback(() => setQueue((q) => q.slice(1)), []);
  const root = useRef<View>(null);
  const tiles = useRef(new Map<Pattern, View>());
  const [burst, setBurst] = useState<{ x: number; y: number; id: string }>();
  const reps = Number(text);
  const disabled = !ready || saving || !selected || reps < 1;
  const lookup = useMemo(() => createProgressLookup(movements, sets), [movements, sets]);
  const byId = useMemo(() => new Map(movements.map((m) => [m.id, m])), [movements]);
  const today = useMemo(() => daySets(sets, now), [sets, now]);
  const progress = selected && lookup(selected, now);
  const flash =
    notice && notice.event !== 'all' && notice.pattern === selected
      ? notice.event === 'improved' && progress && progress.mode === 'consecutive'
        ? 'Beat yesterday!'
        : messages[notice.event]
      : null;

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
    Keyboard.dismiss();
    select(selected === pattern ? null : pattern);
    const latest = sets.reduce<(typeof sets)[number] | undefined>(
      (last, set) =>
        byId.get(set.movementId)?.pattern === pattern &&
        (!last || set.performedAt >= last.performedAt)
          ? set
          : last,
      undefined,
    );
    setText(String(latest?.reps ?? 1));
    if (Platform.OS !== 'web') void Haptics.selectionAsync();
  }
  async function save() {
    if (!selected || disabled || lock.current) return;
    lock.current = true;
    setSaving(true);
    Keyboard.dismiss();
    try {
      const { entry, rewards } = await logSet(selected, reps);
      setNow(new Date());
      setLastId(entry.id);
      setQueue((q) => [
        ...q,
        ...rewards.map((event) => ({ pattern: selected, event, id: entry.id + event })),
      ]);
      if (Platform.OS !== 'web') {
        const success = () =>
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        success();
        if (rewards.length) setTimeout(success, 150);
      }
    } catch (cause) {
      Alert.alert('Could not log set', String(cause));
    } finally {
      lock.current = false;
      setSaving(false);
    }
  }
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
  const slot = small ? 184 : 212;
  const counterSize = Math.min(
    64,
    width * 0.155,
    text.length >= 4 ? (narrow ? 32 : 40) : text.length === 3 ? (narrow ? 40 : 52) : 64,
  );
  const summarySize = narrow ? 15 : width < 390 ? 18 : 19;
  return (
    <View
      ref={root}
      style={{
        flex: 1,
        backgroundColor: colors.background,
        paddingTop: Platform.OS === 'web' ? 67 : insets.top,
      }}
    >
      <KeyboardAwareScrollViewCompat
        bottomOffset={105}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingHorizontal: narrow ? 10 : 15,
          paddingTop: small ? 4 : 10,
          paddingBottom: 18,
        }}
      >
        <View style={[s.row, { marginBottom: small ? 10 : 15 }]}>
          <Text style={[s.heading, fg, { fontSize: narrow ? 18 : 21 }]}>MOVEMENT</Text>
          <Pressable
            testID="reminder-pill"
            accessibilityRole="button"
            accessibilityHint="Open reminder settings"
            hitSlop={5}
            onPress={() =>
              router.navigate({ pathname: '/settings', params: { section: 'reminders' } })
            }
            style={[s.bell, border]}
          >
            <Feather name="bell" color={colors.foreground} size={20} />
            <Text {...fit} style={[s.bold, fg, { flexShrink: 1, fontSize: size }]}>
              {reminderText(getReminderStatus(reminders, now), reminders.intervalMinutes)}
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
                    style={({ pressed }) => [
                      s.tile,
                      {
                        height: small ? 46 : 55,
                        gap: narrow ? 5 : 8,
                        // One point less when selected, so the thicker border doesn't resize it.
                        paddingHorizontal: (narrow ? 6 : 9) - (active ? 1 : 0),
                        backgroundColor: matched
                          ? color + (colors.isDark ? '3b' : '24')
                          : colors.card,
                        borderColor: active ? colors.foreground : colors.outline,
                        borderStyle: checked || active ? 'solid' : 'dotted',
                        borderWidth: active ? 2 : 1,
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
        <View style={{ height: slot, marginTop: small ? 10 : 16, justifyContent: 'space-between' }}>
          {selected && progress ? (
            <>
              <View style={[s.row, { marginTop: small ? 14 : 17 }]}>
                <Text
                  {...fit}
                  accessibilityHint={guidance(progress)}
                  style={[s.bold, fg, s.summary, { fontSize: summarySize }]}
                >
                  {progress.today} of {progress.target} reps today
                </Text>
                {progress.lastDay && (
                  <Text {...fit} style={[s.previous, muted, { fontSize: summarySize - 1 }]}>
                    {progress.lastReps} on{' '}
                    {progress.lastDay.toLocaleDateString('en-US', {
                      month: 'short',
                      day: 'numeric',
                    })}
                  </Text>
                )}
                {flash && (
                  <Text
                    accessibilityLiveRegion="polite"
                    style={[s.bold, s.flash, { color: colors.reward }]}
                  >
                    {flash}
                  </Text>
                )}
              </View>
              <View style={[s.row, { paddingHorizontal: narrow ? '6%' : '9.5%' }]}>
                <Pressable
                  accessibilityLabel="Decrease reps"
                  accessibilityRole="button"
                  style={[s.step, { backgroundColor: colors.secondary }]}
                  onPress={() => setText(String(Math.max(1, reps - 1)))}
                  onLongPress={() => setText(String(Math.max(1, reps - 5)))}
                >
                  <Feather name="minus" size={24} color={colors.foreground} />
                </Pressable>
                <View style={s.counter}>
                  <TextInput
                    accessibilityLabel="Reps this set"
                    value={text}
                    keyboardType="number-pad"
                    maxLength={4}
                    maxFontSizeMultiplier={1.05}
                    selectTextOnFocus
                    onChangeText={(value) => setText(value.replace(/\D/g, ''))}
                    style={[
                      s.bold,
                      fg,
                      s.input,
                      {
                        fontSize: counterSize,
                        width: Math.max(44, counterSize * 0.68 * text.length + 6),
                        height: small ? 70 : 80,
                      },
                    ]}
                  />
                  <Text style={[s.bold, muted, { fontSize: narrow ? 20 : 24 }]}>reps</Text>
                </View>
                <Pressable
                  accessibilityLabel="Increase reps"
                  accessibilityRole="button"
                  style={[s.step, { backgroundColor: colors.secondary }]}
                  onPress={() => setText(String(Math.min(9999, reps + 1)))}
                  onLongPress={() => setText(String(Math.min(9999, reps + 5)))}
                >
                  <Feather name="plus" size={24} color={colors.foreground} />
                </Pressable>
              </View>
              <View style={[s.row, { gap: narrow ? 8 : 12 }]}>
                <Pressable
                  testID="examples"
                  accessibilityRole="button"
                  onPress={() => {
                    Keyboard.dismiss();
                    showExamples(true);
                  }}
                  style={s.examples}
                >
                  <Text style={[s.previous, muted, { fontSize: summarySize - 1 }]}>Examples</Text>
                  <Feather name="chevron-down" color={colors.mutedForeground} size={20} />
                </Pressable>
                <Pressable
                  testID="log-set"
                  accessibilityRole="button"
                  disabled={disabled}
                  onPress={save}
                  style={({ pressed }) => [s.log, { opacity: disabled ? 0.5 : pressed ? 0.75 : 1 }]}
                >
                  <Text style={[s.bold, { fontSize: narrow ? 22 : 25, color: logColors.ink }]}>
                    Log set
                  </Text>
                </Pressable>
              </View>
            </>
          ) : (
            <View style={[s.placeholder, border]}>
              <Feather name="arrow-up" size={23} color={colors.mutedForeground} />
              <Text style={[s.bold, muted, { fontSize: size }]}>Tap a movement to log a set</Text>
            </View>
          )}
        </View>
        <View style={[s.row, { marginTop: small ? 12 : 18, marginBottom: 9 }]}>
          <Text style={[s.heading, fg]}>TODAY</Text>
          <Text style={[s.bold, muted, { fontSize: 16 }]}>{setCountLabel(today.length)}</Text>
        </View>
        <View style={{ gap: 10 }}>
          {today.map((set) => (
            <SetRow
              key={set.id}
              set={set}
              movement={byId.get(set.movementId)}
              highlight={set.id === lastId}
            />
          ))}
          {!today.length && <Text style={[muted, { fontSize: 15 }]}>No sets logged today.</Text>}
        </View>
      </KeyboardAwareScrollViewCompat>
      <Modal
        transparent
        visible={examples}
        animationType="none"
        onRequestClose={() => showExamples(false)}
      >
        <Pressable style={s.scrim} onPress={() => showExamples(false)}>
          <View style={[s.sheet, { backgroundColor: colors.card }]}>
            <View style={s.row}>
              <Text style={[s.heading, fg]}>{selected && PATTERN_LABELS[selected]}</Text>
              <Feather name="x" size={24} color={colors.foreground} />
            </View>
            {selected &&
              EXAMPLES[selected].map((item) => (
                <Text key={item} style={[fg, { fontSize: 18, fontFamily: 'Inter_500Medium' }]}>
                  {item}
                </Text>
              ))}
          </View>
        </Pressable>
      </Modal>
      {burst && burst.id === notice?.id && !reduced && (
        <MovementConfetti
          key={burst.id}
          x={burst.x}
          y={burst.y}
          color={PATTERN_COLORS[notice.pattern]}
        />
      )}
      {notice && notice.event !== 'all' && notice.pattern !== selected && (
        <View style={[s.toast, { backgroundColor: colors.card, borderColor: colors.outline }]}>
          <Text accessibilityLiveRegion="polite" style={[s.bold, { color: colors.reward }]}>
            {PATTERN_LABELS[notice.pattern]} · {messages[notice.event]}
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
  bold: { fontFamily: 'Inter_700Bold' },
  bell: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    borderWidth: 1,
    borderRadius: 24,
    paddingHorizontal: 12,
    height: 36,
    flexShrink: 1,
  },
  tile: { flex: 1, flexDirection: 'row', alignItems: 'center', borderRadius: 10 },
  circle: { borderRadius: 20, borderWidth: 3, alignItems: 'center', justifyContent: 'center' },
  placeholder: {
    flex: 1,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 7,
  },
  summary: { flexShrink: 1, letterSpacing: -0.5 },
  previous: {
    fontFamily: 'Inter_600SemiBold',
    flexShrink: 1,
    letterSpacing: -0.4,
    textAlign: 'right',
  },
  flash: { position: 'absolute', top: '100%', width: '100%', textAlign: 'center', fontSize: 14 },
  counter: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  input: { flexShrink: 1, textAlign: 'center', padding: 0, letterSpacing: -1 },
  step: { width: 44, height: 44, borderRadius: 22, justifyContent: 'center', alignItems: 'center' },
  examples: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 4,
    height: 44,
  },
  log: {
    flex: 1,
    height: 44,
    backgroundColor: logColors.yellow,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 30 },
  sheet: { padding: 24, gap: 18, borderRadius: 20 },
});
