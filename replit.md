# SixMoves

A single-user iPhone app (Expo) for logging short sets of exercise scattered through the day. All data stays on the device in SQLite — no backend, no accounts.

## Run & Operate

- Workflow `artifacts/training-tracker: expo` — Expo dev server (restart via workflows, never `npx expo` directly)
- `pnpm --filter sixmoves run typecheck`
- `node --test tests/categories.test.cjs` from the app folder (runs the app SQL against real SQLite)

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
- Six permanent categories are stored with stable IDs. On upgrade add only missing category rows. Do not rename, hide or reassign old records. Deadlift is the display label for hinge. New saves have no exercise or load. The original movements, bands, loads and timestamps remain available for CSV; edit reps/time by original set ID.
- Trends shows all sets for the selected local date, a 14-day category participation grid and 7/28-day category averages (including days with no reps). Include hidden history in every calculation.
- Interval reminders are local one-off date-trigger notifications (never repeating). Settings: on/off, interval, daily window start–stop (start always before stop, default 7:00 AM–6:00 PM), weekends (default off). No auto-off. Each allowed day starts at the start time and repeats every interval until stop; a current-time log (`loggedAt`) inside a window restarts that window's countdown. The queue is rebuilt (cancel all, then schedule across upcoming allowed days, max 40) only on a current-time log, app open/foreground, or a settings change — never on set edits, backdating, or deletes. Reminder settings are a JSON value in SQLite `app_metadata` (`reminder_settings`); older shapes migrate to defaults. Content is fixed: "Time for a set" / "Get up and do a set.", default sound, badge 1, time-sensitive. Badge clears on app open and on logging. The Log pill opens Settings → Reminders.
- One saved rep earns a category check. Independently, suggest 1 initially, the last total + 1 on consecutive days, or half the last active total rounded up after a gap. Show the comparison using only saved sets for that category.
- Live saves record daily rewards atomically with each set: first, return, reduced target, improvement beyond the last active total, and all six participation checks. Edits and deletes update totals but never generate or reset rewards. Reduce Motion suppresses confetti.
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

Tapping one of six movement tiles opens a bottom sheet (`components/LogSheet.tsx`): reps, an optional per-set note, six example chips that fill the note, and Log. Closing the sheet discards the draft; a note never carries to the next set and never affects progress math. Each save is one row. Today lists all categories newest first with notes, notes are editable on the edit screen, and CSV export ends with a `note` column. Approved design: `attached_assets/SixMoves_Replit_V20261231A_*.pdf`.
Phase 2 (deliberately deferred by user): heavy-session toggle, benchmarks, two targets, reports.

## User preferences

- Build logging first and stop — user wants to use it for a week before the rest exists.
- No exercise library, no coaching, no goal system beyond the two specified targets, no accounts/sync.
- The progress celebrations (flash, haptics, confetti, full-screen message) and the participation checks are intentional features.

## Gotchas

- iOS caps pending local notifications at 64; repeating triggers are forbidden by the spec (queue of one-off triggers instead).
- Do not rebuild the notification queue on backdated/edited sets — only on current-time logs or app open.
- `expo-file-system` is imported via `expo-file-system/legacy` for `writeAsStringAsync`.
- `expo-sqlite` web preview requires `wasm` in Metro's asset extensions; native iOS uses the bundled module directly.
- The legacy AsyncStorage keys are intentionally retained after successful migration as a rollback backup, but all new writes go only to SQLite.

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
