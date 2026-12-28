import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SQLite from 'expo-sqlite';
import { PATTERNS, type Pattern } from '@/constants/patterns';
import type {
  Load,
  Movement,
  ResistanceBand,
  SetEntry,
  SetPatch,
} from '@/lib/types';
import {
  DEFAULT_REMINDER_SETTINGS,
  isReminderInterval,
  type ReminderSettings,
} from '@/lib/reminders';

/** Which celebrations already fired on a given local date (YYYY-MM-DD). */
export interface CelebrationState {
  date: string;
  movementIds: string[];
  all: boolean;
}

const DATABASE_NAME = 'distributed-training-tracker.db';
const MOVEMENTS_KEY = 'dtt.movements.v1';
const SETS_KEY = 'dtt.sets.v1';
const LAST_MOVEMENT_KEY = 'dtt.lastMovement.v1';
const MIGRATION_KEY = 'async_storage_v1_migrated';
const LAST_MOVEMENT_META_KEY = 'last_movement_id';

interface MovementRow {
  id: string;
  name: string;
  pattern: string;
  created_at: string;
  default_load_kind: string | null;
  default_load_value: string | null;
  hidden: number;
}

interface SetRow {
  id: string;
  movement_id: string;
  reps: number;
  load_kind: string | null;
  load_value: string | null;
  performed_at: string;
  logged_at: string;
  heavy: number;
  timestamp_edited: number;
}

interface BandRow {
  id: string;
  name: string;
  created_at: string;
}

export interface DatabaseSnapshot {
  movements: Movement[];
  sets: SetEntry[];
  bands: ResistanceBand[];
  lastMovementId: string | null;
  appearance: 'light' | 'dark' | 'system';
  reminders: ReminderSettings;
  celebrations: CelebrationState | null;
}

let databasePromise: Promise<SQLite.SQLiteDatabase> | null = null;
let initializationPromise: Promise<void> | null = null;
let writeTail: Promise<void> = Promise.resolve();

const APPEARANCE_META_KEY = 'theme_preference';
const REMINDERS_META_KEY = 'reminder_settings';
const CELEBRATIONS_META_KEY = 'celebrations_today';

function database(): Promise<SQLite.SQLiteDatabase> {
  databasePromise ??= SQLite.openDatabaseAsync(DATABASE_NAME);
  return databasePromise;
}

function serializeLoad(load?: Load): [string | null, string | null] {
  if (!load) return [null, null];
  return load.kind === 'pounds'
    ? ['pounds', String(load.pounds)]
    : ['band', load.band];
}

function deserializeLoad(kind: string | null, value: string | null): Load | undefined {
  if (kind === 'pounds' && value != null) {
    const pounds = Number(value);
    return Number.isFinite(pounds) ? { kind: 'pounds', pounds } : undefined;
  }
  if (kind === 'band' && value != null) return { kind: 'band', band: value };
  return undefined;
}

function movementFromRow(row: MovementRow): Movement {
  const defaultLoad = deserializeLoad(row.default_load_kind, row.default_load_value);
  return {
    id: row.id,
    name: row.name,
    pattern: row.pattern as Pattern,
    createdAt: row.created_at,
    hidden: row.hidden !== 0,
    ...(defaultLoad ? { defaultLoad } : {}),
  };
}

function setFromRow(row: SetRow): SetEntry {
  const load = deserializeLoad(row.load_kind, row.load_value);
  return {
    id: row.id,
    movementId: row.movement_id,
    reps: row.reps,
    performedAt: row.performed_at,
    loggedAt: row.logged_at,
    heavy: row.heavy !== 0,
    timestampEdited: row.timestamp_edited !== 0,
    ...(load ? { load } : {}),
  };
}

const SET_FIELDS = `
      id TEXT PRIMARY KEY NOT NULL,
      movement_id TEXT NOT NULL REFERENCES movements(id) ON DELETE RESTRICT,
      reps INTEGER NOT NULL,
      load_kind TEXT,
      load_value TEXT,
      performed_at TEXT NOT NULL,
      logged_at TEXT NOT NULL,
      heavy INTEGER NOT NULL DEFAULT 0,
      timestamp_edited INTEGER NOT NULL DEFAULT 0,
      CHECK (load_kind IS NULL OR load_kind IN ('pounds', 'band')),
      CHECK ((load_kind IS NULL) = (load_value IS NULL))`;
const SET_INDEXES = `
    CREATE INDEX IF NOT EXISTS idx_sets_performed_at ON sets(performed_at);
    CREATE INDEX IF NOT EXISTS idx_sets_movement_performed
      ON sets(movement_id, performed_at);
    CREATE INDEX IF NOT EXISTS idx_sets_load_series
      ON sets(movement_id, load_kind, load_value, performed_at);`;

async function createSchema(db: SQLite.SQLiteDatabase): Promise<void> {
  await db.execAsync(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS movements (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      pattern TEXT NOT NULL,
      created_at TEXT NOT NULL,
      default_load_kind TEXT,
      default_load_value TEXT,
      CHECK (default_load_kind IS NULL OR default_load_kind IN ('pounds', 'band')),
      CHECK ((default_load_kind IS NULL) = (default_load_value IS NULL))
    );
    CREATE TABLE IF NOT EXISTS sets (${SET_FIELDS}
    );
    CREATE TABLE IF NOT EXISTS bands (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL UNIQUE COLLATE NOCASE,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS app_metadata (
      key TEXT PRIMARY KEY NOT NULL,
      value TEXT NOT NULL
    );
    ${SET_INDEXES}
    CREATE INDEX IF NOT EXISTS idx_movements_pattern ON movements(pattern);
  `);
  // Rebuild only the old schema: its table-level check prevents dropping one column.
  const columns = await db.getAllAsync<{ name: string }>('PRAGMA table_info(sets)');
  if (columns.some(column => column.name === 'rir')) {
    const keep = `id, movement_id, reps, load_kind, load_value, performed_at,
                  logged_at, heavy, timestamp_edited`;
    await db.withTransactionAsync(async () => {
      await db.execAsync(`
        CREATE TABLE sets_new (${SET_FIELDS});
        INSERT INTO sets_new (${keep}) SELECT ${keep} FROM sets;
        DROP TABLE sets;
        ALTER TABLE sets_new RENAME TO sets;
        ${SET_INDEXES}
      `);
    });
  }
  // Added in 1.1 build 4. Existing installs gain the column with every movement visible.
  const movementColumns = await db.getAllAsync<{ name: string }>('PRAGMA table_info(movements)');
  if (!movementColumns.some((column) => column.name === 'hidden')) {
    await db.execAsync('ALTER TABLE movements ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0');
  }
}

function parseArray(value: string | null): unknown[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isPattern(value: unknown): value is Pattern {
  return typeof value === 'string' && PATTERNS.includes(value as Pattern);
}

// Keep the rollback backup, but remove the obsolete field even on previously imported installs.
async function cleanLegacyBackup(db: SQLite.SQLiteDatabase): Promise<void> {
  const key = 'legacy_set_backup_v2';
  if (await db.getFirstAsync('SELECT value FROM app_metadata WHERE key = ?', key)) return;
  const raw = await AsyncStorage.getItem(SETS_KEY);
  const rows = parseArray(raw);
  let changed = false;
  for (const row of rows) {
    if (isRecord(row) && 'rir' in row) {
      delete row.rir;
      changed = true;
    }
  }
  if (changed) await AsyncStorage.setItem(SETS_KEY, JSON.stringify(rows));
  await db.runAsync('INSERT OR REPLACE INTO app_metadata (key, value) VALUES (?, ?)', key, '1');
}

async function migrateLegacyStorage(db: SQLite.SQLiteDatabase): Promise<void> {
  const marker = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM app_metadata WHERE key = ?',
    MIGRATION_KEY,
  );
  if (marker) return;

  const [movementJson, setJson, lastMovementId] = await Promise.all([
    AsyncStorage.getItem(MOVEMENTS_KEY),
    AsyncStorage.getItem(SETS_KEY),
    AsyncStorage.getItem(LAST_MOVEMENT_KEY),
  ]);
  const legacyMovements = parseArray(movementJson);
  const legacySets = parseArray(setJson);
  const existingMovements = await db.getAllAsync<{ id: string }>('SELECT id FROM movements');
  const movementIds = new Set(existingMovements.map((row) => row.id));
  let skippedMovements = 0;
  let skippedSets = 0;

  await db.withTransactionAsync(async () => {
    for (const value of legacyMovements) {
      if (!isRecord(value)) {
        skippedMovements += 1;
        continue;
      }
      if (
        typeof value.id !== 'string' ||
        typeof value.name !== 'string' ||
        !isPattern(value.pattern) ||
        typeof value.createdAt !== 'string'
      ) {
        skippedMovements += 1;
        continue;
      }
      await db.runAsync(
        `INSERT OR IGNORE INTO movements
          (id, name, pattern, created_at, default_load_kind, default_load_value)
         VALUES (?, ?, ?, ?, NULL, NULL)`,
        value.id,
        value.name,
        value.pattern,
        value.createdAt,
      );
      movementIds.add(value.id);
    }

    for (const value of legacySets) {
      if (!isRecord(value)) {
        skippedSets += 1;
        continue;
      }
      if (
        typeof value.id !== 'string' ||
        typeof value.movementId !== 'string' ||
        !movementIds.has(value.movementId) ||
        typeof value.reps !== 'number' ||
        !Number.isInteger(value.reps) ||
        value.reps <= 0 ||
        typeof value.performedAt !== 'string' ||
        typeof value.loggedAt !== 'string'
      ) {
        skippedSets += 1;
        continue;
      }
      const load =
        typeof value.load === 'number' && Number.isFinite(value.load) && value.load > 0
          ? ({ kind: 'pounds', pounds: value.load } satisfies Load)
          : undefined;
      const [loadKind, loadValue] = serializeLoad(load);
      await db.runAsync(
        `INSERT OR IGNORE INTO sets
          (id, movement_id, reps, load_kind, load_value, performed_at, logged_at,
           heavy, timestamp_edited)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        value.id,
        value.movementId,
        value.reps,
        loadKind,
        loadValue,
        value.performedAt,
        value.loggedAt,
        value.heavy === true ? 1 : 0,
        value.timestampEdited === true ? 1 : 0,
      );
    }

    if (lastMovementId && movementIds.has(lastMovementId)) {
      await db.runAsync(
        'INSERT OR REPLACE INTO app_metadata (key, value) VALUES (?, ?)',
        LAST_MOVEMENT_META_KEY,
        lastMovementId,
      );
    }
    await db.runAsync(
      'INSERT OR REPLACE INTO app_metadata (key, value) VALUES (?, ?)',
      'async_storage_v1_skipped_rows',
      JSON.stringify({ movements: skippedMovements, sets: skippedSets }),
    );
    await db.runAsync(
      'INSERT INTO app_metadata (key, value) VALUES (?, ?)',
      MIGRATION_KEY,
      new Date().toISOString(),
    );
  });
}

async function readSnapshot(db: SQLite.SQLiteDatabase): Promise<DatabaseSnapshot> {
  const [movementRows, setRows, bandRows, lastRow, appearanceRow, remindersRow, celebrationsRow] =
    await Promise.all([
    db.getAllAsync<MovementRow>('SELECT * FROM movements ORDER BY created_at, rowid'),
    db.getAllAsync<SetRow>('SELECT * FROM sets ORDER BY performed_at, id'),
    db.getAllAsync<BandRow>('SELECT * FROM bands ORDER BY created_at, id'),
    db.getFirstAsync<{ value: string }>(
      'SELECT value FROM app_metadata WHERE key = ?',
      LAST_MOVEMENT_META_KEY,
    ),
    db.getFirstAsync<{ value: string }>(
      'SELECT value FROM app_metadata WHERE key = ?',
      APPEARANCE_META_KEY,
    ),
    db.getFirstAsync<{ value: string }>(
      'SELECT value FROM app_metadata WHERE key = ?',
      REMINDERS_META_KEY,
    ),
    db.getFirstAsync<{ value: string }>(
      'SELECT value FROM app_metadata WHERE key = ?',
      CELEBRATIONS_META_KEY,
    ),
  ]);

  const appearanceValue = appearanceRow?.value;
  const appearance = (appearanceValue === 'light' || appearanceValue === 'dark')
    ? appearanceValue
    : 'system';

  return {
    movements: movementRows.map(movementFromRow),
    sets: setRows.map(setFromRow),
    bands: bandRows.map((row) => ({
      id: row.id,
      name: row.name,
      createdAt: row.created_at,
    })),
    lastMovementId: lastRow?.value ?? movementRows[0]?.id ?? null,
    appearance,
    reminders: parseReminderSettings(remindersRow?.value),
    celebrations: parseCelebrations(celebrationsRow?.value),
  };
}

function parseCelebrations(raw: string | undefined): CelebrationState | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<CelebrationState>;
    if (typeof parsed.date !== 'string') return null;
    return {
      date: parsed.date,
      movementIds: Array.isArray(parsed.movementIds)
        ? parsed.movementIds.filter((id): id is string => typeof id === 'string')
        : [],
      all: parsed.all === true,
    };
  } catch {
    return null;
  }
}

function isClockMinutes(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < 24 * 60;
}

function parseReminderSettings(raw: string | undefined): ReminderSettings {
  if (!raw) return DEFAULT_REMINDER_SETTINGS;
  try {
    // Older saves had { enabled, intervalMinutes, stopAtMinutes: number | null, enabledAt }.
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const interval = Number(parsed.intervalMinutes);
    let start = isClockMinutes(parsed.startAtMinutes)
      ? parsed.startAtMinutes
      : DEFAULT_REMINDER_SETTINGS.startAtMinutes;
    let stop = isClockMinutes(parsed.stopAtMinutes)
      ? parsed.stopAtMinutes
      : DEFAULT_REMINDER_SETTINGS.stopAtMinutes;
    if (start >= stop) {
      start = DEFAULT_REMINDER_SETTINGS.startAtMinutes;
      stop = DEFAULT_REMINDER_SETTINGS.stopAtMinutes;
    }
    return {
      enabled: parsed.enabled === true,
      intervalMinutes: isReminderInterval(interval)
        ? interval
        : DEFAULT_REMINDER_SETTINGS.intervalMinutes,
      startAtMinutes: start,
      stopAtMinutes: stop,
      weekends: parsed.weekends === true,
    };
  } catch {
    return DEFAULT_REMINDER_SETTINGS;
  }
}

export function initializeDatabase(seed: Movement[]): Promise<DatabaseSnapshot> {
  initializationPromise ??= (async () => {
    const db = await database();
    await createSchema(db);
    await migrateLegacyStorage(db);
    await cleanLegacyBackup(db);
    const count = await db.getFirstAsync<{ count: number }>(
      'SELECT COUNT(*) AS count FROM movements',
    );
    if ((count?.count ?? 0) === 0) {
      await db.withTransactionAsync(async () => {
        for (const movement of seed) await insertMovement(db, movement);
      });
    }
  })();
  return initializationPromise.then(async () => readSnapshot(await database()));
}

function enqueueWrite<T>(operation: (db: SQLite.SQLiteDatabase) => Promise<T>): Promise<T> {
  const result = writeTail.then(async () => operation(await database()));
  writeTail = result.then(() => undefined, () => undefined);
  return result;
}

async function insertMovement(db: SQLite.SQLiteDatabase, movement: Movement): Promise<void> {
  const [kind, value] = serializeLoad(movement.defaultLoad);
  await db.runAsync(
    `INSERT INTO movements
      (id, name, pattern, created_at, default_load_kind, default_load_value, hidden)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    movement.id,
    movement.name,
    movement.pattern,
    movement.createdAt,
    kind,
    value,
    movement.hidden ? 1 : 0,
  );
}

export function persistMovement(movement: Movement): Promise<void> {
  return enqueueWrite((db) => insertMovement(db, movement));
}

export function persistMovementDefault(id: string, load?: Load): Promise<void> {
  return enqueueWrite(async (db) => {
    const [kind, value] = serializeLoad(load);
    const result = await db.runAsync(
      'UPDATE movements SET default_load_kind = ?, default_load_value = ? WHERE id = ?',
      kind,
      value,
      id,
    );
    if (result.changes === 0) throw new Error('Movement not found');
  });
}

export function persistMovementHidden(id: string, hidden: boolean): Promise<void> {
  return enqueueWrite(async (db) => {
    const result = await db.runAsync(
      'UPDATE movements SET hidden = ? WHERE id = ?',
      hidden ? 1 : 0,
      id,
    );
    if (result.changes === 0) throw new Error('Movement not found');
  });
}

export function removeMovement(id: string): Promise<boolean> {
  return enqueueWrite(async (db) => {
    const result = await db.runAsync(
      `DELETE FROM movements
       WHERE id = ? AND NOT EXISTS (SELECT 1 FROM sets WHERE movement_id = ?)`,
      id,
      id,
    );
    return result.changes > 0;
  });
}

export function persistBand(band: ResistanceBand): Promise<void> {
  return enqueueWrite(async (db) => {
    await db.runAsync(
      'INSERT INTO bands (id, name, created_at) VALUES (?, ?, ?)',
      band.id,
      band.name,
      band.createdAt,
    );
  });
}

export function removeBand(id: string, name: string): Promise<boolean> {
  return enqueueWrite(async (db) => {
    const result = await db.runAsync(
      `DELETE FROM bands
       WHERE id = ? AND NOT EXISTS (
         SELECT 1 FROM movements
         WHERE default_load_kind = 'band' AND default_load_value = ? COLLATE NOCASE
       )`,
      id,
      name,
    );
    return result.changes > 0;
  });
}

export function persistSet(entry: SetEntry): Promise<void> {
  return enqueueWrite(async (db) => {
    const [kind, value] = serializeLoad(entry.load);
    await db.withTransactionAsync(async () => {
      await db.runAsync(
        `INSERT INTO sets
          (id, movement_id, reps, load_kind, load_value, performed_at, logged_at,
           heavy, timestamp_edited)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        entry.id,
        entry.movementId,
        entry.reps,
        kind,
        value,
        entry.performedAt,
        entry.loggedAt,
        entry.heavy ? 1 : 0,
        entry.timestampEdited ? 1 : 0,
      );
      await db.runAsync(
        'INSERT OR REPLACE INTO app_metadata (key, value) VALUES (?, ?)',
        LAST_MOVEMENT_META_KEY,
        entry.movementId,
      );
    });
  });
}

async function updateSetRow(db: SQLite.SQLiteDatabase, entry: SetEntry): Promise<void> {
  const [kind, value] = serializeLoad(entry.load);
  const result = await db.runAsync(
    `UPDATE sets SET movement_id = ?, reps = ?, load_kind = ?,
     load_value = ?, performed_at = ?, logged_at = ?, heavy = ?,
     timestamp_edited = ? WHERE id = ?`,
    entry.movementId,
    entry.reps,
    kind,
    value,
    entry.performedAt,
    entry.loggedAt,
    entry.heavy ? 1 : 0,
    entry.timestampEdited ? 1 : 0,
    entry.id,
  );
  if (result.changes === 0) throw new Error('Set not found');
}

export function persistSetPatch(id: string, patch: SetPatch): Promise<SetEntry> {
  return enqueueWrite(async (db) => {
    const row = await db.getFirstAsync<SetRow>('SELECT * FROM sets WHERE id = ?', id);
    if (!row) throw new Error('Set not found');
    const current = setFromRow(row);
    const next: SetEntry = { ...current, ...patch };
    if (patch.performedAt !== undefined && patch.performedAt !== current.performedAt) {
      next.timestampEdited = true;
    }
    await updateSetRow(db, next);
    return next;
  });
}

export function removeSet(id: string): Promise<void> {
  return enqueueWrite(async (db) => {
    await db.runAsync('DELETE FROM sets WHERE id = ?', id);
  });
}

export function persistLastMovement(id: string | null): Promise<void> {
  return enqueueWrite(async (db) => {
    if (id == null) {
      await db.runAsync('DELETE FROM app_metadata WHERE key = ?', LAST_MOVEMENT_META_KEY);
    } else {
      await db.runAsync(
        'INSERT OR REPLACE INTO app_metadata (key, value) VALUES (?, ?)',
        LAST_MOVEMENT_META_KEY,
        id,
      );
    }
  });
}

export function persistAppearance(theme: 'light' | 'dark' | 'system'): Promise<void> {
  return enqueueWrite(async (db) => {
    await db.runAsync(
      'INSERT OR REPLACE INTO app_metadata (key, value) VALUES (?, ?)',
      APPEARANCE_META_KEY,
      theme,
    );
  });
}
export function persistReminderSettings(settings: ReminderSettings): Promise<void> {
  return enqueueWrite(async (db) => {
    await db.runAsync(
      'INSERT OR REPLACE INTO app_metadata (key, value) VALUES (?, ?)',
      REMINDERS_META_KEY,
      JSON.stringify(settings),
    );
  });
}

export function persistCelebrations(state: CelebrationState): Promise<void> {
  return enqueueWrite(async (db) => {
    await db.runAsync(
      'INSERT OR REPLACE INTO app_metadata (key, value) VALUES (?, ?)',
      CELEBRATIONS_META_KEY,
      JSON.stringify(state),
    );
  });
}
