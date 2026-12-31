import React, { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  Keyboard,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { logColors } from '@/constants/colors';
import { EXAMPLES, PATTERN_LABELS, type Pattern } from '@/constants/patterns';
import { useColors } from '@/hooks/useColors';
import { guidance, todayLabel, type Progress } from '@/lib/progress';

interface Props {
  pattern: Pattern;
  progress: Progress;
  initialReps: number;
  ready: boolean;
  reduceMotion: boolean;
  /** Persists the set, then returns what to run once the sheet has slid away. */
  onSave: (reps: number, note: string) => Promise<() => void>;
  onClose: () => void;
}

/** Height of the on-screen keyboard, so the sheet can stay above it. */
function useKeyboardHeight() {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const ios = Platform.OS === 'ios';
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (event) =>
      setHeight(event.endCoordinates.height),
    );
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () =>
      setHeight(0),
    );
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return height;
}

/** Mounted only while open, so closing it always discards the draft. */
export function LogSheet({
  pattern,
  progress,
  initialReps,
  ready,
  reduceMotion,
  onSave,
  onClose,
}: Props) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const narrow = width < 370;
  const keyboard = useKeyboardHeight();
  const [text, setText] = useState(String(initialReps));
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const lock = useRef(false);
  const reps = Number(text);
  const disabled = !ready || saving || reps < 1;
  const label = `Log ${reps} ${reps === 1 ? 'rep' : 'reps'}`;

  const offset = useRef(new Animated.Value(reduceMotion ? 0 : height)).current;
  useEffect(() => {
    Animated.timing(offset, {
      toValue: 0,
      duration: reduceMotion ? 0 : 220,
      useNativeDriver: Platform.OS !== 'web',
    }).start();
  }, [offset, reduceMotion]);

  function slideAway(then: () => void) {
    Keyboard.dismiss();
    Animated.timing(offset, {
      toValue: height,
      duration: reduceMotion ? 0 : 180,
      useNativeDriver: Platform.OS !== 'web',
    }).start(() => then());
  }
  const cancel = () => {
    if (!lock.current) slideAway(onClose);
  };

  // Swipe down. When the content has to scroll, only the header drags the sheet.
  const [viewport, setViewport] = useState(0);
  const [content, setContent] = useState(0);
  const scrollable = content > viewport + 1;
  const latestCancel = useRef(cancel);
  latestCancel.current = cancel;
  const drag = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => g.dy > 8 && g.dy > Math.abs(g.dx),
      onPanResponderMove: (_, g) => offset.setValue(Math.max(0, g.dy)),
      onPanResponderRelease: (_, g) => {
        if (g.dy > 80 || g.vy > 0.8) latestCancel.current();
        else
          Animated.spring(offset, { toValue: 0, useNativeDriver: Platform.OS !== 'web' }).start();
      },
      onPanResponderTerminate: () => offset.setValue(0),
    }),
  ).current;

  async function save() {
    if (disabled || lock.current) return;
    lock.current = true;
    setSaving(true);
    try {
      slideAway(await onSave(reps, note));
    } catch (cause) {
      // Keep the sheet and the draft so nothing typed is lost.
      lock.current = false;
      setSaving(false);
      Alert.alert('Could not log set', String(cause));
    }
  }

  const fg = { color: colors.foreground };
  const muted = { color: colors.mutedForeground };
  const step = [s.step, { backgroundColor: colors.secondary }];
  const size = narrow ? 15 : 17;
  const topInset = Platform.OS === 'web' ? 20 : insets.top;
  const bottom = keyboard ? 10 : Math.max(insets.bottom, 16);
  const counterSize = text.length > 3 ? 40 : 52;

  return (
    <Modal transparent visible animationType="none" onRequestClose={cancel}>
      <View style={[s.root, { paddingBottom: keyboard }]}>
        <Pressable accessible={false} onPress={cancel} style={[StyleSheet.absoluteFill, s.scrim]} />
        <Animated.View
          accessibilityViewIsModal
          onAccessibilityEscape={cancel}
          style={[
            s.sheet,
            {
              backgroundColor: colors.card,
              maxHeight: height - topInset - keyboard,
              paddingBottom: bottom,
              transform: [{ translateY: offset }],
            },
          ]}
        >
          <View {...drag.panHandlers} style={s.handle}>
            <View style={[s.grabber, { backgroundColor: colors.outline }]} />
            <View style={s.row}>
              <Text accessibilityRole="header" style={[s.title, fg]}>
                {PATTERN_LABELS[pattern]}
              </Text>
              <Pressable accessibilityRole="button" onPress={cancel} style={s.cancel}>
                <Text style={[s.semi, muted, { fontSize: 17 }]}>Cancel</Text>
              </Pressable>
            </View>
          </View>
          <ScrollView
            style={{ flexGrow: 0, flexShrink: 1 }}
            scrollEnabled={scrollable}
            bounces={false}
            keyboardShouldPersistTaps="handled"
            onLayout={(event) => setViewport(event.nativeEvent.layout.height)}
            onContentSizeChange={(_, h) => setContent(h)}
          >
            <View {...(scrollable ? {} : drag.panHandlers)}>
              <View style={s.row}>
                <Text
                  accessibilityHint={guidance(progress)}
                  style={[s.bold, fg, s.summary, { fontSize: size }]}
                >
                  {todayLabel(progress)}
                </Text>
                {progress.lastDay && (
                  <Text style={[s.semi, muted, s.previous, { fontSize: size - 1 }]}>
                    {progress.lastReps} on{' '}
                    {progress.lastDay.toLocaleDateString('en-US', {
                      month: 'short',
                      day: 'numeric',
                    })}
                  </Text>
                )}
              </View>
              <View style={[s.row, s.stepper, { paddingHorizontal: narrow ? '5%' : '10%' }]}>
                <Pressable
                  accessibilityLabel="Decrease reps"
                  accessibilityRole="button"
                  style={step}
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
                        width: Math.max(36, counterSize * 0.66 * text.length + 4),
                      },
                    ]}
                  />
                  <Text style={[s.bold, muted, { fontSize: 22 }]}>
                    {reps === 1 ? 'rep' : 'reps'}
                  </Text>
                </View>
                <Pressable
                  accessibilityLabel="Increase reps"
                  accessibilityRole="button"
                  style={step}
                  onPress={() => setText(String(Math.min(9999, reps + 1)))}
                  onLongPress={() => setText(String(Math.min(9999, reps + 5)))}
                >
                  <Feather name="plus" size={24} color={colors.foreground} />
                </Pressable>
              </View>
              <Text style={[s.bold, muted, s.label]}>Note (optional)</Text>
              <TextInput
                accessibilityLabel="Note, optional"
                value={note}
                onChangeText={setNote}
                returnKeyType="done"
                style={[s.note, fg, { borderColor: colors.outline }]}
              />
              <Text style={[s.bold, muted, s.label]}>Examples</Text>
              <View style={{ gap: 8 }}>
                {[0, 3].map((start) => (
                  <View key={start} style={s.examples}>
                    {EXAMPLES[pattern].slice(start, start + 3).map((example) => (
                      <Pressable
                        key={example}
                        accessibilityRole="button"
                        accessibilityHint="Fills the note"
                        hitSlop={{ top: 4, bottom: 4 }}
                        onPress={() => setNote(example)}
                        style={({ pressed }) => [
                          s.chip,
                          { backgroundColor: colors.secondary, opacity: pressed ? 0.6 : 1 },
                        ]}
                      >
                        <Text style={[s.bold, fg, s.chipText, narrow && { fontSize: 12 }]}>
                          {example}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                ))}
              </View>
            </View>
          </ScrollView>
          <Pressable
            testID="log-set"
            accessibilityRole="button"
            accessibilityState={{ disabled }}
            disabled={disabled}
            onPress={save}
            style={({ pressed }) => [s.log, { opacity: disabled ? 0.5 : pressed ? 0.75 : 1 }]}
          >
            <Text maxFontSizeMultiplier={1.4} style={[s.bold, s.logText]}>
              {label}
            </Text>
          </Pressable>
        </Animated.View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  scrim: { backgroundColor: 'rgba(0,0,0,0.2)' },
  sheet: { borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: 16 },
  handle: { paddingTop: 8, paddingBottom: 4 },
  grabber: { alignSelf: 'center', width: 54, height: 5, borderRadius: 3, opacity: 0.6 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  title: { flexShrink: 1, fontFamily: 'Inter_700Bold', fontSize: 30, letterSpacing: -0.8 },
  cancel: { minHeight: 48, minWidth: 56, alignItems: 'flex-end', justifyContent: 'center' },
  bold: { fontFamily: 'Inter_700Bold' },
  semi: { fontFamily: 'Inter_600SemiBold' },
  summary: { flexShrink: 1, letterSpacing: -0.4 },
  previous: { flexShrink: 1, textAlign: 'right', letterSpacing: -0.3 },
  stepper: { marginTop: 10 },
  step: { width: 46, height: 46, borderRadius: 23, justifyContent: 'center', alignItems: 'center' },
  counter: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  input: { textAlign: 'center', padding: 0, minHeight: 66, letterSpacing: -1 },
  label: { fontSize: 15, marginTop: 10, marginBottom: 8 },
  note: {
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 9,
    paddingHorizontal: 12,
    fontSize: 16,
    fontFamily: 'Inter_500Medium',
  },
  examples: { flexDirection: 'row', alignItems: 'stretch', gap: 8 },
  chip: {
    flex: 1,
    minHeight: 36,
    borderRadius: 9,
    paddingHorizontal: 4,
    paddingVertical: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipText: { fontSize: 13, textAlign: 'center' },
  log: {
    marginTop: 18,
    minHeight: 56,
    borderRadius: 14,
    backgroundColor: logColors.yellow,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logText: { fontSize: 25, color: logColors.ink },
});
