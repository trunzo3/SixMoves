import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';

/** Interval choices offered in Settings, in minutes. */
export const REMINDER_INTERVALS = [15, 20, 30, 45, 60, 90] as const;
export type ReminderInterval = (typeof REMINDER_INTERVALS)[number];

export interface ReminderSettings {
  enabled: boolean;
  intervalMinutes: ReminderInterval;
  /** Daily window, in minutes after local midnight. Start is always earlier than stop. */
  startAtMinutes: number;
  stopAtMinutes: number;
  /** When false, no reminders on Saturday or Sunday. */
  weekends: boolean;
}

export const DEFAULT_REMINDER_SETTINGS: ReminderSettings = {
  enabled: false,
  intervalMinutes: 45,
  startAtMinutes: 7 * 60,
  stopAtMinutes: 18 * 60,
  weekends: false,
};

/** Hard cap on pending reminders; iOS allows 64 per app. */
const MAX_PENDING = 40;
/** How many days ahead to look for allowed days (covers any weekday/weekend mix). */
const LOOKAHEAD_DAYS = 14;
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

function atClock(day: Date, minutes: number): Date {
  const date = new Date(day);
  date.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0);
  return date;
}

function isAllowedDay(settings: ReminderSettings, day: Date): boolean {
  const weekday = day.getDay();
  return settings.weekends || (weekday !== 0 && weekday !== 6);
}

/** The window [start, stop) on each allowed day, starting with today. */
function upcomingWindows(settings: ReminderSettings, now: Date): Array<{ start: Date; stop: Date }> {
  const windows: Array<{ start: Date; stop: Date }> = [];
  for (let offset = 0; offset < LOOKAHEAD_DAYS; offset += 1) {
    const day = new Date(now);
    day.setHours(0, 0, 0, 0);
    day.setDate(day.getDate() + offset);
    if (!isAllowedDay(settings, day)) continue;
    windows.push({
      start: atClock(day, settings.startAtMinutes),
      stop: atClock(day, settings.stopAtMinutes),
    });
  }
  return windows;
}

/**
 * Reminder fire times across today and the following allowed days, up to MAX_PENDING.
 * Each allowed day starts at the start time and repeats every interval until the stop time.
 * A live log inside a window restarts that day's countdown: the next reminder is one
 * interval after the log.
 */
export function computeReminderTimes(
  settings: ReminderSettings,
  lastLoggedAt: string | null,
  now: Date = new Date(),
): Date[] {
  if (!settings.enabled) return [];
  const intervalMs = settings.intervalMinutes * 60_000;
  const lastLog = lastLoggedAt ? new Date(lastLoggedAt).getTime() : null;
  const times: Date[] = [];

  for (const window of upcomingWindows(settings, now)) {
    const startMs = window.start.getTime();
    const stopMs = window.stop.getTime();
    let next = startMs;
    if (lastLog !== null && lastLog >= startMs && lastLog < stopMs) next = lastLog + intervalMs;
    // Skip times already past without drifting off the countdown.
    if (next <= now.getTime()) {
      const missed = Math.floor((now.getTime() - next) / intervalMs) + 1;
      next += missed * intervalMs;
    }
    while (next < stopMs && times.length < MAX_PENDING) {
      times.push(new Date(next));
      next += intervalMs;
    }
    if (times.length >= MAX_PENDING) break;
  }
  return times;
}

export type ReminderStatus =
  | { state: 'off' }
  | { state: 'active' }
  | { state: 'paused'; resumesAt: Date; sameDay: boolean };

/** Whether reminders are off, inside today's window, or paused until the next window opens. */
export function getReminderStatus(settings: ReminderSettings, now: Date = new Date()): ReminderStatus {
  if (!settings.enabled) return { state: 'off' };
  for (const window of upcomingWindows(settings, now)) {
    if (now.getTime() >= window.stop.getTime()) continue;
    if (now.getTime() >= window.start.getTime()) return { state: 'active' };
    return {
      state: 'paused',
      resumesAt: window.start,
      sameDay: window.start.toDateString() === now.toDateString(),
    };
  }
  return { state: 'off' };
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
