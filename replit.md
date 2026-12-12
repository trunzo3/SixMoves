# SixMoves

A single-user iPhone app (Expo) for logging short sets of exercise scattered through the day. All data stays on the device in SQLite — no backend, no accounts.

## Run & Operate

- Workflow `artifacts/training-tracker: expo` — Expo dev server (restart via workflows, never `npx expo` directly)
- `pnpm --filter sixmoves run typecheck`

## Stack

- Expo SDK 54 / expo-router, React Native, TypeScript
- `expo-sqlite` for on-device persistence and future report queries
- AsyncStorage is read only for the one-time legacy migration; there is no backend or API server usage

## Where things live

- `artifacts/training-tracker/lib/types.ts` — data model (Movement, ResistanceBand, Load, SetEntry)
- `artifacts/training-tracker/lib/database.ts` — SQLite schema, indexed queries, legacy migration, and persistence
- `artifacts/training-tracker/lib/store.tsx` — TrainingProvider context, serialized mutations, and seed movements
- `artifacts/training-tracker/constants/patterns.ts` — the six fixed movement patterns and their colors
- `artifacts/training-tracker/lib/csv.ts` — raw CSV export of all set rows
- `artifacts/training-tracker/lib/calendar.ts` — date math and reporting semantics (window stats, hourly curve, pattern coverage)
- Screens: `app/(tabs)/index.tsx` (Log), `trends.tsx`, `settings.tsx`, `app/set/[id].tsx` (edit modal)
- `artifacts/training-tracker/lib/reminders.ts` — interval reminders: settings shape, fire-time math, permission, scheduling (expo-notifications, local only)
- `artifacts/training-tracker/components/SetRow.tsx` — the one set-row component shared by the Log screen's Today list and the Trends daily history; change it in one place so both stay identical
- Source spec: `attached_assets/Pasted--Distributed-Training-Tracker-Build-Prompt-*.txt`

## Architecture decisions

- Sets are the atomic unit; no sessions table. Heavy sessions will be derived (runs of `heavy` sets within 90 min).
- Every set stores a full ISO datetime; `timestampEdited` is flipped whenever `performedAt` is changed after logging — future notification logic depends on this flag.
- RIR is required (0–4, 4 = "4 or more").
- Movements carry exactly one pattern from a fixed list of six; pattern colors are constant everywhere.
- Appearance preference (system/light/dark) is persisted via SQLite `app_metadata` and applied across the root stack.
- Reports isolate period data locally (7/28 day sliding windows, hourly 24-hour overlap, and Mon-Sun pattern coverage).
- Load is either pounds or a named resistance band. Movement defaults only prefill the logger; the chosen load is copied onto each set so later default changes never rewrite history.
- Resistance-band names are managed on the Settings screen and stored separately from historical set load values.
- Interval reminders are local one-off date-trigger notifications (never repeating). The countdown anchor is the later of the last current-time log (`loggedAt`) and when reminders were turned on; the queue is rebuilt (cancel all, then schedule up to the stop time or midnight, max 40) only on a current-time log, app open/foreground, the toggle, or an interval/stop-time change — never on set edits, backdating, or deletes. Reminder settings are a JSON value in SQLite `app_metadata` (`reminder_settings`). Content is fixed: "Time for a set" / "Get up and do a set.", default sound, badge 1, interruption level time-sensitive. Badge clears on app open and on logging.
- Notification permission is requested only when the user first turns reminders on, never at launch.
- Phase 2 Progress series must group by movement and distinct load. Bodyweight, each pounds value, and each named band are separate series.

## App Store / EAS

- Display name, slug, URL scheme, and package name are all `SixMoves` / `sixmoves`. The folder `artifacts/training-tracker` and its workflow keep the old name (artifact id is immutable). The package name is `sixmoves` (not `@workspace/...`) at the user's request; artifact.toml filters use it.
- iOS bundle ID `com.iqmeeteq.sixmoves`, build number set in `app.json` (`ios.buildNumber`).
- `app.json` adds the Time Sensitive Notifications entitlement. The SDK 54 `expo-notifications` plugin (auto-applied even if not listed) always adds `aps-environment` and has no option to turn push off; the app itself never uses push.
- `artifacts/training-tracker/eas.json` has development / preview / production profiles. `appVersionSource` is `local`, so bump `ios.buildNumber` in `app.json` by hand before each App Store upload (`autoIncrement` is off).
- App icon is the user-supplied SixMoves design (1024x1024 RGB, no alpha — keep it that way for App Store).
- Splash is configured via the `expo-splash-screen` config plugin (not the legacy top-level `splash` key) with its own `splash-icon.png` on `#131417`; the icon's background is exactly `#131417`, so it blends seamlessly.
- `expo-router` plugin intentionally has no `origin` (the Replit default was removed before App Store submission).
- The `development` profile expects `expo-dev-client`, which is not installed yet.

## Product

Version 1.1 (built, build 3 adds interval reminders: on/off pill at the top of Log, interval and optional daily stop time in Settings): Log screen scrolls and lists today's sets (newest first, tap to edit, new row flashes in its pattern color); header total reads "N reps today"; each movement tile shows "N today" (name drops to one line when shown so tiles keep their size).
Phase 1 (built): fast two-tap set logging from a fixed movement grid, prefilled last reps and optional default loads, chronological today view with running rep total, user-defined movements/bands, CSV export.
Phase 2 (deliberately deferred by user): heavy-session toggle, benchmarks, two targets, reports.

## User preferences

- Build logging first and stop — user wants to use it for a week before the rest exists.
- No streaks/gamification, no exercise library, no coaching, no goal system beyond the two specified targets, no accounts/sync.

## Gotchas

- iOS caps pending local notifications at 64; repeating triggers are forbidden by the spec (queue of one-off triggers instead).
- Do not rebuild the notification queue on backdated/edited sets — only on current-time logs or app open.
- `expo-file-system` is imported via `expo-file-system/legacy` for `writeAsStringAsync`.
- `expo-sqlite` web preview requires `wasm` in Metro's asset extensions; native iOS uses the bundled module directly.
- The legacy AsyncStorage keys are intentionally retained after successful migration as a rollback backup, but all new writes go only to SQLite.

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
