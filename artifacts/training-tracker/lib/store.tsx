import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState } from 'react-native';
import type { Pattern } from '@/constants/patterns';
import {
  initializeDatabase,
  persistAppearance,
  persistReminderSettings,
  persistSet,
  persistSetPatch,
  removeSet,
} from '@/lib/database';
import {
  makeId,
  type Movement,
  type ResistanceBand,
  type SetEntry,
  type SetPatch,
} from '@/lib/types';
import {
  DEFAULT_REMINDER_SETTINGS,
  clearBadge,
  ensureReminderPermission,
  rebuildReminders,
  type ReminderInterval,
  type ReminderSettings,
} from '@/lib/reminders';

import { categories, categoryId, createProgressLookup, liveRewards, type Reward } from './progress';

interface TrainingState {
  ready: boolean;
  error: Error | null;
  movements: Movement[];
  sets: SetEntry[];
  bands: ResistanceBand[];
  lastMovementId: string | null;
  appearance: 'light' | 'dark' | 'system';
  logSet: (pattern: Pattern, reps: number, note?: string) => Promise<{ entry: SetEntry; rewards: Reward[] }>;
  updateSet: (id: string, patch: SetPatch) => Promise<void>;
  deleteSet: (id: string) => Promise<void>;
  setAppearance: (theme: 'light' | 'dark' | 'system') => Promise<void>;
  reminders: ReminderSettings;
  /** True after the user tried to turn reminders on and iOS notification permission was denied. */
  reminderPermissionDenied: boolean;
  /** Returns false when notification permission is denied (reminders stay off). */
  setRemindersEnabled: (enabled: boolean) => Promise<boolean>;
  setReminderInterval: (minutes: ReminderInterval) => Promise<void>;
  /** Start must stay earlier than stop; callers clamp before calling. */
  setReminderWindow: (startAtMinutes: number, stopAtMinutes: number) => Promise<void>;
  setReminderWeekends: (weekends: boolean) => Promise<void>;
}

/** Local calendar date as YYYY-MM-DD. */
export function localDateKey(date: Date = new Date()): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function latestLoggedAt(sets: SetEntry[]): string | null {
  let latest: string | null = null;
  for (const set of sets) {
    if (!latest || set.loggedAt > latest) latest = set.loggedAt;
  }
  return latest;
}

function reportReminderError(cause: unknown) {
  console.warn('Reminder scheduling failed', cause);
}

const TrainingContext = createContext<TrainingState | null>(null);

export function TrainingProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [movements, setMovements] = useState<Movement[]>([]);
  const [sets, setSets] = useState<SetEntry[]>([]);
  const [bands, setBands] = useState<ResistanceBand[]>([]);
  const [lastMovementId, setLastMovementIdState] = useState<string | null>(null);
  const [appearance, setAppearanceState] = useState<'light' | 'dark' | 'system'>('system');
  const movementsRef = useRef<Movement[]>([]);
  const setsRef = useRef<SetEntry[]>([]);
  const bandsRef = useRef<ResistanceBand[]>([]);
  const [reminders, setRemindersState] = useState<ReminderSettings>(DEFAULT_REMINDER_SETTINGS);
  const [reminderPermissionDenied, setReminderPermissionDenied] = useState(false);
  const remindersRef = useRef<ReminderSettings>(DEFAULT_REMINDER_SETTINGS);
  const commitReminders = useCallback(async (next: ReminderSettings) => {
    await persistReminderSettings(next);
    remindersRef.current = next;
    setRemindersState(next);
  }, []);

  /** Rebuilds the pending reminder queue from the current settings and the latest live log. */
  const syncReminders = useCallback(async () => {
    await rebuildReminders(remindersRef.current, latestLoggedAt(setsRef.current));
  }, []);

  const commitMovements = useCallback((next: Movement[]) => {
    movementsRef.current = next;
    setMovements(next);
  }, []);
  const commitSets = useCallback((next: SetEntry[]) => {
    setsRef.current = next;
    setSets(next);
  }, []);
  const commitBands = useCallback((next: ResistanceBand[]) => {
    bandsRef.current = next;
    setBands(next);
  }, []);

  useEffect(() => {
    let active = true;
    initializeDatabase(categories(new Date().toISOString()))
      .then((snapshot) => {
        if (!active) return;
        commitMovements(snapshot.movements);
        commitSets(snapshot.sets);
        commitBands(snapshot.bands);
        setLastMovementIdState(snapshot.lastMovementId);
        setAppearanceState(snapshot.appearance);
        remindersRef.current = snapshot.reminders;
        setRemindersState(snapshot.reminders);
        setReady(true);
      })
      .catch((cause: unknown) => {
        if (!active) return;
        setError(cause instanceof Error ? cause : new Error(String(cause)));
        setReady(true);
      });
    return () => {
      active = false;
    };
  }, [commitBands, commitMovements, commitSets]);

  // Opening the app (first load or returning to the foreground) clears the badge and rebuilds reminders.
  useEffect(() => {
    if (!ready || error) return;
    const onOpen = () => {
      void clearBadge().catch(reportReminderError);
      void syncReminders().catch(reportReminderError);
    };
    onOpen();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') onOpen();
    });
    return () => subscription.remove();
  }, [ready, error, syncReminders]);

  const setRemindersEnabled = useCallback(
    async (enabled: boolean): Promise<boolean> => {
      if (enabled) {
        const granted = await ensureReminderPermission();
        if (!granted) {
          setReminderPermissionDenied(true);
          return false;
        }
        setReminderPermissionDenied(false);
        await commitReminders({ ...remindersRef.current, enabled: true });
      } else {
        await commitReminders({ ...remindersRef.current, enabled: false });
      }
      await rebuildReminders(remindersRef.current, latestLoggedAt(setsRef.current));
      if (!enabled) await clearBadge();
      return true;
    },
    [commitReminders],
  );

  const setReminderInterval = useCallback(
    async (minutes: ReminderInterval): Promise<void> => {
      await commitReminders({ ...remindersRef.current, intervalMinutes: minutes });
      await syncReminders();
    },
    [commitReminders, syncReminders],
  );

  const setReminderWindow = useCallback(
    async (startAtMinutes: number, stopAtMinutes: number): Promise<void> => {
      if (startAtMinutes >= stopAtMinutes) throw new Error('Start must be earlier than stop.');
      await commitReminders({ ...remindersRef.current, startAtMinutes, stopAtMinutes });
      await syncReminders();
    },
    [commitReminders, syncReminders],
  );

  const setReminderWeekends = useCallback(
    async (weekends: boolean): Promise<void> => {
      await commitReminders({ ...remindersRef.current, weekends });
      await syncReminders();
    },
    [commitReminders, syncReminders],
  );

  const setAppearance = useCallback(async (theme: 'light' | 'dark' | 'system'): Promise<void> => {
    await persistAppearance(theme);
    setAppearanceState(theme);
  }, []);

  const logSet = useCallback(
    async (pattern: Pattern, reps: number, note?: string) => {
      if (!Number.isSafeInteger(reps) || reps < 1) throw new Error('Enter a positive rep count.');
      const date = new Date();
      const now = date.toISOString();
      const lookup = createProgressLookup(movementsRef.current, setsRef.current);
      const { earned, keys } = liveRewards(lookup, pattern, date, reps);
      const entry: SetEntry = {
        id: makeId(),
        movementId: categoryId(pattern),
        reps,
        performedAt: now,
        loggedAt: now,
        heavy: false,
        timestampEdited: false,
        ...(note?.trim() ? { note: note.trim() } : {}),
      };
      const saved = await persistSet(entry, localDateKey(date), keys);
      commitSets([...setsRef.current, entry]);
      setLastMovementIdState(entry.movementId);
      // A current-time log restarts the reminder countdown and clears the badge.
      void clearBadge().catch(reportReminderError);
      void syncReminders().catch(reportReminderError);
      return { entry, rewards: earned.filter((_, i) => saved.includes(keys[i])) };
    },
    [commitSets, syncReminders],
  );

  const updateSet = useCallback(
    async (id: string, patch: SetPatch): Promise<void> => {
      const next = await persistSetPatch(id, patch);
      commitSets(setsRef.current.map((entry) => (entry.id === id ? next : entry)));
    },
    [commitSets],
  );

  const deleteSet = useCallback(
    async (id: string): Promise<void> => {
      await removeSet(id);
      commitSets(setsRef.current.filter((entry) => entry.id !== id));
    },
    [commitSets],
  );

  const value = useMemo(
    () => ({
      ready,
      error,
      movements,
      sets,
      bands,
      lastMovementId,
      appearance,
      logSet,
      updateSet,
      deleteSet,
      setAppearance,
      reminders,
      reminderPermissionDenied,
      setRemindersEnabled,
      setReminderInterval,
      setReminderWindow,
      setReminderWeekends,
    }),
    [
      ready,
      error,
      movements,
      sets,
      bands,
      lastMovementId,
      appearance,
      logSet,
      updateSet,
      deleteSet,
      setAppearance,
      reminders,
      reminderPermissionDenied,
      setRemindersEnabled,
      setReminderInterval,
      setReminderWindow,
      setReminderWeekends,
    ],
  );

  return <TrainingContext.Provider value={value}>{children}</TrainingContext.Provider>;
}

export function useTraining(): TrainingState {
  const ctx = useContext(TrainingContext);
  if (!ctx) throw new Error('useTraining must be used within TrainingProvider');
  return ctx;
}
