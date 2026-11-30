# Arete

A Windows desktop app that measures what daily practice adds up to: training, food and weight, in one place. It's the companion to [Praxis](https://github.com/Quasician/praxis).

In Aristotle's ethics, *arete* (excellence) isn't inborn. It's built through repeated action, *praxis*. Praxis plans and runs the day; Arete measures what those days are building.

## What it does

- **Habits:** each habit is an if-then plan (a cue and a time) with a full and a minimum version; the minimum still counts. A habit-strength score grows with each repetition and dips, rather than resets, after a miss ("never miss twice"). Each habit shows its stage (Starting, Building, Sticking, Formed) and roughly how many repetitions are left. A habit counts as formed at 90% strength while kept on at least 80% of its days for four weeks; formed habits get a celebration and stay on a Formed shelf, flagged if they slip. New habits wait in an *Up next* queue, and the next one is suggested once the newest has held for two weeks. Also: recovery weeks after repeated misses, a weekly review with suggestions, and a feed of records and milestones (with notifications). Practices such as meditation, stretching, art, music and piano count as habits but not as active minutes.
- **Habits from Todoist:** with a Todoist token, every task labelled `@habit` is a habit. Recurring tasks give its days, time and length; undated ones go in Up next; tasks named alike before a colon ("Lifting: Upper 1", "Lifting: Lower 1") are one habit. Ticking the task in Todoist or Praxis logs the habit; doing it in Arete, or a synced Hevy, Concept2 or Garmin workout, ticks the task. Arete makes no daily copies. A habit made in Arete gets one recurring `@habit` task in the Inbox.
- **Goals:** strength targets read from Hevy (estimated one-rep max for loaded lifts, reps for bodyweight lifts, seconds for holds), each with its starting number, raw target, deadline and pace. A front-and-back body figure fills in each muscle group as the goals that train it progress. A suggested block sets +10% on DB bench, Bulgarian split squat and DB Romanian deadlift, three more pull-ups, a 60-second dead hang and a 2-minute deep squat hold, from your own recent numbers.
- **Weekly progression in Hevy:** after each workout syncs, Arete sets the next targets in your Hevy routines with double progression: same weight and one more rep until every working set reaches the top of its range (6–10 for goal lifts, 8–12 otherwise), then one weight step heavier and back to the bottom. Bodyweight exercises add a rep, holds add 5 seconds. Only weights and target reps change, a copy of the routines is kept first, and there's a preview. Each goal shows when a rep a session would reach it. Off until you turn it on.
- **Week:** your weekly plan next to what actually happened, with last night's sleep from Garmin under each day (time asleep, Sleep Score, HRV, when you fell asleep and woke up) and a Sleep card beside it: the week's averages, the last 30 nights of time asleep against your goal, and fall-asleep and wake-up times against your bedtime and wake-up goals. Also one-click check-ins and progress through a training program ("week 5 of 12").
- **Tabs (0.22):** one per area, each with that area's latest numbers, trend, goal and history: **Week** (the days, plus a tile each for sleep, weight and active minutes that opens its tab), **Habits**, **Training** (Log, Strength, Cardio and Plan), **Food**, **Body** (weight, calories vs. weight, the weight goal, Withings), **Sleep**, and **Settings** (connections, units, lighting, the app).
- **Goals, where they belong:** sleep a night, bedtime and wake-up time on Sleep; active minutes a week on Training → Log; a target weight by a date on Body. Each draws a dashed line on its chart (weight trend, sleep, active minutes) showing where you should be.
- **Activity:** lifting imported from Hevy, rowing imported from the Concept2 Logbook, walks, hikes, runs and anything else you record on your Garmin watch, and anything else logged by hand. Includes a rowing pace chart.
- **Real minutes (0.23):** ticking a habit in Todoist or Praxis logs its planned length until the real session syncs; then the session from Hevy, Concept2 or Garmin replaces it with its real length (also for past days, when an activity comes in late). A workout recorded twice (a Concept2 row with the watch running, a Hevy workout logged as strength training on the watch) counts once, with Hevy's or Concept2's numbers: sessions of the same kind whose times overlap, give or take ten minutes, are one session. Garmin activities under two minutes are left out, and the watch's indoor-rowing distance never counts as a 2,000 m test.
- **Reading (0.24, editing 0.25):** the reading habit (sessions from your recurring reading task) and the reading plan from the Todoist **Reading List** project, one task per book: rounds of a novel and a nonfiction book, each with a start date (the task's date) and a finish-by date (its deadline). Finish a book here or in Todoist. Since 0.25 you can **add books** (into a round, a new round anywhere after the one you're reading, or off the plan) and **change the plan**: edit, move or delete a book, move a round earlier or later, or move a round's dates. Arete keeps the plan's shape: the round numbers and "of 25", each book's "Read alongside", and each round starting when the one before ends (untick "Later rounds move to follow on" to leave the dates alone). Only what changes is sent to Todoist, and finished books are never rewritten. Finish a round early and Arete offers to start the next one today and move the rest up. **Search** the plan by title, series or theme. **Duplicates:** adding a book that's already in the list (open, off the plan or finished; case, punctuation, a leading "The" and a subtitle don't matter) is flagged before anything is added, and needs a second press to add anyway. Changed the list by hand in Todoist? **Tidy the plan** puts the numbers, pairings and dates back in step.
- **A line worth keeping (0.26):** with an Obsidian vault set (Arete follows the one Praxis uses, or give its folder on the Reading tab), a passage you type on the Reading tab goes into that book's note in the vault's `Books` folder, under "Passages", with the page and the day. The note is made from the vault's `Templates/Book note.md` the first time; **Notes** on a book opens it in Obsidian; finishing a book fills in the note's finished day. Arete only makes or adds to notes in `Books`.
- **Keeping habits (0.27):** a habit missed twice in a row is *slipping* (formed ones too) and goes to the top of the Habits tab with its minimum as the way back. Nothing done for a week and it's *lapsed*: restart it small (a week of minimums, today or a fresh start next Monday; the quiet days are set aside as a break rather than counted as misses, and its Todoist tasks start repeating again from that day) or retire it on purpose (its tasks lose their date so Praxis stops planning them; the rules are kept, and **Bring back** restores them). Keep before you add: Up next won't start a new habit while any habit is slipping, restarting or fading. A lapse gets one notification, and so does the morning a restart begins.
- **Food:** meals described in plain words. Arete estimates calories and protein (with a range) from the description through Claude Code on this PC when it's signed in (your Claude subscription, the same way Praxis uses Claude; no tools, no files), or with an Anthropic API key as a fallback.
- **Weight:** weigh-ins with a 7-day trend line, so daily water swings don't hide the real direction. Import the ZIP that Withings emails you (Withings app → Profile → Settings → Export All Health Data); re-importing never duplicates readings. Or connect Withings in Settings (your own free Withings developer app's Client ID and secret, then one sign-in) and new weigh-ins sync every hour; the sign-in comes back through the `gh-pages` branch's callback page, since Withings won't redirect to localhost.

- **Sleep:** with Garmin connected, the Sleep tab also shows your sleep week by week (Monday to Sunday): time asleep per night, Sleep Score and overnight HRV, with the last four full weeks' averages.
- **Progress:** weekly active minutes against the 150–300 minute guideline, estimated one-rep max per exercise from Hevy, and VO2max estimated from Concept2 2,000 m tests (Concept2's formula) against men's FRIEND registry percentiles, with the test protocol.
- **Calories vs. weight:** estimated daily burn from what you logged and your weight trend over 21 days.
- **Garmin:** with your own Garmin Personal API key (made in Garmin Connect on the web, Settings → Personal API Key) saved in Settings, Arete reads your nights (sleep, Sleep Score, HRV and its status) and, since 0.23, your recorded activities (four weeks back the first time, then the last few days) every hour, and every 15 minutes between 5 and 11 in the morning until last night is in. From those and yesterday's training it suggests how Praxis's morning commit opens: Low after a short night with a hard day (a lower-body day, intervals, a hike or two hours of training), a very short night, or a short night with low HRV; otherwise Full. Sleep is compared with your own four-week average. Garmin's API doesn't say when a key runs out, so you give the date and Arete reminds you two weeks and three days before.
- **Sleep (0.21):** a page of its own, from your Garmin nights: last night against your goals and what it means for today, the range's averages (nights at goal, the last week's shortfall, Sleep Score, HRV, how much your bedtime moves), time asleep, overnight HRV against Garmin's 7-day average, when you fell asleep and woke, which nights of the week run short, sleep after hard training days, and every night in a table. 30 nights, 90 nights or a year. Since 0.22 the sleep goals (time asleep, bedtime, wake-up) are set there too, with how the last 30 nights went against each, a streak, and the 30 nights before for comparison.
- **Praxis:** with Praxis installed, each app writes one small file on this PC and reads the other's. Arete writes `%APPDATA%\Arete\bridge\arete-today.json` (habits with their Todoist tasks and minimum versions, today's workouts from Hevy, Concept2 and Garmin, how many meals are logged; no weights, calories or meal descriptions). Praxis answers a habit block from the real workout instead of asking, and shows each habit's minimum as its tiny version. For a workout block's start card the file also carries each habit's last session, the training program's week, and your Hevy routines' next targets beside your last sets (read again after each sync), with each routine's most pressing goal. From Praxis's file (`%APPDATA%\Praxis\bridge\praxis-today.json`), a tiny version done in Praxis logs the minimum here, and when Praxis is waiting on a workout Arete syncs early. Since 0.15 the file also says whether each sync (Hevy, Concept2, Todoist, Withings, Garmin) last worked, for Praxis's connections panel, and carries last week's habit review, which Praxis shows in its weekly review; while Praxis is running Arete skips its own "Arete weekly review" task.
- **Meals from the grocery plan:** the weekly grocery autopilot adds a Todoist task labelled `@arete-menu` to Groceries & Meals, one meal per line (`2026-12-04 | dinner | Miso-glazed salmon, rice, bok choy | 640 | 42`: date, slot, what, kcal, protein). The Food page lists today's planned meals not yet logged, each with an "Ate this" button that logs it with the plan's numbers. Ate something else? Log it as usual. Since 0.19 each planned meal also has Skipped, and once eaten, More of this / Not again: each is a comment on the menu task (`Arete: 2026-12-04 | dinner | … | up`), which the autopilot reads when it picks the next week. Since 0.20, after rating a meal you can tap why (Too bland, Too much work, Great leftovers, Loved the sauce, Too heavy, Not filling), the same choices as the cookbook; each tap is a `reason:` line on the menu task. The same box links to the cookbook on claude.ai.
- **Lighting:** colours follow the time of day, light from dawn through golden hour and dark at dusk and night, from sunrise and sunset times (or fixed light or dark).
- **App:** starts with Windows (can be turned off in Settings), and updates like Praxis: it checks at start-up, every half hour and whenever you come back to it (or on demand from the taskbar), downloads in the background, then installs right away if Arete is minimized, or asks Restart now / Later if you're using it (Later installs it the next time you quit).

Planned next: planned meals from the grocery rotation.

## Diagnostics

Arete keeps a log (`arete.log` in its data folder: startups, syncs, Todoist and Hevy changes, updates and errors, never keys, meals, weights or names). **Settings → App → Copy diagnostics** puts the version, settings (nothing private), counts and the recent log on the clipboard to paste into a chat when something goes wrong.

## Privacy

Everything stays on your PC, in Arete's data folder (`%APPDATA%\Arete`): the database (`arete.sqlite`), `settings.json`, and the bridge file for Praxis. API keys are encrypted with Windows' own protection (DPAPI, through Electron's `safeStorage`) and never reach the app's window. Nothing personal belongs in this repo, and `.gitignore` blocks common data and secret files as a safety net.

## Install and updates

Download `Arete-Setup-<version>.exe` from [Releases](https://github.com/Quasician/arete/releases), run it, then right-click Arete on the taskbar and choose **Pin to taskbar**. Installed copies check for new releases at start-up, every half hour and when you come back to Arete, and update themselves.

## Development

Requires Node 22.

```bash
npm install
npm run dev        # run with hot reload
npm test           # unit tests
npm run build      # typecheck and build
npm run dist:win   # build a local Windows installer (on Windows)
```

### Releasing

1. Bump `version` in `package.json` and push to `main`.
2. The **Release** workflow (the same steps as Praxis's) runs the tests and a build, then tags that version, builds the installer on Windows and publishes the release. A version that's already released is skipped, and a failed run can be re-run from the Actions tab.

## Stack

Electron with electron-vite; React, TypeScript, TanStack Query and Zustand in the window (matching Praxis); SQLite through sql.js (WebAssembly, so there's no native module to build) with Drizzle ORM; ECharts for charts; electron-builder and electron-updater for the installer and updates.

```
src/main/       Electron main process: window, database, settings, sync
src/main/sync/  Hevy and Concept2 importers, and mapping for Garmin activities
src/preload/    The bridge that exposes window.arete to the window
src/renderer/   The React app
src/shared/     Types and pure logic used by both sides
tests/          Unit tests (node --test)
```
