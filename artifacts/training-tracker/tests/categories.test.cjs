// node --test tests/categories.test.cjs (Node 22.13+). Run the app's SQL against real SQLite.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
function runtime(sql, source) {
  const db = {
    execAsync: (q) => sql.exec(q),
    getFirstAsync: (q, ...a) => sql.prepare(q).get(...a),
    getAllAsync: (q, ...a) => sql.prepare(q).all(...a),
    runAsync: (q, ...a) => sql.prepare(q).run(...a),
    async withTransactionAsync(fn) {
      sql.exec('BEGIN');
      try {
        await fn();
        sql.exec('COMMIT');
      } catch (error) {
        sql.exec('ROLLBACK');
        throw error;
      }
    },
  };
  const modules = new Map(
    Object.entries({
      'expo-sqlite': { openDatabaseAsync: async () => db },
      'react-native': { Platform: { OS: 'web' } },
      '@react-native-async-storage/async-storage': { getItem: () => null },
      'expo-notifications': {},
      'expo-file-system/legacy': {},
    }),
  );
  function load(name, dir = root) {
    if (modules.has(name)) return modules.get(name);
    const file = path.resolve(dir, name.replace(/^@\//, root + '/')) + '.ts';
    if (!modules.has(file)) {
      const code = source && file.endsWith('/database.ts') ? source : fs.readFileSync(file, 'utf8');
      const js = ts.transpileModule(code, {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
          esModuleInterop: true,
        },
      }).outputText;
      const exports = {};
      new Function('exports', 'require', js)(exports, (id) => load(id, path.dirname(file)));
      modules.set(file, exports);
    }
    return modules.get(file);
  }
  return Object.assign(
    {},
    ...[
      'lib/database',
      'lib/csv',
      'lib/progress',
      'lib/calendar',
      'lib/reminders',
      'constants/patterns',
    ].map((m) => load(m)),
  );
}
const thu = new Date(2026, 11, 31, 10, 0);
const iso = thu.toISOString();
function fixture() {
  const sql = new DatabaseSync(':memory:');
  let api = runtime(sql),
    data,
    seq = 0;
  async function open() {
    api = runtime(sql);
    data = await api.initializeDatabase(api.categories(iso));
    return data;
  }
  const lookup = () => api.createProgressLookup(data.movements, data.sets);
  const progress = (p, date = thu) => lookup()(p, date);
  async function save(pattern, reps, date = thu) {
    const { keys } = api.liveRewards(lookup(), pattern, date, reps);
    const stamp = date.toISOString();
    const entry = {
      id: `s${++seq}`,
      movementId: api.categoryId(pattern),
      reps,
      performedAt: stamp,
      loggedAt: stamp,
      heavy: false,
      timestampEdited: false,
    };
    const events = await api.persistSet(entry, api.formatYYYYMMDD(date), keys);
    data.sets.push(entry);
    return events;
  }
  return {
    sql,
    api,
    open,
    lookup,
    progress,
    save,
    checks: () => api.PATTERNS.filter((p) => progress(p).checked),
    rows: () => api.daySets(data.sets, thu),
  };
}

test('1–3: permanent categories, separate saves (including identical time), edits and deletes', async () => {
  const f = fixture();
  const fresh = await f.open();
  assert.deepEqual(
    fresh.movements.map((m) => m.name),
    ['Squat', 'Deadlift', 'Push forward', 'Push overhead', 'Pull in', 'Pull down'],
  );
  assert.deepEqual(f.api.EXAMPLES.squat.slice(0, 2), ['Cossack squat', 'Deep squat']);
  const p = 'horizontal pull';
  assert.equal(f.progress(p).target, 1);
  assert.deepEqual(await f.save(p, 5), [p + ':first']);
  assert.equal(f.rows().length, 1);
  assert.equal(f.api.setCountLabel(f.rows().length), '1 total set');
  await f.save(p, 5, new Date(+thu + 60000));
  assert.deepEqual(
    f.rows().map((r) => r.reps),
    [5, 5],
  );
  assert.equal(f.progress(p).today, 10);
  assert.deepEqual(f.checks(), [p]);
  await f.api.persistSetPatch(f.rows()[0].id, { reps: 3 });
  await f.open();
  assert.equal(f.rows().length, 2);
  assert.equal(f.progress(p).today, 8);
  for (const row of f.rows()) await f.api.removeSet(row.id);
  await f.open();
  assert.equal(f.rows().length, 0);
  assert.deepEqual(f.checks(), []);
  assert.deepEqual(await f.save(p, 5), []);
  await f.save(p, 5);
  await f.open();
  assert.equal(f.rows().length, 2);
  assert.equal(f.progress(p).today, 10);
});
test('4: participation is independent of yesterday and improvement fires once', async () => {
  const f = fixture();
  await f.open();
  const p = 'squat';
  await f.save(p, 10, f.api.addDays(thu, -1));
  assert.deepEqual(await f.save(p, 4), []);
  assert.ok(f.progress(p).checked);
  assert.equal(f.api.guidance(f.progress(p)), '7 more to beat yesterday');
  assert.equal(f.api.comparison(f.progress(p), thu), '4 reps today  •  10 yesterday');
  assert.deepEqual(await f.save(p, 7), ['squat:improved']);
  assert.deepEqual(await f.save(p, 1), []);
  assert.equal(f.progress(p).today, 12);
});
test('5,9: gap, Friday baseline, independent milestones across restarts, no events on edits', async () => {
  const f = fixture();
  await f.open();
  const p = 'squat';
  await f.save(p, 10, f.api.addDays(thu, -3));
  assert.equal(f.api.comparison(f.progress(p), thu), '0 reps today  •  10 on Monday');
  assert.equal(f.api.guidance(f.progress(p)), 'Aim for 5 today');
  assert.deepEqual(await f.save(p, 3), ['squat:return']);
  assert.ok(f.progress(p).checked);
  assert.equal(f.progress(p).remaining, 2);
  assert.equal(f.progress(p, f.api.addDays(thu, 1)).target, 4);
  assert.deepEqual(await f.save(p, 2), ['squat:target']);
  await f.open();
  assert.deepEqual(await f.save(p, 6), ['squat:improved']);
  for (const row of f.rows()) await f.api.removeSet(row.id);
  await f.open();
  assert.deepEqual(await f.save(p, 11), []);
  const q = 'hinge';
  await f.save(q, 11, f.api.addDays(thu, -3));
  assert.equal(f.progress(q).target, 6);
  assert.deepEqual(await f.save(q, 12), ['hinge:return', 'hinge:target', 'hinge:improved']);
  const events = () =>
    f.sql.prepare("SELECT count(*) n FROM app_metadata WHERE key LIKE 'category_reward:%'").get().n;
  const n = events();
  await f.api.persistSetPatch(f.rows()[0].id, {
    reps: 100,
    performedAt: f.api.addDays(thu, -2).toISOString(),
  });
  assert.equal(events(), n);
});
test('6: upgrade, reopen and edit mixed hidden/visible historical exercises without changing CSV details', async () => {
  const f = fixture();
  const originals = ['Cossack squat', 'Deep squat'].map((name, i) => ({
    id: `old${i}`,
    name,
    pattern: 'squat',
    createdAt: iso,
    hidden: !i,
  }));
  const prev = runtime(
    f.sql,
    process.env.SIXMOVES_PREVIOUS_DB
      ? fs.readFileSync(process.env.SIXMOVES_PREVIOUS_DB, 'utf8')
      : null,
  );
  await prev.initializeDatabase(originals);
  const rows = originals.map((m, i) => ({
    id: 'x' + i,
    movementId: m.id,
    reps: i ? 12 : 8,
    load: i ? { kind: 'pounds', pounds: 25.5 } : { kind: 'band', band: 'Blue' },
    performedAt: new Date(+thu + i * 60000).toISOString(),
    loggedAt: new Date(+thu + 120000).toISOString(),
    heavy: !!i,
    timestampEdited: !i,
  }));
  for (const r of rows) await prev.persistSet(r, '2026-12-31', []);
  await prev.persistAppearance('dark');
  const reminders = { ...prev.DEFAULT_REMINDER_SETTINGS, enabled: true, intervalMinutes: 30 };
  await prev.persistReminderSettings(reminders);
  const expected = prev.buildCsv(rows, originals);
  for (let i = 0; i < 2; i++) {
    const data = await f.open();
    assert.equal(data.movements.length, 8);
    assert.equal(data.appearance, 'dark');
    assert.deepEqual(data.reminders, reminders);
    assert.deepEqual(data.sets, rows);
    assert.equal(f.api.buildCsv(data.sets, data.movements), expected);
    assert.equal(f.rows().length, 2);
    assert.equal(f.progress('squat').today, 20);
    assert.deepEqual(f.checks(), ['squat']);
    assert.equal(
      f.api.getWindowStats(
        f.api.categorySets(data.movements, data.sets),
        thu,
        7,
        f.api.categoryId('squat'),
      ).current,
      3,
    );
  }
  await f.api.persistSetPatch('x0', { reps: 4 });
  assert.deepEqual((await f.open()).sets[0], { ...rows[0], reps: 4 });
  assert.deepEqual(f.sql.prepare('PRAGMA foreign_key_check').all(), []);
});
test('7–9: 51 rows, 2 checks with every selection, one all-six event per local day', async () => {
  const f = fixture();
  await f.open();
  for (let i = 0; i < 50; i++) await f.save('horizontal push', 1);
  await f.save('horizontal pull', 1);
  for (const p of f.api.PATTERNS) {
    f.api.liveRewards(f.lookup(), p, thu, 50);
    assert.equal(f.rows().length, 51);
    assert.equal(f.api.setCountLabel(f.rows().length), '51 total sets');
    assert.equal(f.checks().length, 2);
  }
  const events = [];
  for (const p of f.api.PATTERNS) events.push(...(await f.save(p, 1)));
  assert.equal(events.filter((e) => e === 'all').length, 1);
  assert.equal(f.checks().length, 6);
  await f.open();
  await f.api.removeSet(f.rows()[0].id);
  await f.open();
  assert.deepEqual(await f.save('vertical pull', 1), []);
  const tomorrow = f.api.addDays(thu, 1);
  let count = 0;
  for (const p of f.api.PATTERNS) if ((await f.save(p, 1, tomorrow)).includes('all')) count++;
  assert.equal(count, 1);
});
test('10: reminder states and countdown remain intact', () => {
  const { api } = fixture();
  const off = api.DEFAULT_REMINDER_SETTINGS,
    on = { ...off, enabled: true, intervalMinutes: 30 };
  assert.equal(api.getReminderStatus(off, thu).state, 'off');
  assert.equal(api.getReminderStatus(on, thu).state, 'active');
  assert.equal(api.getReminderStatus(on, new Date(2026, 11, 31, 20)).state, 'paused');
  assert.equal(+api.computeReminderTimes(on, iso, thu)[0], +thu + 1800000);
});

test('11: movement button states follow saves, edits, deletes, reopening and midnight', async () => {
  const f = fixture();
  await f.open();
  const state = (p, date = thu) => f.api.tileState(f.progress(p, date));
  const all = (date) => f.api.PATTERNS.map((p) => state(p, date));
  assert.deepEqual(all(), Array(6).fill('zero'));

  // First-ever participation is matched immediately; other movements are unaffected.
  await f.save('vertical push', 1);
  assert.equal(state('vertical push'), 'matched');
  assert.equal(all().filter((s) => s === 'zero').length, 5);

  // Previous active day: yesterday (squat) and after a gap (hinge).
  for (const [p, gap] of [
    ['squat', 1],
    ['hinge', 3],
  ]) {
    await f.save(p, 10, f.api.addDays(thu, -gap));
    assert.equal(state(p), 'zero');
    await f.save(p, 5); // reaching a reduced return target is still below the previous total
    assert.equal(state(p), 'participated');
    await f.save(p, 4);
    assert.equal(state(p), 'participated');
    await f.save(p, 1);
    assert.equal(state(p), 'matched'); // exactly equal
    await f.save(p, 1);
    assert.equal(state(p), 'matched'); // exceeded
  }

  const mine = () => f.rows().filter((r) => r.movementId === f.api.categoryId('squat'));
  const edit = async (row, reps) => {
    await f.api.persistSetPatch(row.id, { reps });
    await f.open();
  };
  const five = mine().find((r) => r.reps === 5);
  await edit(five, 1);
  assert.equal(state('squat'), 'participated');
  await edit(five, 5);
  assert.equal(state('squat'), 'matched');
  for (const row of mine()) {
    await f.api.removeSet(row.id);
    await f.open();
    const total = mine().reduce((n, r) => n + r.reps, 0);
    assert.equal(state('squat'), total === 0 ? 'zero' : total < 10 ? 'participated' : 'matched');
  }
  assert.equal(state('squat'), 'zero');

  // Editing or deleting the previous day's set changes today's comparison.
  await f.save('squat', 3);
  assert.equal(state('squat'), 'participated');
  const yesterday = f.api.addDays(thu, -1);
  const old = f.api
    .daySets((await f.open()).sets, yesterday)
    .find((r) => r.movementId === f.api.categoryId('squat'));
  await edit(old, 3);
  assert.equal(state('squat'), 'matched');
  await edit(old, 4);
  assert.equal(state('squat'), 'participated');
  await f.api.removeSet(old.id);
  await f.open();
  assert.equal(state('squat'), 'matched'); // now first-ever

  // Midnight.
  assert.equal(state('hinge', new Date(2026, 11, 31, 23, 59, 59)), 'matched');
  const after = new Date(2027, 0, 1, 0, 0, 0);
  assert.deepEqual(all(after), Array(6).fill('zero'));
  await f.save('hinge', 1, after);
  assert.equal(state('hinge', after), 'participated');
});

test('12: today label hides the target on first-ever days and once reached', async () => {
  const f = fixture();
  await f.open();
  const label = (p) => f.api.todayLabel(f.progress(p));
  assert.equal(label('squat'), '0 reps today');
  await f.save('squat', 1);
  assert.equal(label('squat'), '1 rep today');
  await f.save('squat', 4);
  assert.equal(label('squat'), '5 reps today');

  // Yesterday: target is the previous total + 1.
  await f.save('hinge', 1, f.api.addDays(thu, -1));
  assert.equal(label('hinge'), '0 of 2 reps today');
  await f.save('hinge', 1);
  assert.equal(label('hinge'), '1 of 2 reps today');
  await f.save('hinge', 1);
  assert.equal(label('hinge'), '2 reps today');
  await f.save('hinge', 1);
  assert.equal(label('hinge'), '3 reps today');

  // After a gap: reduced target, including a target of one.
  await f.save('vertical push', 1, f.api.addDays(thu, -3));
  assert.equal(label('vertical push'), '0 of 1 rep today');
  await f.save('vertical push', 1);
  assert.equal(label('vertical push'), '1 rep today');
});
test('13: upgrading adds notes without touching records; notes persist, edit, clear and export', async () => {
  const f = fixture();
  const originals = [
    { id: 'old', name: 'Deep, "slow" squat', pattern: 'squat', createdAt: iso, hidden: false },
  ];
  const prev = runtime(
    f.sql,
    process.env.SIXMOVES_PREVIOUS_DB
      ? fs.readFileSync(process.env.SIXMOVES_PREVIOUS_DB, 'utf8')
      : null,
  );
  await prev.initializeDatabase(originals);
  if (!process.env.SIXMOVES_PREVIOUS_DB) f.sql.exec('ALTER TABLE sets DROP COLUMN note');
  const columns = () =>
    f.sql
      .prepare('PRAGMA table_info(sets)')
      .all()
      .map((c) => c.name);
  assert.ok(!columns().includes('note'));
  f.sql
    .prepare('INSERT INTO sets VALUES (?,?,?,?,?,?,?,?,?)')
    .run('x', 'old', 8, 'band', 'Blue', iso, iso, 1, 1);
  const before = f.sql.prepare('SELECT * FROM sets').all();
  let data = await f.open();
  assert.ok(columns().includes('note'));
  assert.deepEqual(
    f.sql
      .prepare('SELECT * FROM sets')
      .all()
      .map((r) => ({ ...r })),
    before.map((r) => ({ ...r, note: null })),
  );
  assert.equal(data.movements.find((m) => m.id === 'old').name, 'Deep, "slow" squat');
  const csv = () => f.api.buildCsv(data.sets, data.movements);
  assert.ok(csv().split('\n')[0].endsWith(',timestamp_edited,note'));
  assert.ok(csv().endsWith(',true,true,'));

  const note = 'Cossack squat, "weighted"';
  const total = () => f.progress('squat').today;
  const reps = total();
  await f.api.persistSetPatch('x', { note });
  data = await f.open();
  assert.equal(data.sets[0].note, note);
  assert.equal(total(), reps);
  assert.ok(csv().endsWith(',true,true,"Cossack squat, ""weighted"""'));
  await f.api.persistSetPatch('x', { reps: 9 });
  assert.equal((await f.open()).sets[0].note, note);
  await f.api.persistSetPatch('x', { note: undefined });
  data = await f.open();
  assert.ok(!('note' in data.sets[0]));
  assert.equal(f.sql.prepare('SELECT note FROM sets').get().note, null);

  const entry = {
    id: 'n',
    movementId: 'category:squat',
    reps: 1,
    performedAt: iso,
    loggedAt: iso,
    heavy: false,
    timestampEdited: false,
  };
  await f.api.persistSet({ ...entry, note: 'line one\r\nline, two' }, '2026-12-31', []);
  await f.api.persistSet({ ...entry, id: 'n2' }, '2026-12-31', []);
  data = await f.open();
  assert.equal(data.sets.find((s) => s.id === 'n').note, 'line one\r\nline, two');
  assert.ok(!('note' in data.sets.find((s) => s.id === 'n2')));
  assert.ok(csv().includes('"line one\r\nline, two"'));
  assert.equal(f.api.EXAMPLES.squat.length, 6);
  for (const p of f.api.PATTERNS) assert.equal(f.api.EXAMPLES[p].length, 6);
});
