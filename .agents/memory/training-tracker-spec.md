---
name: Training tracker spec constraints
description: Non-negotiable product rules and phased delivery plan for the Distributed Training Tracker Expo app
---

Source spec: attached_assets/Pasted--Distributed-Training-Tracker-Build-Prompt-Version-V202_1787611977807.txt (V20260824E).

**Phased delivery (user-mandated):** The delivered slice includes logging plus the approved Trends and Settings views. Still deferred: local notifications (queue of one-off triggers, max 64, no repeating triggers, rebuild only on current-time log or app open — NOT on backdated edits), heavy-session toggle, benchmarks, targets, and the remaining Progress, Interference, Time-of-day, and Volume reports.

**Data rules (user's, not changeable):** set is the atomic unit (no sessions table; heavy sessions derived from runs of `heavy` sets within 90 min); full datetime on every set; RIR 0–4 required (4 = "4 or more"); flag timestamp-edited sets (notification logic depends on it); every movement has exactly one of six fixed patterns, each with a fixed color (constants/patterns.ts); compound movements only, variation lives in the movement name — no variation/depth/style field. Load is either pounds or a named resistance band. Movement defaults only prefill new entries; the selected load is copied to each set so history cannot change retroactively.

**Phase 2 Progress amendment (user-mandated):** plot each distinct load as its own series for a movement. Bodyweight, each numeric pounds value, and each named resistance band are separate lines. Never pool them, because adding load would otherwise look like a performance drop.

**Current navigation and reporting rules:** exactly three visible tabs: Log, Trends, Settings. Trends uses local-calendar dates; the selected date anchors all reports. The 7/28-day windows end on the selected date and compare with the immediately preceding equal window. The cumulative report is raw reps by hour overlaid with the prior date, without normalization. Pattern coverage is the selected date's Monday–Sunday week and uses only six fixed-color lit/dark cells. Daily history always lists every set on the selected date, independent of report filtering.

**Log comparison rule:** comparisons are movement-scoped. Show today, ahead/behind yesterday through the same local clock time, and reps needed to beat yesterday's full-day total. Hide comparison copy when that movement has no yesterday data.

**Appearance rule:** System/Light/Dark is a persisted app preference and must apply across content, tab chrome, and modal navigation.

**Do not build:** streaks/XP/badges, exercise library, programs/coaching, isolation categories, general goal system, accounts/sync, start-stop workout as primary flow, repeating notification triggers.
