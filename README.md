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
- **Right-click Praxis on the taskbar** for Quick add, Brain dump, Shut down the day and Check for updates.
- **Fullscreen and zoom:** `F11` toggles fullscreen; `Ctrl +` / `Ctrl −` / `Ctrl 0` zoom. Praxis remembers
  both, plus the window's size and position.
- **Wide screens:** on an ultrawide (2200 px wide or more, e.g. a 5K2K monitor) the Day view shows your
  areas in a third column, and the timeline grows to fill the screen's height.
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
  Quick add, Brain dump, Shut down the day and Check for updates.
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
| `M` | Morning commit |
| `S` | Shut down the day |
| `G` | Progress |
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

## Nothing gets lost: "Needs a decision"

Overdue tasks don't pile up silently. A task moves into the **Needs a decision** tray (pinned at the
top of the Today list, with a counter in the header) when it is:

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
- **Fits a laptop (6.7)**: on Day, today's list runs the full height of the window at the left, with the sky and Your day beside it. In a window smaller than about 1800 by 960 (a 13-inch laptop) the record folds to a chip at the top right of the sky: the last seven days as bars and how much of the plan got done. Click it for the whole record; click away or press Esc to fold it.
- **Focus mode (F)**: hides everything except Now and the next three tasks. Press F again to see everything.
- **Readable type**: Atkinson Hyperlegible for text (designed for legibility) and Bricolage Grotesque for headings, bundled so they work offline.
- **Calm motion**: finishing a task fills the circle and folds the row away; the focus timer is a ring that fills. If Windows has "Show animations" turned off, Praxis stops animating too.

## Praxis and Arete

[Arete](https://github.com/Quasician/arete) measures training, food and weight; Praxis plans and runs the day. With both installed they share two small files on this PC, one written by each app, and each only reads the other's:

- **Arete writes** `%APPDATA%\Arete\bridge\arete-today.json`: its habits (with their Todoist tasks and minimum versions), today's workouts from Hevy, Concept2 and Garmin, and how many meals are logged. No weights, calories or meal descriptions.
- **Praxis writes** `%APPDATA%\Praxis\bridge\praxis-today.json`: today's blocks and their contexts, the day's energy, which tiny versions you did, and when it's waiting on a workout.

What that changes:

- **Workouts answer their blocks.** When a block for one of Arete's habits ends and a matching workout came in (same kind, started near the block), Praxis records it as done with the workout's real length and doesn't ask. If the workout hasn't arrived, Praxis asks Arete to sync, every 10 minutes for an hour. Since 5.8 (with Arete 0.23), Garmin activities such as walks, hikes and runs answer blocks too, and a block you answered before the workout synced keeps your answer (done or partly, and any reason you typed) but takes the workout's real length; skips stay as they are.
- **One owner per habit (5.13, with Arete 0.29).** Arete alone logs a habit and ticks off its Todoist task. While Arete is running, ticking one of its habits in Praxis (Done, its tiny version, a block's Done, or Skip) hands the tick to Arete through the bridge file; the task leaves your lists and Arete logs it and moves it on within about half a minute, so the two apps never both close it. If Arete hasn't acted in 10 minutes, Praxis ticks the task off itself. With Arete closed or older, Praxis ticks it off as before.
- **One tiny version.** An Arete habit's tiny version is its minimum from Arete (read-only in the morning commit), and doing it in Praxis logs the minimum in Arete instead of the full length.

- **The habit week in the weekly review (5.6).** Arete adds last week's habit review to its file (each habit's kept count, what slipped, its suggestions), and Praxis's weekly review shows it, so there's one weekly review. With Praxis running, Arete no longer adds its own "Arete weekly review" task.

- **Sick days, together (5.18, with Arete 0.32).** Take a sick day in either app and the other follows within about a minute: Praxis clears the day, Arete sets today's habits aside (no misses, no dip in strength) and skips their Todoist tasks. Taking it back in either app sticks too: each file says when the sick day last changed, and the later change wins.

- **A start card for workouts (5.4).** When a block for one of Arete's habits starts, its card shows the habit's stage and strength, the program week (for the program's own kind, like rowing), and today's session: for lifting, the Hevy routine's next targets beside what you did last time (the routine is the one named on a `Hevy routine: Upper A` line in the task's description, else the name after the colon); for anything else, today's length and your last session. The habit's minimum replaces "First 2 minutes".

- **Mornings that know how you slept (5.5).** With Garmin connected in Arete, the morning commit opens on Full or Low and says why under "How's today?": last night's sleep against your own average, your HRV status and yesterday's training. Picking another keeps yours. Slammed is never suggested; that's about your calendar.

- **Training in the weekly planner (5.14, with Arete 0.30).** Arete's file carries your last four weeks of training (time asleep, which training habits were scheduled, what you did and whether it was hard), its weekly plan and your training program. The week view shows each day's training under its header, marking a session as hard when that kind has usually been hard on that weekday, and a Training line with the program's week and up to three notes: two hard days in a row (counting a hard day just before the plan starts), a week with far more or fewer sessions than you've done lately, and, when your own history shows it clearly, how often you miss planned training after a short night. Praxis never moves a workout, since Arete owns habit tasks: change the plan in Arete. The one exception is a routine of a split you skip, which moves to a free weekend day (5.17). The history still counts from a file up to three days old, so the planner has it even when Arete hasn't run today.

- **When Arete goes quiet (5.16).** If Arete's file is there but hasn't changed in a day (Arete closed, failing to start, or removed), a small grey chip in the top bar says "Arete last wrote 3 days ago", because until it runs again Praxis ticks habit tasks off itself and the weekly planner has no training. Clicking it opens Connections; × puts it away until Arete writes again. It waits ten minutes after Praxis opens, so Arete starting a little later doesn't trip it. With no Arete file at all, nothing is said, and Connections lists Arete as optional.

- **A first look at Arete inside Praxis (5.20).** The two apps are becoming one. Settings › **Arete in Praxis** turns on a look-only Progress: a list of sections on the left (Planning, Habits, Training, Sleep, Body, Food, Reading, Connections), each with a line on where it stands, and the section on the right. Planning is Praxis's numbers; the rest are Arete's own screens, every chart and tool, in Praxis's look and lit like its sky. It reads a fresh copy of the Arete on this computer (database and settings, never keys) when Praxis starts and whenever Arete saves, and changes nothing: buttons that would change something say so. Off (the default), Progress is the Numbers panel.

- **Arete's side on Day and Week (5.21).** With Arete in Praxis on, Day's record panel opens with **This morning**: last night's sleep and HRV, the weight trend and today's calories, with Arete's readiness line. Week's look back adds sessions, sleep and weight. Arete's Sick today button in Progress takes Praxis's sick day, so there is one sick day for both.

- **One app (6.0).** Where Arete is installed, Arete's side is on by default (look-only until you move in). **Move Arete into Praxis** (the chip at the top, or Settings › Arete in Praxis › Move in) asks Arete 0.34 or later to step aside, copies its data in without its keys, and from then on Praxis syncs Hevy, Concept2, Garmin and Withings and looks after your habit tasks; paste your keys once in Progress › Connections. + Log appears in the top bar and one backup holds both apps' data. **Use Arete again** in Arete, or **Hand back to Arete** in Settings, and Praxis only looks again.
- **Sync now (6.2).** Settings › Connections and Progress › Connections each have Sync now: no waiting for the hourly sync.
- **Keys move over by themselves (6.1).** After moving in, Arete 0.35 or later hands its Hevy, Concept2, Garmin, Withings and Claude keys to Praxis within a minute, only over this computer, only the ones Praxis doesn't have, kept encrypted. Todoist's is never handed over.

- **Simply part of Praxis (6.5).** Arete's side is always on: no look-only mode, no moving in, and no Arete section in Settings. An old Arete app still installed on a computer steps aside each time Praxis starts; the first time, Praxis copies its data (never its keys) if it has none of Arete's yet, and takes the keys it hands over. Then you can uninstall it. The 5.16, 5.20 and 6.0 notes above describe how it worked before.

- **The whole day on Your day (6.7).** Along the bottom of Your day's sky: last night's sleep and when you woke, the day's meals (the grocery menu's plan with a dashed edge until you log the meal, then what you ate), the workouts you did at the times you did them and for as long, and tonight's bedtime. Breakfast never sits before half an hour after you woke. A session you logged without a time sits beside the heading instead. Hover any of them for the details.

## The block gate and the focus lock

- **The gate.** When a planned block starts, every screen is covered by a card until you choose: **Start** (a focus timer runs to the end of the block), **Move it** (15, 30 or 60 minutes later today) or **Skip it** (with a reason, kept in your record). It closes by itself when the block's time is over. Your other screens show a quiet note; the choice is on the screen your mouse is on.
- **The lock.** While a focus timer runs, the apps and sites you listed are out of reach: when one comes to the front it is minimised and covered by a card naming the block and the time left. By default that's **Firefox**, **Steam** (and any game installed through it) and **Reddit** in any browser. Everything else stays usable, so the work itself is never in the way. **Back to work** closes the card; unlocking early takes a minute's wait and typing "I'm choosing to stop", and it goes in the day's record.
- **Settings:** Settings › Reminders and focus → *Block gate and focus lock*: the gate on or off, only for blocks you committed to, the lock on or off, and the lists of apps (program names) and sites (words in a tab's title). The Now card shows what's locked while you focus. If a gate ever gets stuck, the tray menu has **Close the block gate**.

Windows only (the lock asks Windows which window is in front, through the same small helper the wallpaper uses). Ctrl+Alt+Del and the lock screen always work.

## Reminders that reach you

When you're deep in a full-screen app, Windows' Do Not Disturb hides ordinary notifications. So the desktop app shows its own small card at the top of the screen instead, on top of everything (full-screen apps too) and without taking your keyboard:

- **A heads-up** a few minutes before a planned block, then **when it starts** (Start focus, Already done, In 10 min).
- **When a focus timer runs out** (Done, +5 min, Stop timer).
- **Shut down the day** and **Wind down** at your evening times.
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

- **Morning commit (`M`, or it opens on your first visit each day).** You get today's plan with **3 committed** tasks
  (★, at most one Deep) and the rest as **bonus**. Swap any in or out, pick **the one that matters**, then **Commit**.
  A day you can win beats a day you can't.
- **Plans fill 60% of your free time**, not 80%. If you finished 80%+ of last week's commitments, plans get fuller.
  Under 50%, they get lighter. (Planner settings: *Fill free time*, *Commit to N tasks*, and the switches.)
- **The Now card** at the top of the Day view shows one task: what's happening now, else your next commitment.
  **▶ Start** runs a 25-minute timer, **✓** finishes, **↷** shows the next. In the desktop app, **⧉** pops it out
  into a small always-on-top window.
- **First steps.** Big or vague tasks stall because there's no obvious first move. In **Needs a decision**, ✦ *Suggest
  first steps* has Claude write a concrete 10–15 minute starting action for each stuck task. *Use it* turns the task
  into a milestone with that step on today. Brain dumps suggest first steps for big tasks too.
- **Clean up backlog with Claude** (⋯ menu): Claude reviews every open task and suggests Keep, Someday, Merge or
  Drop. You review, change anything, then apply. Dropped and merged tasks are completed and tagged @dropped, so
  nothing is lost.
- **Progress (`G`)** shows planned vs. done for the last 28 days, week by week, by effort, by area, and your shutdown streak.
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
- **Fresh start.** Come back after a couple of days away to a pile of overdue tasks, and Praxis offers one button:
  spread them over the next week (or park them in Someday). Missed repeating tasks are caught up the same way.
- **Skipping a routine (5.17).** A split keeps its days and its order: `Lifting: Upper A` on Mondays,
  `Lifting: Lower A` on Tuesdays, `Lifting: Upper B` on Thursdays, `Lifting: Lower B` on Fridays (each a `@habit` task
  repeating on fixed weekdays, its routine named on a `Hevy routine: …` line or after the colon, ending in a variant such
  as A, B or 2). Skip one and it moves to the coming weekend at its usual time: Saturday, or Sunday when Saturday
  already has a session (6.13: of any routine, so a lift never lands on a row's day). Both taken, or its own next day
  sooner? It just waits for that day. Nothing else moves, and the toast has an undo.
- **Less friction.** Notifications when a planned block starts (click to open the Now pop-out). **Ctrl+Alt+D**
  marks the Now task done from anywhere. **The one that matters** becomes p1 in Todoist for the day, so your phone
  shows it first; it goes back at shutdown.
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

## Shutting down the day

From 9 PM (change it in Settings › Reminders and focus) a **☾ Shut down the day** pill appears; or press `S` any time.
It takes two minutes:

1. **Done today:** everything you ticked off, repeating tasks included, and the time it took.
2. **Still open:** give each leftover a home: Done, Tomorrow, Next week, Someday or Drop (repeating
   tasks: Done, Tomorrow or Skip). **Spread over the week** puts them on the first days with room, so
   tomorrow doesn't overflow; **All to tomorrow** does what it says.
3. **Tomorrow:** what's on it, your calendar, and whether it fits in your free time.

Then **Close the day**. Nothing stays overdue by accident, so the Friday plan has less to clean up.

## Weekly planner

Press `W` (or click **Week**). On **Friday after work** Praxis opens a draft of next week by itself
(it catches up on Saturday or Sunday if you missed it). Midweek, the same view plans the rest of this week.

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

Switch to **Sky** (top of the window, or press `A`) for the bigger picture: click an area's part of the sky to open it.

- **Areas** group your Todoist projects into parts of your life (Career, Health, Hobbies, Home…).
  Praxis guesses them from your project names the first time; change them with **Edit areas**.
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
