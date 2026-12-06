# The combined app: every Arete screen, and where it lives in Praxis

The first go condition for switching to one app (see `docs/adr/0004-arete-in-this-repo.md`): every screen, card and
chart Arete has today has a place in Praxis, works with real data, and is ticked here. One line each. The left side is
Arete as of 0.33 (then `arete/src/renderer/src`, now `src/components/progress/arete/`); the right side is where it goes in Praxis. Tick a line only when it is
built, checked against Arete with real data (look-only), and covered by a test or a release check.

Progress is its own zoom of the canvas: a glass side list on the left (Planning, Habits, Training, Sleep, Body, Food,
Reading, Connections, each with a one-line summary and a connection dot) and the section in a glass panel on the right,
with source chips under each section's title.

**Built (5.20):** each Arete section in Progress is Arete's own page, unchanged (`src/components/progress/AreteScreens.tsx`),
its calls going to the engine through `window.arete` (`areteWindow.ts`) and its styles scoped to `.arete-scope`
(now the `.arete-scope` part of `src/styles.css`). So every line below is there as Arete has it; `scripts/app-check/combined.mjs` opens each
section. A line is ticked once it has been compared with the installed Arete on real data in look-only. Known gaps:
what belongs to Arete's own window (its updater, backups, copy diagnostics, the Withings file import) answers "in
Praxis's Settings now" until step 6, and Habits still has Arete's own Sick today button until the one sick day (step 6).

**Moving in (step 7):** Settings › Arete in Praxis › **Move in** asks an Arete 0.34 or later to step aside (Praxis's
claim, Arete's owner file), copies its data in without keys, and Praxis then syncs Arete's side itself. Arete shows a
banner and changes nothing until "Use Arete again"; "Hand back to Arete" in Praxis does the same from this side. To check
before the switch:

- [ ] Move in on a copy of real data: Arete steps aside within a minute, Progress shows the same numbers, + Log works
- [ ] Paste the keys in Progress › Connections; Hevy, Concept2, Garmin and Withings sync from Praxis
- [ ] Use Arete again in Arete: Praxis only looks; move in again: Arete's newer data comes back in
- [ ] On the Mac: restore Praxis's backup; with Arete 0.34 (or none) there, Praxis claims again and syncs

## Habits (Arete: Habits tab, `HabitsPage.tsx`) → Progress › Habits

- [ ] Today: each of today's habits with its full and minimum version and one-click check-ins (`TodayCard`)
- [ ] Forming: every habit's strength, stage chip (Starting, Building, Sticking, Formed), repetitions left, and the
      stage key (`StrengthRow`, `StageChip`, `StageKey`)
- [ ] Keep these first: slipping, lapsed, restarting and fading habits, with restart small (today or next Monday) and
      retire, and Bring back for retired ones (`KeepingCard`, `KeepingRow`, `BringBack`)
- [ ] Recovery weeks banner (`RecoveryBanner`)
- [ ] Sick today / Not sick after all, and its banner (`SickDayButton`, `SickDayBanner`): one button for both apps
      (step 6)
- [ ] Recent wins: records and milestones (`WinsCard`), and the celebration when a habit is formed (`Celebration`)
- [ ] Formed shelf, flagged when a formed habit slips (`FormedShelf`)
- [ ] Up next queue, the suggested next habit, and Start with its days, time and length (`QueueCard`, `StartDialog`)
- [ ] Weekly review with suggestions, and For next week (`ReviewCard`)
- [ ] Habits in Todoist and Praxis: the `@habit` explanation and state (`TodoistCard`)
- [ ] Start with three habits, for an empty list (`StarterCard`)
- [ ] New habit / Edit habit: cue, time, full and minimum versions (`HabitEditor`)

## Training (Arete: Training tab with Log, Strength, Cardio, Plan, `TrainingPage.tsx`) → Progress › Training

Keeps the four sub-tabs.

- [ ] Log: active minutes per week against the 150–300 guideline and the goal line (`MinutesCard`)
- [ ] Log: active minutes goal (`ActiveGoalCard`)
- [ ] Log: log an activity by hand, and the history with delete (`ActivityLog`, `AddActivityForm`, `ActivityLine`)
- [ ] Strength: estimated one-rep max per exercise from Hevy, chart and stats (`StrengthCard`, `LiftChart`, `LiftStats`)
- [ ] Strength: where you're getting stronger: the front-and-back body figure (`StrengthGoals`, `BodyMap`)
- [ ] Strength: strength block goals, each with start, target, deadline, pace, chart and "a rep a session reaches it"
      (`GoalRow`, `GoalChart`)
- [ ] Strength: set up a strength block (suggested +10% block) and New goal / Edit goal (`SetupCard`, `GoalEditor`)
- [ ] Strength: weekly progression in Hevy: on/off, recovery has a say on/off, preview, apply, held for recovery, recent
      changes (`ProgressionCard`, `RecoveryLine`, `ChangeTable`)
- [ ] Cardio: rowing pace chart (`RowingPaceCard`, `PaceChart`)
- [ ] Cardio: aerobic fitness (VO2max) from 2,000 m tests against FRIEND percentiles, with How to test
      (`AerobicCard`, `TestProtocol`)
- [ ] Plan: weekly plan (`PlanCard` in Settings)
- [ ] Plan: training program, week N of M (`ProgramCard`)
- [ ] Plan: typical session length (`TypicalMinutesCard`)

## Sleep (Arete: Sleep tab, `SleepPage.tsx`) → Progress › Sleep

- [ ] Range picker: 30 nights, 90 nights, 1 year
- [ ] Last night against your goals and what it means for today (`Big`)
- [ ] The range's averages: nights at goal, last week's shortfall, Sleep Score, HRV, bedtime spread (`Stat`)
- [ ] Time asleep per night with the goal line (`SleepNightsChart`)
- [ ] Overnight HRV against Garmin's 7-day average (`HrvChart`)
- [ ] Fell asleep and Woke up against the bedtime and wake-up goals (`ClockChart`)
- [ ] By night of the week
- [ ] After hard training days
- [ ] Night by night table
- [ ] Your sleep goals: time asleep, asleep by, up at, with the last 30 nights against each, a streak, and the 30
      before (`SleepGoalsCard`)
- [ ] Sleep, week by week: time asleep, Sleep Score, HRV per week, last four full weeks (`SleepWeeks`, `SleepCard`,
      `SleepChart`)

## Body (Arete: Body tab, `WeightPage.tsx`) → Progress › Body

- [ ] Range picker: 3 months, 1 year, All
- [ ] Weigh-ins with the 7-day trend line and the weight goal's dashed line (`WeightChart`)
- [ ] Stats (`Stat`)
- [ ] Weight goal: a target by a date (`WeightGoalCard`)
- [ ] Add a weigh-in (`AddWeightForm`) and recent weigh-ins with delete (`WeightList`)
- [ ] Calories vs. weight: estimated daily burn over 21 days (`EnergyCard`)
- [ ] Import from Withings: the export ZIP or CSV (`WithingsImportCard`; needs a file picker from the desktop app)

## Food (Arete: Food tab, `FoodPage.tsx`) → Progress › Food

- [ ] Day picker and the day's meals by slot, with calories and protein ranges (`MealSlotCard`)
- [ ] Log a meal in plain words, estimated through Claude (Claude Code or an API key), retry when a number is missing
- [ ] From your grocery plan: today's planned meals not yet logged, Ate this, Skipped, More of this / Not again, the
      reasons, and the cookbook link (`FromPlan`)
- [ ] Delete a meal

## Reading (Arete: Reading tab, `ReadingPage.tsx`) → Progress › Reading

- [ ] The habit: reading sessions and tracking them as a habit (`TrackCard`)
- [ ] Now reading and Also reading, with Finish and Notes (opens the book's note in Obsidian) (`NowReading`, `BookRow`)
- [ ] A line worth keeping: a passage and page into the book's note (`KeepLine`)
- [ ] The plan: rounds of a novel and a nonfiction book, dates, "of 25", Read alongside (`PlanCard`)
- [ ] Round tools: move a round earlier or later, move its dates, start the next round early (`RoundTools`)
- [ ] Add a book (into a round, a new round, or off the plan), edit, move, delete; duplicates flagged
      (`BookEditor`)
- [ ] Search by title, series or theme (`SearchResults`)
- [ ] Tidy the plan
- [ ] Finished this year
- [ ] The vault folder box when Praxis's vault isn't set

## Connections (Arete: Settings › Connections, `SettingsPage.tsx`) → Progress › Connections

One row per service with its status (connected, last sync, its message) and a dot in the side list; source chips
under each section's title.

- [ ] Todoist: Praxis's own connection (Arete's key retired)
- [ ] Hevy API key (`KeyRow`)
- [ ] Concept2 Logbook token
- [ ] Garmin Personal API key and its expiry reminder (`GarminConnect`)
- [ ] Withings client id, secret and sign-in (`WithingsConnect`)
- [ ] Claude: Claude Code or an API key, for meal estimates (`ClaudeLine`)
- [ ] Obsidian vault (Praxis's)
- [ ] Sync now, and each sync's last result

## Settings (Arete: Settings) → Praxis Settings (step 6)

- [ ] Units and comparisons (lb/kg, age group, rowing level) (`FitnessCard`)
- [ ] Backups: one backup set holds both apps' data (`BackupCard`)
- [ ] Lighting: dropped (Praxis has its own living sky)
- [ ] App: open at login and updates: Praxis's own

## Week (Arete: Week tab, `WeekPage.tsx`) → Praxis Day and Week (step 6)

- [ ] The week's days: plan next to what happened, one-click check-ins (`DayColumn`, `WeekRail`) → Week recap
- [ ] Last night's sleep under each day (`DaySleep`) → Week recap
- [ ] Tiles for sleep, weight and active minutes that open their section (`AreaTiles`, `MiniStat`) → "This morning"
      on Day, and the Progress side list
- [ ] Training program progress, "week 5 of 12"

## The frame (Arete: sidebar, `App.tsx`)

- [ ] "Praxis last wrote N days ago": not needed in one app
- [ ] A newer copy from your other computer: Praxis's own backup chip covers both
- [ ] Update notice and Download on a Mac: Praxis's own
- [ ] Sync now: in Connections
