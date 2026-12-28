# SixMoves

A single-user iPhone app (Expo) for logging short sets of exercise scattered through the day. All data stays on the device in SQLite — no backend, no accounts.

## Run & Operate

- Workflow `artifacts/training-tracker: expo` — Expo dev server (restart via workflows, never `npx expo` directly)
- `pnpm --filter sixmoves run typecheck`

## Stack

- Expo SDK 54 / expo-router, React Native, TypeScript
- `expo-sqlite` for on-device persistence and future report queries
- AsyncStorage is used only for legacy migration and backup cleanup; there is no backend or API server usage

## Where things live

- `artifacts/training-tracker/lib/types.ts` — data model (Movement, ResistanceBand, Load, SetEntry)
- `artifacts/training-tracker/lib/database.ts` — SQLite schema, indexed queries, legacy migration, and persistence
- `artifacts/training-tracker/lib/store.tsx` — TrainingProvider context, serialized mutations, and seed movements
- `artifacts/training-tracker/constants/patterns.ts` — the six fixed movement patterns and their colors
- `artifacts/training-tracker/lib/csv.ts` — raw CSV export of all set rows
- `artifacts/training-tracker/lib/calendar.ts` — date math and reporting semantics (daily averages and prior-window comparisons)
- Screens: `app/(tabs)/index.tsx` (Log), `trends.tsx`, `settings.tsx`, `app/set/[id].tsx` (edit modal)
- `artifacts/training-tracker/lib/reminders.ts` — interval reminders: settings shape, fire-time math, permission, scheduling (expo-notifications, local only)
- `artifacts/training-tracker/components/SetRow.tsx` — the one set-row component shared by the Log screen's Today list and the Trends daily history; change it in one place so both stay identical
- Source spec: `attached_assets/Pasted--Distributed-Training-Tracker-Build-Prompt-*.txt`

## Architecture decisions

- Sets are the atomic unit; no sessions table. Heavy sessions will be derived (runs of `heavy` sets within 90 min).
- Every set stores a full ISO datetime; `timestampEdited` is flipped whenever `performedAt` is changed after logging — future notification logic depends on this flag.
- Movements carry exactly one pattern from a fixed list of six; pattern colors are constant everywhere.
- Appearance preference (system/light/dark) is persisted via SQLite `app_metadata` and applied across the root stack.
- Trends shows unfiltered day history, a 14-day consistency grid grouped by pattern, then movement filters and 7/28-day average reps per calendar day (zeros included) vs the previous equal windows. All end on the selected date. The grid includes visible movements and hidden ones logged in the window; multi-movement groups show individual completion squares.
- Load is either pounds or a named resistance band. Movement defaults only prefill the logger; the chosen load is copied onto each set so later default changes never rewrite history.
- Resistance-band names are managed on the Settings screen and stored separately from historical set load values.
- Interval reminders are local one-off date-trigger notifications (never repeating). Settings: on/off, interval, daily window start–stop (start always before stop, default 7:00 AM–6:00 PM), weekends (default off). No auto-off. Each allowed day starts at the start time and repeats every interval until stop; a current-time log (`loggedAt`) inside a window restarts that window's countdown. The queue is rebuilt (cancel all, then schedule across upcoming allowed days, max 40) only on a current-time log, app open/foreground, or a settings change — never on set edits, backdating, or deletes. Reminder settings are a JSON value in SQLite `app_metadata` (`reminder_settings`); older shapes migrate to defaults. Content is fixed: "Time for a set" / "Get up and do a set.", default sound, badge 1, time-sensitive. Badge clears on app open and on logging. The Log pill opens Settings → Reminders.
- Movements have a `hidden` flag: hidden movements leave only the Log grid; Trends, CSV, Today list, and Settings still show them.
- Progress design philosophy: reward starting, returning, and improving. A missed day creates an easy chance to come back. A light day creates an easy chance to improve. Neither creates a debt.
- Log and the Trends grid share `lib/progress.ts` for local calendar days. **First time**: no earlier sets of that movement; finish with 1 rep. **Welcome back**: previous history but no set in the pattern the day before; finish with 1 rep. **Beat last time**: previous history and any movement in that pattern (even hidden) was logged the day before; exceed this movement’s own most recent earlier daily total by at least 1 rep. Each movement finishes independently.
- Celebrations fire only on a live log: one per movement per day when it becomes done, plus one "Every movement done today" overlay per day when every movement visible on the Log screen (≥2) is done. The flash names the completed mode ("First time!", "Welcome back!", "Beat last time!"). What fired is stored per local date in `app_metadata` (`celebrations_today`). Confetti is pure JS Animated; Reduce Motion skips confetti only.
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

Version 1.2.0 (iOS build 9): Select a movement and tap Log set. The button requires positive reps, locks while saving, and stays disabled for one second afterward. The header shows the movement’s most recent earlier local day and rep total (Yesterday, weekday for 2–6 days ago, month/day otherwise), using the shared progress lookup. No prior history means no extra line. Log shows today's sets newest first (tap to edit, new row flashes in its pattern color). Movement names wrap to two lines above progress; each pair of buttons shares a height.
Phase 1 (built): fast two-tap set logging from a fixed movement grid, prefilled last reps and optional default loads, chronological today view with running rep total, user-defined movements/bands, CSV export.
Phase 2 (deliberately deferred by user): heavy-session toggle, benchmarks, two targets, reports.

## User preferences

- Build logging first and stop — user wants to use it for a week before the rest exists.
- No exercise library, no coaching, no goal system beyond the two specified targets, no accounts/sync.
- The progress celebrations (flash, haptics, confetti, full-screen message) and the finished-button style are intentional features.

## Gotchas

- iOS caps pending local notifications at 64; repeating triggers are forbidden by the spec (queue of one-off triggers instead).
- Do not rebuild the notification queue on backdated/edited sets — only on current-time logs or app open.
- `expo-file-system` is imported via `expo-file-system/legacy` for `writeAsStringAsync`.
- `expo-sqlite` web preview requires `wasm` in Metro's asset extensions; native iOS uses the bundled module directly.
- The legacy AsyncStorage keys are intentionally retained after successful migration as a rollback backup, but all new writes go only to SQLite.

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
