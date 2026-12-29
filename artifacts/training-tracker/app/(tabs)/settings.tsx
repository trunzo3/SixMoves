import React, { useCallback, useRef, useState } from 'react';
import {
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import { useColors } from '@/hooks/useColors';
import { useTraining } from '@/lib/store';
import { exportCsv } from '@/lib/csv';
import { REMINDER_INTERVALS, formatClockMinutes } from '@/lib/reminders';

const TIME_STEP = 15;
const LAST_CLOCK_MINUTE = 24 * 60 - TIME_STEP;

/** Earlier / later control for a time of day, in 15-minute steps (hold for an hour). */
function TimeStepper({
  label,
  testID,
  minutes,
  min,
  max,
  onChange,
}: {
  label: string;
  testID: string;
  minutes: number;
  min: number;
  max: number;
  onChange: (minutes: number) => void;
}) {
  const colors = useColors();
  const step = (delta: number) => {
    const next = Math.min(max, Math.max(min, minutes + delta));
    if (next !== minutes) onChange(next);
  };
  const canEarlier = minutes > min;
  const canLater = minutes < max;
  return (
    <View style={styles.stopRow}>
      <Text style={[styles.reminderLabel, { color: colors.foreground }]}>{label}</Text>
      <View style={styles.stopTimeRow}>
        <Pressable
          testID={`${testID}-earlier`}
          accessibilityRole="button"
          accessibilityLabel={`Earlier ${label.toLowerCase()} time`}
          disabled={!canEarlier}
          onPress={() => step(-TIME_STEP)}
          onLongPress={() => step(-60)}
          style={[styles.stopStepBtn, { backgroundColor: colors.secondary, opacity: canEarlier ? 1 : 0.4 }]}
        >
          <Feather name="minus" size={16} color={colors.foreground} />
        </Pressable>
        <Text testID={`${testID}-time`} style={[styles.stopTimeText, { color: colors.foreground }]}>
          {formatClockMinutes(minutes)}
        </Text>
        <Pressable
          testID={`${testID}-later`}
          accessibilityRole="button"
          accessibilityLabel={`Later ${label.toLowerCase()} time`}
          disabled={!canLater}
          onPress={() => step(TIME_STEP)}
          onLongPress={() => step(60)}
          style={[styles.stopStepBtn, { backgroundColor: colors.secondary, opacity: canLater ? 1 : 0.4 }]}
        >
          <Feather name="plus" size={16} color={colors.foreground} />
        </Pressable>
      </View>
    </View>
  );
}

export default function SettingsScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const {
    appearance,
    setAppearance,
    movements,
    sets,
    reminders,
    reminderPermissionDenied,
    setRemindersEnabled,
    setReminderInterval,
    setReminderWindow,
    setReminderWeekends,
  } = useTraining();

  // The Log screen's reminder pill opens Settings with ?section=reminders.
  const router = useRouter();
  const { section } = useLocalSearchParams<{ section?: string }>();
  const scrollRef = useRef<ScrollView>(null);
  const remindersY = useRef<number | null>(null);
  const [reminderBusy, setReminderBusy] = useState(false);
  useFocusEffect(
    useCallback(() => {
      if (section !== 'reminders') return;
      const scroll = () => {
        if (remindersY.current === null) return false;
        scrollRef.current?.scrollTo({ y: Math.max(0, remindersY.current - 8), animated: true });
        router.setParams({ section: undefined });
        return true;
      };
      if (scroll()) return;
      const timer = setTimeout(scroll, 150);
      return () => clearTimeout(timer);
    }, [section, router]),
  );

  const updateReminders = (action: () => Promise<void>) => {
    action().catch((cause: unknown) => {
      Alert.alert('Could not update reminders', cause instanceof Error ? cause.message : 'Unknown error');
    });
  };
  const toggleReminders = async (enabled: boolean) => {
    if (reminderBusy) return;
    setReminderBusy(true);
    try {
      await setRemindersEnabled(enabled);
    } catch (cause) {
      Alert.alert('Could not update reminders', cause instanceof Error ? cause.message : 'Unknown error');
    } finally {
      setReminderBusy(false);
    }
  };

  const onExport = async () => {
    if (sets.length === 0) {
      Alert.alert('Nothing to export', 'Log a set first.');
      return;
    }
    try {
      await exportCsv(sets, movements);
    } catch (e) {
      Alert.alert('Export failed', e instanceof Error ? e.message : 'Unknown error');
    }
  };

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
      <View style={styles.header}>
        <Text style={[styles.headerTitle, { color: colors.foreground }]}>Settings</Text>
      </View>

      <KeyboardAwareScrollViewCompat
        ref={scrollRef}
        style={styles.scroll}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: 18 },
        ]}
        bottomOffset={20}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={[styles.sectionTitle, { color: colors.mutedForeground }]}>
          APPEARANCE
        </Text>
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border, padding: 4 }]}>
          <View style={{ flexDirection: 'row' }}>
            {(['system', 'light', 'dark'] as const).map((theme) => {
              const active = appearance === theme;
              return (
                <Pressable
                  key={theme}
                  onPress={() => setAppearance(theme)}
                  style={[
                    styles.themeBtn,
                    {
                      backgroundColor: active ? colors.primary : 'transparent',
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.themeBtnText,
                      { color: active ? colors.primaryForeground : colors.mutedForeground },
                    ]}
                  >
                    {theme.charAt(0).toUpperCase() + theme.slice(1)}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View
          onLayout={(event) => {
            remindersY.current = event.nativeEvent.layout.y;
          }}
        >
          <Text style={[styles.sectionTitle, { color: colors.mutedForeground }]}>
            REMINDERS
          </Text>
        </View>
        <View style={[styles.card, styles.reminderCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.stopRow}>
            <Text style={[styles.reminderLabel, { color: colors.foreground }]}>Reminders</Text>
            <Switch
              testID="reminders-switch"
              accessibilityLabel="Reminders"
              value={reminders.enabled}
              disabled={reminderBusy}
              onValueChange={(value) => void toggleReminders(value)}
              trackColor={{ false: colors.secondary, true: colors.primary }}
            />
          </View>
          {reminderPermissionDenied && !reminders.enabled && (
            <Text style={[styles.cardHelp, { color: colors.mutedForeground }]}>
              Notifications are turned off for SixMoves in the iPhone Settings app.
            </Text>
          )}

          <View style={[styles.reminderDivider, { backgroundColor: colors.border }]} />

          <Text style={[styles.reminderLabel, { color: colors.foreground }]}>Remind me every</Text>
          <View style={styles.intervalRow}>
            {REMINDER_INTERVALS.map((minutes) => {
              const active = reminders.intervalMinutes === minutes;
              return (
                <Pressable
                  key={minutes}
                  testID={`reminder-interval-${minutes}`}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => updateReminders(() => setReminderInterval(minutes))}
                  style={[
                    styles.intervalBtn,
                    {
                      backgroundColor: active ? colors.primary : colors.secondary,
                      borderColor: active ? colors.primary : colors.border,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.intervalBtnText,
                      { color: active ? colors.primaryForeground : colors.foreground },
                    ]}
                  >
                    {minutes}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={[styles.cardHelp, { color: colors.mutedForeground }]}>minutes</Text>

          <View style={[styles.reminderDivider, { backgroundColor: colors.border }]} />

          <TimeStepper
            label="Start at"
            testID="reminder-start"
            minutes={reminders.startAtMinutes}
            min={0}
            max={reminders.stopAtMinutes - TIME_STEP}
            onChange={(minutes) =>
              updateReminders(() => setReminderWindow(minutes, reminders.stopAtMinutes))
            }
          />
          <TimeStepper
            label="Stop at"
            testID="reminder-stop"
            minutes={reminders.stopAtMinutes}
            min={reminders.startAtMinutes + TIME_STEP}
            max={LAST_CLOCK_MINUTE}
            onChange={(minutes) =>
              updateReminders(() => setReminderWindow(reminders.startAtMinutes, minutes))
            }
          />

          <View style={[styles.reminderDivider, { backgroundColor: colors.border }]} />

          <View style={styles.stopRow}>
            <Text style={[styles.reminderLabel, { color: colors.foreground }]}>Weekends</Text>
            <Switch
              testID="reminders-weekends-switch"
              accessibilityLabel="Weekends"
              value={reminders.weekends}
              onValueChange={(value) => updateReminders(() => setReminderWeekends(value))}
              trackColor={{ false: colors.secondary, true: colors.primary }}
            />
          </View>
        </View>

        <View style={{ marginTop: 24, marginBottom: 40 }}>
          <Pressable
            onPress={onExport}
            style={({ pressed }) => [
              styles.exportBtn,
              { backgroundColor: colors.card, borderColor: colors.border, opacity: pressed ? 0.7 : 1 },
            ]}
          >
            <Feather name="download" size={18} color={colors.foreground} />
            <Text style={[styles.exportBtnText, { color: colors.foreground }]}>
              Export data to CSV
            </Text>
          </Pressable>
        </View>
      </KeyboardAwareScrollViewCompat>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 20 },
  scroll: { flex: 1 },
  content: { gap: 12 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 12,
    paddingBottom: 14,
  },
  headerTitle: { fontSize: 28, fontFamily: 'Inter_700Bold' },
  card: { borderRadius: 16, borderWidth: 1 },
  themeBtn: {
    flex: 1,
    paddingVertical: 10,
    alignItems: 'center',
    borderRadius: 12,
  },
  themeBtnText: {
    fontSize: 14,
    fontFamily: 'Inter_600SemiBold',
  },
  reminderCard: { padding: 14, gap: 10 },
  reminderLabel: { fontSize: 15, fontFamily: 'Inter_600SemiBold' },
  intervalRow: { flexDirection: 'row', gap: 6 },
  intervalBtn: {
    flex: 1,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  intervalBtnText: { fontSize: 14, fontFamily: 'Inter_600SemiBold' },
  reminderDivider: { height: StyleSheet.hairlineWidth, marginVertical: 2 },
  stopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  stopTimeRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  stopStepBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stopTimeText: { fontSize: 17, fontFamily: 'Inter_700Bold', minWidth: 86, textAlign: 'center' },
  cardHelp: { fontSize: 13, lineHeight: 18, fontFamily: 'Inter_400Regular' },
  sectionTitle: {
    marginTop: 12,
    marginBottom: 2,
    fontSize: 11,
    fontFamily: 'Inter_600SemiBold',
    letterSpacing: 1.3,
  },
  exportBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    height: 52,
    borderRadius: 16,
    borderWidth: 1,
  },
  exportBtnText: {
    fontSize: 15,
    fontFamily: 'Inter_600SemiBold',
  },
});
