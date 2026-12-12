import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';

/** Interval choices offered in Settings, in minutes. */
export const REMINDER_INTERVALS = [15, 20, 30, 45, 60, 90] as const;
export type ReminderInterval = (typeof REMINDER_INTERVALS)[number];

export interface ReminderSettings {
  enabled: boolean;
  intervalMinutes: ReminderInterval;
  /** Minutes after local midnight when reminders stop for the day, or null for no stop time. */
  stopAtMinutes: number | null;
  /** ISO time reminders were last turned on; the countdown starts here until a set is logged. */
  enabledAt: string | null;
}

export const DEFAULT_REMINDER_SETTINGS: ReminderSettings = {
  enabled: false,
  intervalMinutes: 45,
  stopAtMinutes: null,
  enabledAt: null,
};

/** Default "Stop at" time when the user first turns it on: 9:00 PM. */
export const DEFAULT_STOP_AT_MINUTES = 21 * 60;

/** Hard cap on pending reminders; iOS allows 64 per app. */
const MAX_PENDING = 40;
const REMINDER_KIND = 'sixmoves-reminder';

export const isNotificationPlatform = Platform.OS !== 'web';

export function isReminderInterval(value: number): value is ReminderInterval {
  return (REMINDER_INTERVALS as readonly number[]).includes(value);
}

export function formatClockMinutes(minutes: number): string {
  const date = new Date();
  date.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0);
  return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

/** The first moment at or after `from` whose local clock time equals `stopAtMinutes`. */
function nextStopAfter(from: Date, stopAtMinutes: number): Date {
  const stop = new Date(from);
  stop.setHours(Math.floor(stopAtMinutes / 60), stopAtMinutes % 60, 0, 0);
  if (stop.getTime() <= from.getTime()) stop.setDate(stop.getDate() + 1);
  return stop;
}

/** True when the "Stop at" time has passed since reminders were turned on, so the toggle should switch off. */
export function stopTimeReached(settings: ReminderSettings, now: Date = new Date()): boolean {
  if (!settings.enabled || settings.stopAtMinutes === null || !settings.enabledAt) return false;
  const stop = nextStopAfter(new Date(settings.enabledAt), settings.stopAtMinutes);
  return now.getTime() >= stop.getTime();
}

/**
 * Reminder fire times: every interval after the countdown anchor (the later of the
 * last current-time log and the moment reminders were turned on), from now until
 * the stop time or the end of today, whichever comes first.
 */
export function computeReminderTimes(
  settings: ReminderSettings,
  lastLoggedAt: string | null,
  now: Date = new Date(),
): Date[] {
  if (!settings.enabled || !settings.enabledAt) return [];
  const intervalMs = settings.intervalMinutes * 60_000;
  const anchor = Math.max(
    new Date(settings.enabledAt).getTime(),
    lastLoggedAt ? new Date(lastLoggedAt).getTime() : 0,
  );

  const endOfDay = new Date(now);
  endOfDay.setHours(24, 0, 0, 0);
  let end = endOfDay.getTime();
  if (settings.stopAtMinutes !== null) {
    const stop = nextStopAfter(new Date(settings.enabledAt), settings.stopAtMinutes);
    end = Math.min(end, stop.getTime());
  }

  let next = anchor + intervalMs;
  if (next <= now.getTime()) {
    const missed = Math.floor((now.getTime() - anchor) / intervalMs);
    next = anchor + (missed + 1) * intervalMs;
  }

  const times: Date[] = [];
  while (next <= end && times.length < MAX_PENDING) {
    times.push(new Date(next));
    next += intervalMs;
  }
  return times;
}

/** Ensures alert, sound, and badge permission. Asks only if iOS still allows asking. */
export async function ensureReminderPermission(): Promise<boolean> {
  if (!isNotificationPlatform) return true;
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  if (!current.canAskAgain) return false;
  const requested = await Notifications.requestPermissionsAsync({
    ios: { allowAlert: true, allowSound: true, allowBadge: true },
  });
  return requested.granted;
}

export async function clearBadge(): Promise<void> {
  if (!isNotificationPlatform) return;
  await Notifications.setBadgeCountAsync(0);
}

let rebuildTail: Promise<void> = Promise.resolve();

/**
 * Cancels every pending reminder, then schedules the next run of one-off date triggers.
 * Rebuilds run one at a time so overlapping calls never leave duplicate reminders.
 */
export function rebuildReminders(
  settings: ReminderSettings,
  lastLoggedAt: string | null,
): Promise<void> {
  if (!isNotificationPlatform) return Promise.resolve();
  const run = rebuildTail.then(() => scheduleReminders(settings, lastLoggedAt));
  rebuildTail = run.catch(() => undefined);
  return run;
}

async function scheduleReminders(
  settings: ReminderSettings,
  lastLoggedAt: string | null,
): Promise<void> {
  await Notifications.cancelAllScheduledNotificationsAsync();
  const times = computeReminderTimes(settings, lastLoggedAt);
  for (const date of times) {
    await Notifications.scheduleNotificationAsync({
      content: {
        title: 'Time for a set',
        body: 'Get up and do a set.',
        sound: 'default',
        badge: 1,
        interruptionLevel: 'timeSensitive',
        data: { kind: REMINDER_KIND },
      },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date },
    });
  }
}

export function isReminderResponse(response: Notifications.NotificationResponse): boolean {
  return response.notification.request.content.data?.kind === REMINDER_KIND;
}

if (isNotificationPlatform) {
  // Reminders that arrive while the app is open still show and play their sound.
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}
