# Praxis

*Praxis (Greek): turning ideas into action.*

A desktop planner built on top of Todoist that connects the big picture
(life areas and milestones) to the small one (today's time blocks). Your
phone keeps using the Todoist app, and Praxis reads and writes the same tasks.

What changed in each version is in [CHANGELOG.md](CHANGELOG.md).

## Install

1. Download **Praxis-Setup-x.y.z.exe** from the [latest release](https://github.com/Quasician/praxis/releases/latest) and run it.
   Windows may say "Windows protected your PC" because the installer isn't code-signed: click
   **More info → Run anyway**.
2. Praxis opens in its own window. Paste your Todoist API token (Todoist → Settings →
   Integrations → Developer → Copy API token).
3. Right-click Praxis on the taskbar → **Pin to taskbar**.

From then on:

- **Updates install themselves.** Praxis checks GitHub Releases every 30 minutes (and when you bring
  the window up), downloads new versions in the background and asks to restart. If it's sitting in
  the tray, it just updates.
- **Right-click Praxis on the taskbar** for Quick add, Brain dump and Check for updates.
- **Fullscreen and zoom:** `F11` toggles fullscreen; `Ctrl +` / `Ctrl −` / `Ctrl 0` zoom. Praxis remembers
  both, plus the window's size and position.
- **Opens at login** (turn it off in the tray menu).
- **Closing the window keeps Praxis in the system tray**, so the hotkey keeps working. Quit from the tray icon.
- **Ctrl+Shift+Space** from anywhere opens Praxis with the quick-add box focused.

Your data stays on your computer in `%APPDATA%\Praxis` (`.env` holds the Todoist token,
`praxis.config.json` your settings, `praxis.history.sqlite` every day's record, your weekly reviews and your
letters). Nothing is sent anywhere except Todoist and your calendar links.

### On a Mac (5.19)

Praxis runs on an Apple Silicon Mac too, from the same code.

1. Download **Praxis-x.y.z-arm64.dmg** from the same [latest release](https://github.com/Quasician/praxis/releases/latest),
   open it and drag Praxis into Applications.
2. The Mac app isn't signed with an Apple Developer ID, so macOS won't open it the first time: open it once, then go to
   **System Settings → Privacy & Security** and click **Open Anyway** (once per download).
3. Paste your Todoist token; to bring your history and settings from Windows, use Backups → Restore (below).

What's different on a Mac:

- **It updates itself (6.5), its own way.** Apple's updater only takes signed apps, so Praxis checks GitHub on the same
  schedule, downloads the new version in the background, checks it against GitHub's checksum and that it is Praxis at
  that version with its signature intact, then swaps it in: right away if Praxis is only in the menu bar, otherwise it
  asks **Restart now** or **Later** (and updates when you quit). No **Open Anyway** again. It falls back to the old
  notice (**Download** the `.dmg` and drag it over the old one) when it can't: if Praxis was opened straight from the
  disk image or Downloads instead of Applications, or your account can't change Applications. **Praxis → Check for
  Updates…** in the menu bar checks now. Updating to 6.5 itself is the last download by hand.
- **The menu bar, not the tray.** Praxis's icon and menu sit in the menu bar at the top of the screen. Closing the
  window keeps Praxis running; click it in the Dock to bring it back, **⌘Q** to quit. Right-click it in the Dock for
  Quick add, Brain dump and Check for updates.
- **Keys use ⌘.** ⇧⌘Space quick add, ⌥⌘Q and ⌥⌘N capture, ⌘K the command bar, ⌘+/⌘−/⌘0 zoom, ⌃⌘F full screen.
  **Mark Now done is ⌥⇧⌘D**, because ⌥⌘D shows and hides the Dock on every Mac.
- **Windows only for now:** the living-sky wallpaper and locking apps and sites during a focus timer. The block gate
  works.
- Your data is in `~/Library/Application Support/Praxis`, Arete's side included (in its `arete` folder), as on Windows.

## Shortcuts

| Key | Action |
| --- | --- |
| `Q` or `/` | Quick add (Todoist's natural language works: "call landlord tomorrow 3pm #Errands p1") |
| `R` | Refresh |
| `P` | Plan my day (auto-fill free time) |
| `Enter` | Accept the proposed plan |
| `D` / `W` / `A` | Day / Week / Sky (your areas) view |
| `B` | Brain dump |
| `M` | Start the day (the morning routine) |
| `G` | Progress |
| `H` | Atlas (your hobbies) |
| `?` | All keyboard shortcuts (and the version you're on) |
| `Ctrl+Shift+Space` | Quick add from anywhere (desktop app) |
| `Ctrl+Alt+D` | Mark the Now task done from anywhere (desktop app) |
| `Ctrl+Alt+Q` | Send the clipboard to your Todoist Inbox from anywhere (desktop app) |
| `Ctrl+Alt+N` | Send the clipboard to your notes in Obsidian from anywhere (desktop app) |
| `F11`, `Ctrl +/−/0` | Fullscreen, zoom (desktop app) |
| `1` / `2` | Today / Inbox |
| `Esc` | Leave the input, or cancel a drag |

## Planning your day

- **Block time:** drag any task (from Today, Overdue or Inbox) onto the timeline. It snaps to 15 minutes and gets a 30-minute block unless it already has a duration.
- **Move:** drag a block up or down.
- **Resize:** drag a block's bottom edge.
- **Unschedule:** drag a block back onto the task list. It stays due today, just without a time.
- **Complete:** tick the circle on a block.
- **Edit in place:** click a task (in the list or on Your day) to change its name, notes, day, time, length, priority,
  project or repeat right there. Only what you changed goes to Todoist, with Undo. **Right-click** a task for the quick
  ones: Start now, Done, Today, Tomorrow, Next week, Someday, Skip today, Open in Todoist.
- The list leaves out the labels Praxis keeps for itself (@habit, @ctx-…, @someday, @milestone).

Every change saves the time and duration to Todoist, so your phone reminds you when a block starts.
Repeating tasks keep repeating: moving today's "every day at 7pm" only moves today's occurrence.
They can't be unscheduled, since the repeat rule needs a time.

## Auto-planning ("Plan my day")

Praxis can fill your free time for you, **hardest work first**:

1. **Free time** = your planning window (default 7:00 AM–9:30 PM), minus work hours on work days
   (default Mon–Fri 7 AM–3 PM, plus a 30-minute break after work), minus blocks already on the
   timeline, with 10-minute gaps. 20% of the free time is kept open on purpose.
2. **Candidates** = today's and overdue tasks without a time, plus the next step of your two
   nearest milestones.
3. **Ranking**: willpower first (`@deep` > unlabelled > `@light`), then priority, then how overdue.
   The hardest tasks get the earliest free slots; anything that doesn't fit is listed, not crammed in.
4. You get a **proposal** (dashed blocks). Drag them to adjust, drag one onto the list to leave it
   out, **Reshuffle**, or **Accept**, which saves everything to Todoist in one go.

With **auto** on (the default), Praxis proposes the plan the first time you open it each day.
Change any of this in **⋯ → Settings › Planner**. Settings has five sections (Connections, Look, Planner, Reminders and
focus, App and backups); each shows what you'd change, and the options you set once and leave are
folded underneath (click one open, or search and the matching ones open by themselves).

## One list for what needs you (6.15)

Everything that wants an answer from you sits in one list at the top of Today, most important first: how a planned
task went, what Praxis moved while you were behind, a day that was too full, a task that keeps getting pushed back,
tasks to decide on, and what's new after an update. The first one is open; the rest wait in a row above it, in plain
words, and a click on any of them answers it first. Nothing asks while a routine is open.

## Undo

Moving a task, giving it a time, finishing, skipping or dropping it, editing it, adding one, parking it in Someday,
breaking it down, accepting the day's plan or the week's, saving a brain dump, cleaning up the backlog: each shows a note
with **Undo** for ten seconds, and one click puts everything it changed back. A repeating task you finished or skipped goes
back to the date it was on (Todoist still counts that turn as done in its own history). Undoing something you added deletes
it, unless you have worked on it since. A task you have changed since, on your phone say, stays as you left it, and Praxis
tells you so. What Praxis moved by itself (catching up,
a day over its limit) keeps its undo on its card.

**⋯ → Recent changes** lists what you and Praxis changed in your tasks, newest first, up to the last hundred changes in 30
days, each with its own **Undo** for when the note is gone (`/` and "recent changes" opens it too). A habit can be undone
there on the day you ticked it. One that Praxis ticked off because its workout came in is listed without an Undo.

If Todoist can't be reached, what you do is kept on this computer, across restarts, and sent once it answers again. The top
bar says how many changes are waiting. A task that changed in Todoist meanwhile keeps Todoist's version.

## Nothing gets lost: tasks to decide on

Overdue tasks don't pile up silently. A task waits under **Needs you** as one to decide on when it is:

- **2+ days overdue**, or
- has **slipped 3+ times** (pushed to a later date while already due, including from your phone).

Tray tasks leave the normal list and the auto-planner until you decide. Choices are grouped by how stale
they are:

| Choice | What it does |
| --- | --- |
| **Today** | Due today, so the planner can place it |
| **Pick a day** | Tomorrow, this weekend, next week, or any date |
| **Someday** | Removes the date and tags `@someday`, parked on purpose (the Friday review resurfaces them) |
| **Break down** | Turns it into a `@milestone` with one small first step due today |
| **Done** / **Drop** | Drop completes it tagged `@dropped`, so it's recoverable in Todoist's completed list |
| **Skip to next** | For repeating tasks: closes the stale occurrence and moves to the next one |

Groups with 3+ tasks get a one-click **Move all to Someday** for backlog cleanup. Tasks that slipped
before rank higher in "Plan my day", so they stop sinking.

## Look and feel

Praxis is built to be easy on the eyes on a big monitor all day:

- **Theme**: follows Windows dark/light by default. Change it under ⋯ → Theme.
- **Warmer colors after 8 PM**: the screen shifts warmer in the evening so it's gentler before bed (on by default).
- **The sky**: the timeline is tinted by the time of day (dawn, daylight, golden hour, dusk, night), and the now line is a small sun. The Now card takes on the color of the current sky.
- **Fits a laptop (6.7)**: on Day, today's list runs the full height of the window at the left, with the sky and Your day beside it. In a window smaller than about 1800 by 960 (a 13-inch laptop) the record folds to a chip at the top right of the sky: the last seven days as bars and how much of the plan got done. Click it for the whole record; click away or press Esc to fold it. On any screen the record also folds to the chip while it has nothing new to say (no insight yet, no project behind, nothing from this morning), so the sky gets the room.
- **Focus mode (F)**: hides everything except Now and the next three tasks. Press F again to see everything.
- **Readable type**: Atkinson Hyperlegible for text (designed for legibility) and Bricolage Grotesque for headings, bundled so they work offline.
- **Calm motion**: finishing a task fills the circle and folds the row away; the focus timer is a ring that fills. If Windows has "Show animations" turned off, Praxis stops animating too.

## Arete inside Praxis

Arete, which measures training, food, sleep, weight and habits, is part of Praxis: its syncs (Hevy, Concept2, Garmin, Withings and its Todoist habit tasks) run inside Praxis, its data lives in Praxis's data folder (in its `arete` folder) and goes into the same nightly backup, and its screens are sections of **Progress**. There is no second app to install and no file passed between two apps. Its keys are pasted once in Progress › Connections; Todoist uses Praxis's own token. (Arete used to be a separate app, [Quasician/arete](https://github.com/Quasician/arete), now archived; CHANGELOG.md tells how the two became one.)

What Arete's side changes in the rest of Praxis:

- **Progress.** A list of sections on the left (Planning, Habits, Training, Sleep, Body, Food, Reading, Connections), each with a line on where it stands, and the section on the right. Planning is Praxis's own numbers; the others are Arete's screens, with every chart and tool, in Praxis's look. Connections shows each service's status and has **Sync now**.
- **This morning and + Log.** Day's record opens with last night's sleep and HRV, the weight trend and today's calories, with a readiness line. **+ Log** in the top bar logs a meal, a weigh-in, a session or pages read in plain words. Week's look back adds sessions, sleep and weight.
- **Workouts answer their blocks.** When a block for one of your habits ends and a matching workout came in (same kind, started near the block, from Hevy, Concept2 or Garmin), Praxis records it as done with the workout's real length and doesn't ask. If it hasn't arrived, Praxis syncs again, every few minutes for an hour. A block you answered before the workout synced keeps your answer (done or partly, and any reason you typed) but takes the workout's real length; skips stay as they are.
- **One owner per habit.** Ticking a habit in Praxis (Done, its tiny version, a block's Done, or Skip) logs it at once; its Todoist task leaves your lists and is ticked off at once, or once Todoist answers again. **Undo** takes the log back and puts the task back on its date. A turn you also ticked on your phone never costs the next one.
- **One tiny version.** A habit's tiny version is its minimum (read-only in the morning commit), and doing it logs the minimum instead of the full length.
- **A start card for workouts.** When a block for a habit starts, its card shows the habit's stage and strength, the program week (for the program's own kind, like rowing), and today's session: for lifting, the Hevy routine's next targets beside what you did last time (the routine is the one named on a `Hevy routine: Upper A` line in the task's description, else the name after the colon); for anything else, today's length and your last session. The habit's minimum replaces "First 2 minutes".
- **Mornings that know how you slept.** With Garmin connected, the morning commit opens on Full or Low and says why under "How's today?": last night's sleep against your own average, your HRV status and yesterday's training. Picking another keeps yours. Slammed is never suggested; that's about your calendar.
- **The habit week in the weekly review.** Last week's habit review (each habit's kept count, what slipped, its suggestions) is part of Praxis's weekly review, so there's one weekly review.
- **One sick day.** A sick day clears your day and sets today's habits aside (no misses, no dip in strength) and skips their Todoist tasks. Taking it back brings both back.
- **Training in the weekly planner.** Your last four weeks of training (time asleep, which training habits were scheduled, what you did and whether it was hard), the weekly plan and your training program feed the week view: each day's training under its header, a session marked hard when that kind has usually been hard on that weekday, and a Training line with the program's week and up to three notes: two hard days in a row (counting a hard day just before the plan starts), a week with far more or fewer sessions than you've done lately, and, when your own history shows it clearly, how often you miss planned training after a short night. The planner never moves a workout: change the plan in Progress › Training. The one exception is a routine of a split you skip, which moves to a free weekend day.
- **An old Arete app still installed** steps aside each time Praxis starts; the first time, Praxis copies its data (never its keys) if it has none of Arete's yet, and takes the keys it hands over. Then you can uninstall it.

### What Progress's sections hold

- **Habits:** each habit is an if-then plan (a cue and a time) with a full and a minimum version; the minimum still counts. A habit-strength score grows with each repetition and dips, rather than resets, after a miss ("never miss twice"). Each habit shows its stage (Starting, Building, Sticking, Formed) and roughly how many repetitions are left. A habit counts as formed at 90% strength while kept on at least 80% of its days for four weeks; formed habits get a celebration and stay on a Formed shelf, flagged if they slip. New habits wait in an *Up next* queue, and the next one is suggested once the newest has held for two weeks. Also: recovery weeks after repeated misses, a weekly review with suggestions, and a feed of records and milestones (with notifications). Practices such as meditation, stretching, art, music and piano count as habits but not as active minutes.
- **Habits from Todoist:** with a Todoist token, every task labelled `@habit` is a habit. Recurring tasks give its days, time and length; undated ones go in Up next; tasks named alike before a colon ("Lifting: Upper 1", "Lifting: Lower 1") are one habit. Ticking the task in Todoist or Praxis logs the habit; doing it in Progress, or a synced Hevy, Concept2 or Garmin workout, ticks the task. No daily copies are made. A habit made in Progress gets one recurring `@habit` task in the Inbox.
- **Goals:** strength targets read from Hevy (estimated one-rep max for loaded lifts, reps for bodyweight lifts, seconds for holds), each with its starting number, raw target, deadline and pace. A front-and-back body figure fills in each muscle group as the goals that train it progress. A suggested block sets +10% on DB bench, Bulgarian split squat and DB Romanian deadlift, three more pull-ups, a 60-second dead hang and a 2-minute deep squat hold, from your own recent numbers.
- **Weekly progression in Hevy:** after each workout syncs, Praxis sets the next targets in your Hevy routines with double progression: same weight and one more rep until every working set reaches the top of its range (6–10 for goal lifts, 8–12 otherwise), then one weight step heavier and back to the bottom. Bodyweight exercises add a rep, holds add 5 seconds. If you lift less than the weight Praxis set (in a session after it set it), it follows you down to what you lifted instead of waiting; a weight you set yourself in Hevy is left alone. Only weights and target reps change, a copy of the routines is kept first, and there's a preview. Each goal shows when a rep a session would reach it. Off until you turn it on. **Recovery has a say:** with Garmin connected, a poor night (under 5 h 30 of sleep or under 75% of your usual, or a bit short with HRV low) holds any step up in weight, and a short session after a poor night doesn't take your weight down; three poor nights in a row set the next targets one step under what you last lifted, once per run. The card shows last night and why a target waits, and the preview lists what was held. Without last night's sleep, step ups go ahead as usual; you can turn it off next to the progression switch.
- **Goals, where they belong:** sleep a night, bedtime and wake-up time on Sleep; active minutes a week on Training → Log; a target weight by a date on Body. Each draws a dashed line on its chart (weight trend, sleep, active minutes) showing where you should be.
- **Activity:** lifting imported from Hevy, rowing imported from the Concept2 Logbook, walks, hikes, runs and anything else you record on your Garmin watch, and anything else logged by hand. Includes a rowing pace chart.
- **Real minutes:** ticking a habit in Todoist or Praxis logs its planned length until the real session syncs; then the session from Hevy, Concept2 or Garmin replaces it with its real length (also for past days, when an activity comes in late). A workout recorded twice (a Concept2 row with the watch running, a Hevy workout logged as strength training on the watch) counts once, with Hevy's or Concept2's numbers: sessions of the same kind whose times overlap, give or take ten minutes, are one session. Garmin activities under two minutes are left out, and the watch's indoor-rowing distance never counts as a 2,000 m test.
- **Reading:** the reading habit (sessions from your recurring reading task) and the reading plan from the Todoist **Reading List** project, one task per book: rounds of a novel and a nonfiction book, each with a start date (the task's date) and a finish-by date (its deadline). Finish a book here or in Todoist: every book you haven't read has a **Finished** button, under Now reading, in the plan (click its round) and in the search, so a book read out of turn counts too. You can **add books** (into a round, a new round anywhere after the one you're reading, or off the plan) and **change the plan**: edit, move or delete a book, move a round earlier or later, or move a round's dates. Praxis keeps the plan's shape: the round numbers and "of 25", each book's "Read alongside", and each round starting when the one before ends (untick "Later rounds move to follow on" to leave the dates alone). Only what changes is sent to Todoist, and finished books are never rewritten. Finish a round early and Praxis offers to start the next one today and move the rest up. **Search** the plan by title, series or theme. **Duplicates:** adding a book that's already in the list (open, off the plan or finished; case, punctuation, a leading "The" and a subtitle don't matter) is flagged before anything is added, and needs a second press to add anyway. Changed the list by hand in Todoist? **Tidy the plan** puts the numbers, pairings and dates back in step.
- **A line worth keeping:** with an Obsidian vault set (the one Praxis uses), a passage you type in Reading goes into that book's note in the vault's `Books` folder, under "Passages", with the page and the day. The note is made from the vault's `Templates/Book note.md` the first time; **Notes** on a book opens it in Obsidian; finishing a book fills in the note's finished day. Praxis only makes or adds to notes in `Books`.
- **Keeping habits:** a habit missed twice in a row is *slipping* (formed ones too) and goes to the top of Habits with its minimum as the way back. Nothing done for a week and it's *lapsed*: restart it small (a week of minimums, today or a fresh start next Monday; the quiet days are set aside as a break rather than counted as misses, and its Todoist tasks start repeating again from that day) or retire it on purpose (its tasks lose their date so Praxis stops planning them; the rules are kept, and **Bring back** restores them). Keep before you add: Up next won't start a new habit while any habit is slipping, restarting or fading. A lapse gets one notification, and so does the morning a restart begins.
- **The week in review:** Praxis's weekly review gets the habits to keep first and a body line (active minutes, workouts, sleep, weight trend, food) for the same week. And while your computer is on, Praxis keeps one comment on your Todoist "Weekly review" task up to date with the week so far, which your Sunday recap on your phone reads; it says when it was last brought up to date.
- **Food:** meals described in plain words. Praxis estimates calories and protein (with a range) from the description through Claude Code on this PC when it's signed in (your Claude subscription as for brain dump; no tools, no files), or with an Anthropic API key as a fallback.
- **Weight:** weigh-ins with a 7-day trend line, so daily water swings don't hide the real direction. Import the ZIP that Withings emails you (Withings app → Profile → Settings → Export All Health Data); re-importing never duplicates readings. Or connect Withings in Progress › Connections (your own free Withings developer app's Client ID and secret, then one sign-in) and new weigh-ins sync every hour; the sign-in comes back through the `gh-pages` branch's callback page, since Withings won't redirect to localhost.
- **Sleep:** with Garmin connected, the Sleep section also shows your sleep week by week (Monday to Sunday): time asleep per night, Sleep Score and overnight HRV, with the last four full weeks' averages.
- **Calories vs. weight:** estimated daily burn from what you logged and your weight trend over 21 days.
- **Garmin:** with your own Garmin Personal API key (made in Garmin Connect on the web, Settings → Personal API Key) saved in Progress › Connections, Praxis reads your nights (sleep, Sleep Score, HRV and its status) and, your recorded activities (four weeks back the first time, then the last few days) every hour, and every 15 minutes between 5 and 11 in the morning until last night is in. From those and yesterday's training it suggests how the morning commit opens: Low after a short night with a hard day (a lower-body day, intervals, a hike or two hours of training), a very short night, or a short night with low HRV; otherwise Full. Sleep is compared with your own four-week average. Garmin's API doesn't say when a key runs out, so you give the date and Praxis reminds you two weeks and three days before.
- **Sleep:** a section of its own, from your Garmin nights: last night against your goals and what it means for today, the range's averages (nights at goal, the last week's shortfall, Sleep Score, HRV, how much your bedtime moves), time asleep, overnight HRV against Garmin's 7-day average, when you fell asleep and woke, which nights of the week run short, sleep after hard training days, and every night in a table. 30 nights, 90 nights or a year. The sleep goals (time asleep, bedtime, wake-up) are set there too, with how the last 30 nights went against each, a streak, and the 30 nights before for comparison.
- **Meals from the grocery plan:** the weekly grocery autopilot adds a Todoist task labelled `@arete-menu` to Groceries & Meals, one meal per line (`2026-12-04 | dinner | Miso-glazed salmon, rice, bok choy | 640 | 42`: date, slot, what, kcal, protein). The Food page lists today's planned meals not yet logged, each with an "Ate this" button that logs it with the plan's numbers. Ate something else? Log it as usual. Each planned meal also has Skipped, and once eaten, More of this / Not again: each is a comment on the menu task (`Arete: 2026-12-04 | dinner | … | up`), which the autopilot reads when it picks the next week. After rating a meal you can tap why (Too bland, Too much work, Great leftovers, Loved the sauce, Too heavy, Not filling), the same choices as the cookbook; each tap is a `reason:` line on the menu task. The same box links to the cookbook on claude.ai.

- **The whole day on Your day (6.7).** Along the bottom of Your day's sky: last night's sleep and when you woke, the day's meals (the grocery menu's plan with a dashed edge until you log the meal, then what you ate), the workouts you did at the times you did them and for as long, and tonight's bedtime. Breakfast never sits before half an hour after you woke. A session you logged without a time sits beside the heading instead. Hover any of them for the details.

- **Calorie and protein targets (6.14).** With a weight goal set (Progress › Body), Progress › Food shows today's calories and protein against a target, and the Food tile says how today stands. The calories are what you burn less what your goal's pace needs, re-worked each day from where your trend weight is now, so a slow week asks a little more of the weeks left. What you burn is measured from your logged meals against your weight once about two weeks are logged; until then it's a rough guess from your weight, and the line under the numbers says which. The pace is never faster than 1% of your weight a week (half that when gaining), and calories never go below 1,500 or more than 1,000 under what you burn. Protein is 1.8 g per kg of your goal weight while losing, of your weight now otherwise.

- **Sleep and training in the record (6.14).** What the record says (Progress › Planning, Your day's record, the weekly review) now looks across Arete's side too: how much of the plan you finish after a short night (under 6 hours, or well under your usual) against a good one, and on days you train against days you don't. Each line needs at least four days on both sides and a gap of 15 points or more. When short nights cost you and last night was one, the morning plan's commitments stop at what you usually finish on such days, and the morning commit says why.

## The block gate and the focus lock

- **The gate.** When a planned block starts, every screen is covered by a card until you choose: **Start** (a focus timer runs to the end of the block), **Move it** (15, 30 or 60 minutes later today) or **Skip it** (with a reason, kept in your record). It closes by itself when the block's time is over. Your other screens show a quiet note; the choice is on the screen your mouse is on.
- **The lock.** While a focus timer runs, the apps and sites you listed are out of reach: when one comes to the front it is minimised and covered by a card naming the block and the time left. By default that's **Firefox**, **Steam** (and any game installed through it) and **Reddit** in any browser. Everything else stays usable, so the work itself is never in the way. **Back to work** closes the card; unlocking early takes a minute's wait and typing "I'm choosing to stop", and it goes in the day's record.
- **Settings:** Settings › Reminders and focus → *Block gate and focus lock*: the gate on or off, only for blocks you committed to, the lock on or off, and the lists of apps (program names) and sites (words in a tab's title). The Now card shows what's locked while you focus. If a gate ever gets stuck, the tray menu has **Close the block gate**.

Windows only (the lock asks Windows which window is in front, through the same small helper the wallpaper uses). Ctrl+Alt+Del and the lock screen always work.

## Reminders that reach you

When you're deep in a full-screen app, Windows' Do Not Disturb hides ordinary notifications. So the desktop app shows its own small card at the top of the screen instead, on top of everything (full-screen apps too) and without taking your keyboard:

- **A heads-up** a few minutes before a planned block, then **when it starts** (Start focus, Already done, In 10 min).
- **When a focus timer runs out** (Done, +5 min, Stop timer).
- **Wind down** at the end of your day.
- **Time checks** every 90 minutes when nothing is planned and you've been at the computer the whole time, so hours don't vanish.

A card you don't answer shrinks to a small pill in the corner after 30 seconds and stays until you click it. Change all of this under ⋯ → Reminders…, including a soft chime and a "Show a test reminder" button. If you'd rather have normal Windows notifications, pick that there, and add Praxis to Windows' priority notifications so they get through. Games running in *exclusive* full screen draw over everything, including these cards; borderless/windowed full screen is fine.

## Calendar

Link your Google Calendar under **⋯ → Calendars…** and your events appear on the timeline;
"Plan my day" schedules around them (events marked *free* in Google don't block time).

1. In [Google Calendar settings](https://calendar.google.com/calendar/r/settings), click a calendar
   under **Settings for my calendars**.
2. Copy **Integrate calendar → Secret address in iCal format** and paste it into Praxis.

Praxis only reads the calendar. The link is a secret, so it's stored only in `praxis.config.json` on
this computer (never committed) and masked on screen. Changes in Google can take a few minutes to show.
Events that duplicate a Todoist task at the same time (from Todoist's own calendar sync) are hidden.

## Finishing more of what you plan

Praxis is built around one number: how much of what you plan actually gets done.

- **Two routines (6.15): the morning and Sunday.** Everything that used to be its own ritual is a step in one of them.
  - **Start the day (`M`, **Plan my day** or `P` before you've picked, or it opens on your first visit each day).** Back
    after days away to a pile of tasks, it starts with **Welcome back** (spread them over the next week or park them in
    Someday). Then you get today's plan with **3 must-dos** (★, at most one Deep) and the rest as **bonus**. Swap any
    in or out, pick **the one that matters**, then **Start**. A day you can win beats a day you can't.
  - **Your Sunday (⋯ → Your Sunday…, or the marker in the top bar when the review or the letter is waiting).** One step
    after another in one panel: **Look back** (the weekly review), **Your letter**, **Plan the week** (next week's board
    opens beside the panel; drag and Accept there) and **Tidy up** (Claude's backlog clean-up). Skip any step, or go
    back to one.
- **Plans fill 60% of your free time**, not 80%. If you finished 80%+ of last week's commitments, plans get fuller.
  Under 50%, they get lighter. (Planner settings: *Fill free time*, *Commit to N tasks*, and the switches.)
- **The Now card** at the top of the Day view shows one task: what's happening now, else your next commitment.
  **▶ Start** runs a 25-minute timer, **✓** finishes, **↷** shows the next. In the desktop app, **⧉** pops it out
  into a small always-on-top window.
- **First steps.** Big or vague tasks stall because there's no obvious first move. In the tasks to decide on, ✦ *Suggest
  first steps* has Claude write a concrete 10–15 minute starting action for each stuck task. *Use it* turns the task
  into a milestone with that step on today. Brain dumps suggest first steps for big tasks too.
- **Tidy up with Claude** (the last step of Your Sunday): Claude reviews every open task and suggests Keep, Someday, Merge or
  Drop. You review, change anything, then apply. Dropped and merged tasks are completed and tagged @dropped, so
  nothing is lost.
- **Progress (`G`)** shows planned vs. done for the last 28 days, week by week, by effort, by area, and your morning streak.
- **Learning.** Praxis notices when you actually finish Deep work and schedules Deep tasks there. Timed Now
  sessions teach it how long things really take, and plans use those durations.

## Low-energy and busy days

The smallest possible day should still count.

- **How's today?** The morning commit starts with *Full / Low / Slammed*.
  - **Low:** two commitments, light work, and Deep tasks only as a 10-minute **tiny version**.
  - **Slammed:** one small thing, and everything else due today is spread over the rest of the week.
- **Sick days.** Ill? Pick **Sick** next to *How's today?* (or **⋯ → Take a sick day**). The plan is cleared,
  today's one-off tasks move to the coming days where there's room (**Put them back** in the toast undoes that),
  "the one" goes back to its usual priority, and there are no reminders, block gate or rituals today. The day neither
  counts nor breaks a streak. A chip in the top bar says it's a sick day and offers **Not sick after all**, which
  brings the plan back (moved tasks stay where they went). With Arete, it sets today's habits aside too, and a sick
  day taken in Arete clears your day here (the chip then offers to move today's tasks).
- **Time away (6.6).** Going on a trip? **⋯ → Time away…** and pick your first and last day. Every day in it plans
  as a day off (no work hours), and your streaks step over those days the way they do a sick day. The same dialog
  lists your Arete habits, all ticked: the ticked ones rest while you're away (no misses, no dip in strength, and
  their Todoist tasks are skipped each day). A chip in the top bar says **Going away** in the week before and
  **Away until …** while you're away; click it to change the dates or say **I'm back**. The days you were already
  away stay away.
- **Tiny versions.** Claude writes a 2–5 minute version of your habits and Deep tasks ("Put on rowing shoes and
  row 5 minutes"). On low days the Now card offers **✓ Tiny**. For a repeating task it counts as done; a one-off
  stays open, but the day still counts.
- **Never miss twice.** The streak in the top bar counts days where you did a committed thing (tiny counts) or
  closed the day. One missed day is allowed, and the chip turns amber to say "keep it alive today". Two in a row ends it.
- **Catching up (6.13).** Fallen behind? The first time Praxis opens each day it sorts what was left on past days by one
  rule. A repeat that comes round often (daily, weekly, on set weekdays) counts as missed and waits for its next turn,
  at its usual time: doing it twice to make up for once would only pile today up. A turn earlier today whose time has
  gone is missed too, so nothing asks how a 6:30 AM row went at 9. Training is the same and is never doubled up: a
  missed lift waits for its own day next week. A repeat that comes round rarely (monthly, every few weeks), a bill, or
  anything that reads oddly stays on today, and a `@cook-day` task stays on its day. One-off tasks go to days with room
  over the next week, never past a day's limit; the first time, Praxis asks before it moves them (**⋯ → Planner
  settings** changes it later). One **Catch up** card at the top of Today says what was missed and when each comes
  round again, what's still to do today and where things went, with one **Undo** for all of it. The day's plan and the
  morning commit wait until you've said OK, so only one thing asks at a time.
- **Welcome back.** Come back after a couple of days away to a pile of overdue tasks, and the morning starts with one button:
  spread them over the next week (or park them in Someday). Missed repeating tasks are caught up the same way.
- **Skipping a routine (5.17).** A split keeps its days and its order: `Lifting: Upper A` on Mondays,
  `Lifting: Lower A` on Tuesdays, `Lifting: Upper B` on Thursdays, `Lifting: Lower B` on Fridays (each a `@habit` task
  repeating on fixed weekdays, its routine named on a `Hevy routine: …` line or after the colon, ending in a variant such
  as A, B or 2). Skip one and it moves to the coming weekend at its usual time: Saturday, or Sunday when Saturday
  already has a session (6.13: of any routine, so a lift never lands on a row's day). Both taken, or its own next day
  sooner? It just waits for that day. Nothing else moves, and the toast has an undo.
- **Less friction.** Notifications when a planned block starts (click to open the Now pop-out). **Ctrl+Alt+D**
  marks the Now task done from anywhere. **The one that matters** becomes p1 in Todoist for the day, so your phone
  shows it first; it goes back the next day.
- **Small rewards.** Confetti for the one that matters and for finishing every commitment. On Friday the Week view
  opens with a recap: what got done, commitments kept, your streak, best day and top wins.

## Brain dump (Claude)

Press `B` or click **✦ Brain dump**, and type everything on your mind, as messy as you like. Claude turns it into
tasks, each with a project, a date only if you implied one, a duration and an effort level (`@deep` / `@light`).
Nothing is added until you've reviewed the list: edit anything, untick what you don't want, then **Add**. Everything
goes to Todoist in one batch.

- **File my Inbox:** on the Inbox tab, Claude suggests a project, effort and duration for everything sitting
  there. Dates you already set are kept unless you change them.
- **Connecting Claude (⋯ → Claude…):** either
  - **your Claude subscription**, through [Claude Code](https://code.claude.com/docs/en/setup) on this computer: install it,
    run `claude` once and sign in, then click *Check again*. No key, nothing extra to pay; requests count against your
    plan's monthly allowance for scripted Claude Code use. Or
  - **an Anthropic API key** (pay-as-you-go; a dump costs well under a cent). Stored next to your Todoist token,
    never sent to the window.

## The evening (6.15)

There's no evening routine any more: what's left over is sorted the next morning, by the catch-up and Start the day.
From 9 PM a quiet **Tonight** note sits at the top of Today with Arete's side of the evening: your habits done today
and the ones still open (a tiny version in one click, a don't-miss-twice one first), what you ate against the day's
calorie and protein targets, when to be asleep (the earlier of your bedtime goal and enough time for your sleep goal
before your wake-up goal) and how long until you should start winding down, and tomorrow's training from your weekly
plan. **Wind down** still reminds you at the end of your day. Yesterday's "one that matters" goes back to its usual
priority the first time Praxis opens the next day.

## Weekly planner

Press `W` (or click **Week**). On **Friday after work** Praxis opens a draft of next week by itself
(it catches up on Saturday or Sunday if you missed it). Midweek, the same view plans the rest of this week.
The days get most of the window; the sky above them is a thin band with your projects' names.

- **A look-back strip** shows what each area got this week, and which ones went quiet.
- **Each day shows its capacity**: free time after work and calendar events, minus the slack you keep free.
- **The draft decides the day; each morning's plan picks the time.** It:
  - keeps everything already dated that week (repeating tasks are locked),
  - gives **every overdue task** a day (spread so no day passes 60% full), and parks ones overdue for
    60+ days in **Someday**,
  - schedules each milestone's next step and one task for each area that went quiet,
  - puts `@deep` tasks on the roomiest days, at most one per work day.
- **Resurfaced from Someday** offers your three oldest parked tasks; drag one onto a day to bring it back.
- Drag cards between days, into **Someday** (no date, tagged `@someday`) or **Didn't fit**, then **Accept**:
  every change goes to Todoist in one batch. **Redraft** starts over.

## Areas and milestones

Switch to **Sky** (top of the window, or press `A`) for the bigger picture: click an area's name in the sky, or
**Areas in detail**, to open the areas panel.

- **Areas** group your Todoist projects into parts of your life (Career, Health, Hobbies, Home…).
  Praxis guesses them from your project names the first time; change them with **Edit areas** in that panel.
  They're saved in `praxis.config.json` in this folder (kept out of git).
- Each area shows **time and tasks done this week**, a **7-day activity strip**, and a nudge when
  it has **gone quiet** for a week or more.
- **Milestones** are Todoist tasks labelled `@milestone`; their sub-tasks are the steps. Each one
  shows a progress bar, its target date (Todoist deadline), and the **next step** with a
  **Do today** button that puts it on today's list, ready to drag onto the timeline.
- Add milestones and steps right from the card; they're created in Todoist, so they're on your phone too.
- **Your goals in the Sky (6.9).** Beside your projects, a region called **Body and mind** holds your goals as
  constellations of their own: each strength goal and the weight goal (a star for each step from where you started to
  the target, lit the day you got there), the reading plan (a star per book), each habit still forming (a star for each
  tenth of the way to formed) and sleep (the last two weeks of nights, lit where you slept your goal). A goal off its
  pace shows like a late project; one you've reached rises into the Milky Way. Click one for its steps and **Open in
  Progress**, which goes to where it is kept.

## The Atlas: your hobbies as one island (6.23)

Switch to **Atlas** (top of the window, or press `H`) to see what to practise next. Each hobby (drawing, photography,
cooking, gaming, reading, piano, music creation, and rowing and exercise as the lake in the middle) is a region of one
island, and each small skill is a place on it, under mist until you prove it.

- **Proof, not points.** A place clears when there is something to show for it: open the place, say what you made or
  played, and **Hang it here**. Rowing and lifting places clear on their own from your synced workouts and weigh-ins
  (30 minutes steady, a squat at your bodyweight), as far as the gates you have opened. There are no points and no
  streaks.
- **What a proof uncovers.** The mist lifts off that place, the next one thins, one more is charted ahead, and about six
  places in ten hide a find. A skill two hobbies share is a **crossing**: proving one end clears both. A card lists what
  came out of the mist, and **See it on the island** shows it lifting.
- **Gates.** Each level ends at a wall with one door. Small proof clears places; only one finished piece, which you
  name, opens the gate, and nothing past a closed gate is charted. A wonder waits at the far end of every hobby.
- **Two in focus.** Pick up to two hobbies; **Next** then comes from those (the one left longest first). **Where you
  start** on a hobby's page counts the earlier levels as yours already.
- **Today's place is a task in your day.** **Add to today** on a place lights a lantern on it and puts it on today's
  list as a task with half an hour (in the project named for the hobby, or Hobbies, else your Inbox), so **Plan my
  day** gives it time. **Undo** takes the task back. Finish it in Day and the Atlas opens at the place, to hang what
  came of it.
- **Your own places.** Every hobby starts on the same breakdown. On a hobby's page, **Chart it with Claude**: say
  where you are and what you want to get good at, or paste a course outline, and Claude redraws the places ahead. You
  look them over on the hill first, and nothing changes until you **Keep these places**. A place you have proven keeps
  its name, and so does a skill two hobbies share; the lines, levels and gates stay where they are. **Back to the
  starting places** undoes it. What you type is sent to Claude, as a brain dump is, so Claude has to be connected.
- **A place fades** when it is the furthest you have got on its line and its newest proof is four months old: one new
  proof brings it back.
- **A living island.** It follows the real season and time of day, and it is grown once for you from a number it keeps,
  so it is always the same island. **This year's poster** shows it as it stands with the year's numbers, and replays
  the year's uncovering.

What you prove is kept with your settings, so it is in your backups.

## Backups (5.14)

Your settings and your whole history live in two files on this computer. **Settings → App and backups** copies them every night to
a folder you choose:

- **What's copied:** `praxis.config.json` (areas, calendars, planner and reminder settings) and `praxis.history.sqlite`
  (every day's record, weekly reviews and letters). **Not** your Todoist token or Claude key: they stay on this computer.
- **When:** the first time Praxis is running after 3 AM each day, plus **Back up now**. The copy is safe to make while
  you're using Praxis (one consistent snapshot of the database), and a half-made copy never counts as one.
- **Where:** a "Praxis backups" folder inside the one you choose, one dated folder per copy. A OneDrive or Dropbox folder
  gets them off this computer too (they're then in that cloud as well). Praxis touches nothing else in that folder.
- **How many:** the newest copy from each of the last 7 days, 4 weeks and 6 months; older ones are removed.
- **Restore:** pick a copy and type `restore` to confirm. Praxis checks the copy is whole first (each file against its
  checksum, and the database's own check), saves what you have now to `before-restore` in its data folder, then restarts
  on the restored data.
- **Between a PC and a Mac (5.19):** each copy says which computer made it (a random id, never its name), whether it's a
  Windows PC or a Mac, and which Praxis. Point both computers' backups at the same cloud folder. When it holds a copy your
  other computer made after anything on this one, a chip in the top bar ("Your Windows PC has newer data") and Settings →
  Backups offer it: restore it, or **Keep what's here**. Until you choose, this computer makes no copy of its own, so a Mac
  just set up can't bury your PC's settings under its empty ones. A copy made by a newer Praxis asks you to update first.
  After a restore, a vault folder the other computer had that isn't on this one is emptied and asked for again.

## Safety and errors

- **Links open only where they should.** Praxis hands a link to Windows only if it's a web page, an email address, an
  Obsidian note, a Spotify link or Windows' notification settings. Anything else (a file, a program, a script), from a
  task or from imported settings, is refused and noted in `praxis.log`.
- **Only Praxis's own code runs in its windows.** Every page carries a Content Security Policy: no scripts from
  anywhere else, no inline scripts, and pages only talk to Praxis's own server.
- **The installed app is locked down.** It can't be started as a plain Node runtime, ignores `NODE_OPTIONS` and
  debugger flags, and only loads its own checked `app.asar` (Electron fuses).
- **Errors are kept on this computer.** An error nobody caught (in the app, its server or a window), a window that
  crashed, or a load the policy blocked goes into `errors.log` in the data folder, scrubbed of web addresses, keys,
  email addresses, your user name and quoted text, and kept to the last 500 lines. **Copy diagnostics** includes how
  many there were and the last few. Nothing is sent anywhere.

## What's in it

- Overdue and Today tasks, sorted by time and then priority
- Inbox tab
- Project filter chips
- Complete a task with Undo
- Quick add (on the Today tab, tasks without a date get due today)
- Timeline with drag-to-schedule, move, resize and unschedule, side-by-side overlaps, and a "now" line
- Auto-refresh every 2 minutes and whenever you switch back to the window

## Development

Built with React + TypeScript (Vite), TanStack Query and Zustand; the local server and the
Electron shell are TypeScript too.

```
npm install
npm run serve     # build + run the server, then open http://localhost:4321 in a browser
npm start         # build + run the desktop app
npm run dev       # live-reloading UI (run `npm run serve` alongside for the API)
npm run typecheck
npm test          # the planner, the record, the weekly review, forecasts, settings upgrades (tests/)
npm run check:app # after a build: the release checks, clicking through the app (PRAXIS_CHECK_CHANNEL=chrome to use your Chrome)
npm run check:packaged # after `electron-builder --win --dir`: the packaged app's fuses, and that it starts with them
npm run dist      # build a Windows installer into release/
```

**Releasing:** bump `version` in `package.json` and push to `main`. GitHub Actions tags the commit,
builds the Windows installer and publishes the release; installed copies update within about half an hour.
Pushes that don't change the version are only checked, not released.

| Folder | What's in it |
| --- | --- |
| `src/` | The UI: `components/` (views and dialogs), `domain/` (planner, triage, areas, timeline layout), `data/` (Todoist queries and changes), `lib/`, `state/` |
| `server/` | Local server: Todoist relay, settings, calendar reader (`ics.ts`) |
| `electron/` | Desktop shell: window, tray, hotkey, open at login, auto-update |
| `.github/workflows/` | Build checks and the release pipeline |
