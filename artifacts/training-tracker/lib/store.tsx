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
  persistMovementHidden,
  persistCelebrations,
  type CelebrationState,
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
    hidden: false,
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
  setMovementHidden: (id: string, hidden: boolean) => Promise<void>;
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
  /** Start must stay earlier than stop; callers clamp before calling. */
  setReminderWindow: (startAtMinutes: number, stopAtMinutes: number) => Promise<void>;
  setReminderWeekends: (weekends: boolean) => Promise<void>;
  /** Celebrations already shown today (resets each local day). */
  celebrationsToday: CelebrationState;
  recordCelebration: (input: { movementId?: string; all?: boolean }) => Promise<void>;
}

/** Local calendar date as YYYY-MM-DD. */
export function localDateKey(date: Date = new Date()): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function emptyCelebrations(): CelebrationState {
  return { date: localDateKey(), movementIds: [], all: false };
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
  const [celebrations, setCelebrations] = useState<CelebrationState>(emptyCelebrations);
  const celebrationsRef = useRef<CelebrationState>(celebrations);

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
        if (snapshot.celebrations && snapshot.celebrations.date === localDateKey()) {
          celebrationsRef.current = snapshot.celebrations;
          setCelebrations(snapshot.celebrations);
        }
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

  const recordCelebration = useCallback(
    async (input: { movementId?: string; all?: boolean }): Promise<void> => {
      const today = localDateKey();
      const current =
        celebrationsRef.current.date === today ? celebrationsRef.current : emptyCelebrations();
      const next: CelebrationState = {
        date: today,
        movementIds:
          input.movementId && !current.movementIds.includes(input.movementId)
            ? [...current.movementIds, input.movementId]
            : current.movementIds,
        all: current.all || input.all === true,
      };
      celebrationsRef.current = next;
      setCelebrations(next);
      await persistCelebrations(next);
    },
    [],
  );

  const todayKey = localDateKey();
  const celebrationsToday = useMemo<CelebrationState>(
    () =>
      celebrations.date === todayKey ? celebrations : { date: todayKey, movementIds: [], all: false },
    [celebrations, todayKey],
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
        hidden: false,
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

  const setMovementHidden = useCallback(
    async (id: string, hidden: boolean): Promise<void> => {
      await persistMovementHidden(id, hidden);
      commitMovements(
        movementsRef.current.map((movement) =>
          movement.id === id ? { ...movement, hidden } : movement,
        ),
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
      setReminderWindow,
      setReminderWeekends,
      celebrationsToday,
      recordCelebration,
      setMovementHidden,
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
      setReminderWindow,
      setReminderWeekends,
      celebrationsToday,
      recordCelebration,
      setMovementHidden,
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