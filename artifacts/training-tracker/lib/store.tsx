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
  persistBand,
  persistLastMovement,
  persistAppearance,
  persistMovement,
  persistMovementDefault,
  persistReminderSettings,
  persistSet,
  persistSetPatch,
  removeBand,
  removeMovement,
  removeSet,
} from '@/lib/database';
import {
  makeId,
  type Load,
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
  stopTimeReached,
  type ReminderInterval,
  type ReminderSettings,
} from '@/lib/reminders';

function seedMovements(): Movement[] {
  const now = new Date().toISOString();
  const seed: Array<[string, Pattern]> = [
    ['Deep squat', 'squat'],
    ['Banded Romanian deadlift', 'hinge'],
    ['Push-up', 'horizontal push'],
    ['Pike push-up', 'vertical push'],
    ['Inverted row', 'horizontal pull'],
    ['Pull-up', 'vertical pull'],
  ];
  return seed.map(([name, pattern]) => ({
    id: makeId(),
    name,
    pattern,
    createdAt: now,
  }));
}

interface TrainingState {
  ready: boolean;
  error: Error | null;
  movements: Movement[];
  sets: SetEntry[];
  bands: ResistanceBand[];
  lastMovementId: string | null;
  appearance: 'light' | 'dark' | 'system';
  addMovement: (name: string, pattern: Pattern, defaultLoad?: Load) => Promise<Movement | null>;
  deleteMovement: (id: string) => Promise<boolean>;
  updateMovementDefaultLoad: (id: string, defaultLoad?: Load) => Promise<void>;
  addBand: (name: string) => Promise<ResistanceBand | null>;
  deleteBand: (id: string) => Promise<boolean>;
  logSet: (input: {
    movementId: string;
    reps: number;
    rir: SetEntry['rir'];
    load?: Load;
  }) => Promise<SetEntry>;
  updateSet: (id: string, patch: SetPatch) => Promise<void>;
  deleteSet: (id: string) => Promise<void>;
  setLastMovementId: (id: string | null) => Promise<void>;
  setAppearance: (theme: 'light' | 'dark' | 'system') => Promise<void>;
  reminders: ReminderSettings;
  /** True after the user tried to turn reminders on and iOS notification permission was denied. */
  reminderPermissionDenied: boolean;
  /** Returns false when notification permission is denied (reminders stay off). */
  setRemindersEnabled: (enabled: boolean) => Promise<boolean>;
  setReminderInterval: (minutes: ReminderInterval) => Promise<void>;
  setReminderStopAt: (minutes: number | null) => Promise<void>;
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

  /** App open / settings change: switch off at the stop time, otherwise rebuild the queue. */
  const syncReminders = useCallback(async () => {
    const current = remindersRef.current;
    if (stopTimeReached(current)) {
      await commitReminders({ ...current, enabled: false });
      await rebuildReminders(remindersRef.current, null);
      await clearBadge();
      return;
    }
    await rebuildReminders(current, latestLoggedAt(setsRef.current));
  }, [commitReminders]);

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
    initializeDatabase(seedMovements())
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

  // While the app stays open, flip the toggle off when the stop time arrives.
  useEffect(() => {
    if (!reminders.enabled || reminders.stopAtMinutes === null || !reminders.enabledAt) return;
    const stop = new Date(reminders.enabledAt);
    stop.setHours(Math.floor(reminders.stopAtMinutes / 60), reminders.stopAtMinutes % 60, 0, 0);
    if (stop.getTime() <= new Date(reminders.enabledAt).getTime()) stop.setDate(stop.getDate() + 1);
    const delay = Math.max(0, stop.getTime() - Date.now()) + 500;
    if (delay > 2 ** 31 - 1) return;
    const timer = setTimeout(() => void syncReminders().catch(reportReminderError), delay);
    return () => clearTimeout(timer);
  }, [reminders, syncReminders]);

  const setRemindersEnabled = useCallback(
    async (enabled: boolean): Promise<boolean> => {
      if (enabled) {
        const granted = await ensureReminderPermission();
        if (!granted) {
          setReminderPermissionDenied(true);
          return false;
        }
        setReminderPermissionDenied(false);
        await commitReminders({
          ...remindersRef.current,
          enabled: true,
          enabledAt: new Date().toISOString(),
        });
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

  const setReminderStopAt = useCallback(
    async (minutes: number | null): Promise<void> => {
      const current = remindersRef.current;
      // Measure the new stop time from now, so moving it never switches reminders off retroactively.
      await commitReminders({
        ...current,
        stopAtMinutes: minutes,
        enabledAt: current.enabled ? new Date().toISOString() : current.enabledAt,
      });
      await syncReminders();
    },
    [commitReminders, syncReminders],
  );

  const setLastMovementId = useCallback(async (id: string | null): Promise<void> => {
    await persistLastMovement(id);
    setLastMovementIdState(id);
  }, []);

  const setAppearance = useCallback(async (theme: 'light' | 'dark' | 'system'): Promise<void> => {
    await persistAppearance(theme);
    setAppearanceState(theme);
  }, []);

  const addMovement = useCallback(
    async (name: string, pattern: Pattern, defaultLoad?: Load): Promise<Movement | null> => {
      const trimmed = name.trim();
      if (!trimmed) return null;
      const movement: Movement = {
        id: makeId(),
        name: trimmed,
        pattern,
        createdAt: new Date().toISOString(),
        ...(defaultLoad ? { defaultLoad } : {}),
      };
      await persistMovement(movement);
      commitMovements([...movementsRef.current, movement]);
      return movement;
    },
    [commitMovements],
  );

  const deleteMovement = useCallback(
    async (id: string): Promise<boolean> => {
      const deleted = await removeMovement(id);
      if (deleted) commitMovements(movementsRef.current.filter((movement) => movement.id !== id));
      return deleted;
    },
    [commitMovements],
  );

  const updateMovementDefaultLoad = useCallback(
    async (id: string, defaultLoad?: Load): Promise<void> => {
      await persistMovementDefault(id, defaultLoad);
      commitMovements(
        movementsRef.current.map((movement) => {
          if (movement.id !== id) return movement;
          const { defaultLoad: _previous, ...withoutDefault } = movement;
          return defaultLoad ? { ...withoutDefault, defaultLoad } : withoutDefault;
        }),
      );
    },
    [commitMovements],
  );

  const addBand = useCallback(
    async (name: string): Promise<ResistanceBand | null> => {
      const trimmed = name.trim();
      if (!trimmed) return null;
      const band: ResistanceBand = {
        id: makeId(),
        name: trimmed,
        createdAt: new Date().toISOString(),
      };
      await persistBand(band);
      commitBands([...bandsRef.current, band]);
      return band;
    },
    [commitBands],
  );

  const deleteBand = useCallback(
    async (id: string): Promise<boolean> => {
      const band = bandsRef.current.find((candidate) => candidate.id === id);
      if (!band) return false;
      const deleted = await removeBand(id, band.name);
      if (deleted) commitBands(bandsRef.current.filter((candidate) => candidate.id !== id));
      return deleted;
    },
    [commitBands],
  );

  const logSet = useCallback(
    async (input: {
      movementId: string;
      reps: number;
      rir: SetEntry['rir'];
      load?: Load;
    }): Promise<SetEntry> => {
      const now = new Date().toISOString();
      const entry: SetEntry = {
        id: makeId(),
        movementId: input.movementId,
        reps: input.reps,
        rir: input.rir,
        performedAt: now,
        loggedAt: now,
        heavy: false,
        timestampEdited: false,
        ...(input.load ? { load: input.load } : {}),
      };
      await persistSet(entry);
      commitSets([...setsRef.current, entry]);
      setLastMovementIdState(input.movementId);
      // A current-time log restarts the reminder countdown and clears the badge.
      void clearBadge().catch(reportReminderError);
      void syncReminders().catch(reportReminderError);
      return entry;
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
      addMovement,
      deleteMovement,
      updateMovementDefaultLoad,
      addBand,
      deleteBand,
      logSet,
      updateSet,
      deleteSet,
      setLastMovementId,
      setAppearance,
      reminders,
      reminderPermissionDenied,
      setRemindersEnabled,
      setReminderInterval,
      setReminderStopAt,
    }),
    [
      ready,
      error,
      movements,
      sets,
      bands,
      lastMovementId,
      appearance,
      addMovement,
      deleteMovement,
      updateMovementDefaultLoad,
      addBand,
      deleteBand,
      logSet,
      updateSet,
      deleteSet,
      setLastMovementId,
      setAppearance,
      reminders,
      reminderPermissionDenied,
      setRemindersEnabled,
      setReminderInterval,
      setReminderStopAt,
    ],
  );

  return <TrainingContext.Provider value={value}>{children}</TrainingContext.Provider>;
}

export function useTraining(): TrainingState {
  const ctx = useContext(TrainingContext);
  if (!ctx) throw new Error('useTraining must be used within TrainingProvider');
  return ctx;
}

/** Sets performed today, sorted ascending by performedAt. */
export function useTodaySets(): SetEntry[] {
  const { sets } = useTraining();
  return useMemo(() => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const startMs = start.getTime();
    return sets
      .filter((set) => new Date(set.performedAt).getTime() >= startMs)
      .sort((a, b) => a.performedAt.localeCompare(b.performedAt));
  }, [sets]);
}