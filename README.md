# Praxis

*Praxis (Greek): turning ideas into action.*

A desktop planner built on top of Todoist that connects the big picture
(life areas and milestones) to the small one (today's time blocks). Your
phone keeps using the Todoist app, and Praxis reads and writes the same tasks.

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
`praxis.config.json` your settings). Nothing is sent anywhere except Todoist and your calendar links.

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
Change any of this in **⋯ → Planner settings**.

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

## Look and feel (2.0)

Praxis is built to be easy on the eyes on a big monitor all day:

- **Theme**: follows Windows dark/light by default. Change it under ⋯ → Theme.
- **Warmer colors after 8 PM**: the screen shifts warmer in the evening so it's gentler before bed (on by default).
- **The sky**: the timeline is tinted by the time of day (dawn, daylight, golden hour, dusk, night), and the now line is a small sun. The Now card takes on the color of the current sky.
- **Focus mode (F)**: hides everything except Now and the next three tasks. Press F again to see everything.
- **Readable type**: Atkinson Hyperlegible for text (designed for legibility) and Bricolage Grotesque for headings, bundled so they work offline.
- **Calm motion**: finishing a task fills the circle and folds the row away; the focus timer is a ring that fills. If Windows has "Show animations" turned off, Praxis stops animating too.

## Praxis and Arete (5.3)

[Arete](https://github.com/Quasician/arete) measures training, food and weight; Praxis plans and runs the day. With both installed they share two small files on this PC, one written by each app, and each only reads the other's:

- **Arete writes** `%APPDATA%\Arete\bridge\arete-today.json`: its habits (with their Todoist tasks and minimum versions), today's workouts from Hevy, Concept2 and Garmin, and how many meals are logged. No weights, calories or meal descriptions.
- **Praxis writes** `%APPDATA%\Praxis\bridge\praxis-today.json`: today's blocks and their contexts, the day's energy, which tiny versions you did, and when it's waiting on a workout.

What that changes:

- **Workouts answer their blocks.** When a block for one of Arete's habits ends and a matching workout came in (same kind, started near the block), Praxis records it as done with the workout's real length and doesn't ask. If the workout hasn't arrived, Praxis asks Arete to sync, every 10 minutes for an hour. Since 5.8 (with Arete 0.23), Garmin activities such as walks, hikes and runs answer blocks too, and a block you answered before the workout synced keeps your answer (done or partly, and any reason you typed) but takes the workout's real length; skips stay as they are.
- **One owner per habit (5.13, with Arete 0.29).** Arete alone logs a habit and ticks off its Todoist task. While Arete is running, ticking one of its habits in Praxis (Done, its tiny version, a block's Done, or Skip) hands the tick to Arete through the bridge file; the task leaves your lists and Arete logs it and moves it on within about half a minute, so the two apps never both close it. If Arete hasn't acted in 10 minutes, Praxis ticks the task off itself. With Arete closed or older, Praxis ticks it off as before.
- **One tiny version.** An Arete habit's tiny version is its minimum from Arete (read-only in the morning commit), and doing it in Praxis logs the minimum in Arete instead of the full length.

- **The habit week in the weekly review (5.6).** Arete adds last week's habit review to its file (each habit's kept count, what slipped, its suggestions), and Praxis's weekly review shows it, so there's one weekly review. With Praxis running, Arete no longer adds its own "Arete weekly review" task.

- **A start card for workouts (5.4).** When a block for one of Arete's habits starts, its card shows the habit's stage and strength, the program week (for the program's own kind, like rowing), and today's session: for lifting, the Hevy routine's next targets beside what you did last time (the routine is the one named on a `Hevy routine: Upper A` line in the task's description, else the name after the colon); for anything else, today's length and your last session. The habit's minimum replaces "First 2 minutes".

- **Mornings that know how you slept (5.5).** With Garmin connected in Arete, the morning commit opens on Full or Low and says why under "How's today?": last night's sleep against your own average, your HRV status and yesterday's training. Picking another keeps yours. Slammed is never suggested; that's about your calendar.

Nothing changes without Arete: Praxis works exactly as before.

## Done on the focus timer (5.1.3)

- **"Done" on the focus timer's reminder ends the session too**, the same as pressing Done in Praxis: the task is ticked off, the timer is cleared, and how long it took is kept. It used to leave the timer set, so after a restart (an update, say) the same reminder came back.

## Done means done (5.1.2)

- **"Done" on a reminder ticks the task off, every time.** Pressing Done on a "Block ended" reminder used to wait for Praxis to save how the block went before ticking the task off in Todoist. When that save failed (a settings file over 1 MB, for one, which Praxis wouldn't accept back), nothing happened at all. Now the two happen side by side: the task is ticked off even if the record can't be saved, and settings can grow well past 1 MB.
- **A reminder for a task that isn't in today's list** (it just refreshed, or the task was added after the list was read) now looks the task up in Todoist instead of doing nothing.
- **If a reminder's button can't finish the job, you're told**, with a Windows notification when Praxis is out of sight.
- **⋯ → Copy diagnostics** now includes how big the settings file is, and the log records which reminder button you pressed.

## The living sky (5.1)

**5.1.4:** your year along the horizon runs the full width of the screen, each month's name centred on its own stretch, with "Today" marking the band's bright right end (constellation names step aside for it).

**5.1.2:** the moving sky now lines up exactly with your screen (a frameless window's invisible border had pushed it about 10 px right, showing a strip of the still picture down the left edge); each project's constellation shows its name; and your year along the horizon fills in from Todoist's record of what you finished over the last year (fetched once a day), not only from when Praxis started counting.

**A new wallpaper scene, replacing the city.** Your mottos now sit on a living sky, drawn at your screen's own resolution (sharp on a 5K2K screen), with nothing painted and nothing to download:

- **The light follows the real sun and moon here**, timed from today's sunrise and sunset. The sun and moon travel one arc across the sky and leave glowing trails, gold for the sun and silver-blue for the moon; each part of a trail fades over eight hours, so it's gone before the other one gets there.
- **The real stars over Milpitas** come out at night, where they actually are (looking south): Pegasus and the Pleiades on a November evening, Orion later, Leo before dawn. The moon shows its real phase.
- **The real weather**: clouds lit by the time of day (white at noon, peach and lilac low in the sky, moonlit at night), fog lying over the hills, rain or snow falling, the wind drifting the clouds.
- **Your projects are gold constellations**, a star lit for each finished step, with how far along each one is ("3 / 5"). Names still never appear on the wallpaper.
- **Your last year glows along the horizon**: one star for each thing you finished, oldest on the left and today on the right, with finished project steps as larger gold stars. A busy month is a bright stretch; a quiet one shows as a gap.
- **The motto** is the lettering from your motto picture, sized to fit between the stars and the horizon: long mottos shrink a little instead of running into anything.
- **No more lag when switching windows.** The moving wallpaper used to redraw the whole 5K picture twelve times a second, and pausing and resuming it (as you switched in and out of full-screen apps) could leave several redraw loops running at once. The sky draws one picture a minute and holds still in between; falling rain or snow is a ready-made layer the graphics card slides along. The city and valley's moving version also can't stack loops any more.

The city kit folder isn't used any more (Praxis never changed it, so it's still there).

**5.1.1** removes the city's and the valley's code and the valley's built-in artwork (the app download is about 5 MB smaller), and the wallpaper's old picture files in Praxis's folder are tidied away. The notes below from 3.4 to 4.4 describe those retired scenes; the parts about mottos, your projects as constellations, the real weather, the shooting star and the aurora carry on in the sky.

## Your day, as it happened (5.0)

- **Plan next to what happened.** Finished blocks stay on the day in their place, ticked (with how long they really took, when you said). A block you moved once its time had come leaves a faint dashed outline: "Moved to 4:30 PM →" (or "Moved off today"). A block you skipped is struck through and hatched, with your reason on hover; one you partly did is half-filled. Praxis keeps a light trace of where each block sat in the day's record to draw this.
- **One thing asks at a time.** The check-in when blocks end, the note about yesterday's leftovers and what's new take turns in one spot at the top of Today, most important first, and wait while a ritual is open. Several blocks that ended while you were away are asked about in one card. On the desktop, reminders take turns too: one at a time, gentle ones (heads-ups, check-ins, time checks) at least 90 seconds apart, and nothing while the block gate is up.
- **Command bar.** Press **/** (or **Ctrl+K**) and type what you want: "move groceries to 4", "push the report 30 min", "skip gym, too tired", "done laundry", "focus on taxes for 45 min", "add call mom tomorrow", "plan my day". Most sentences are read right in Praxis; anything else goes to Claude when you've added a key. Each change has **Undo**; when two tasks match, it asks which one.
- **One settings page** (⋯ → Settings…): Look, Planner, Reminders, gate and lock, Calendars, Wallpaper, Claude, and App and help, with a search box ("lock", "theme", "shutdown"…).
- **What's new** after an update is a short card in the app (a few lines per version), from the "Updated to …" chip or Settings → App and help.
- **Checks on the real desktop app.** Besides the browser checks, the release now starts the actual Electron app against the stand-in Todoist: a block starting opens the gate on every screen, and skipping it lands in the record (on Windows, the focus lock covers a locked app too). It already caught a bug: two changes saved at the same moment could overwrite each other (fixed: saves now go one at a time).

## The block gate and the focus lock (4.7)

- **The gate.** When a planned block starts, every screen is covered by a card until you choose: **Start** (a focus timer runs to the end of the block), **Move it** (15, 30 or 60 minutes later today) or **Skip it** (with a reason, kept in your record). It closes by itself when the block's time is over. Your other screens show a quiet note; the choice is on the screen your mouse is on.
- **The lock.** While a focus timer runs, the apps and sites you listed are out of reach: when one comes to the front it is minimised and covered by a card naming the block and the time left. By default that's **Firefox**, **Steam** (and any game installed through it) and **Reddit** in any browser. Everything else stays usable, so the work itself is never in the way. **Back to work** closes the card; unlocking early takes a minute's wait and typing "I'm choosing to stop", and it goes in the day's record.
- **Settings:** ⋯ → Reminders → *Block gate and focus lock*: the gate on or off, only for blocks you committed to, the lock on or off, and the lists of apps (program names) and sites (words in a tab's title). The Now card shows what's locked while you focus. If a gate ever gets stuck, the tray menu has **Close the block gate**.

Windows only (the lock asks Windows which window is in front, through the same small helper the wallpaper uses). Ctrl+Alt+Del and the lock screen always work.

## In step with Todoist, and how each block really went (4.6)

- **Real-time sync.** Praxis looks at Todoist's activity log every 30 seconds and refreshes the moment anything changed, wherever you changed it (a tick on your phone or on the web shows here within a minute). Everything also refreshes every two minutes, now even while the window is hidden behind others or minimised, and straight away when the computer wakes, the network comes back or you bring the window up.
- **Done today.** At the bottom of Today, what you finished today, here or anywhere else, ticked and greyed (click the heading to fold it away).
- **Better actuals.** When a planned block ends, a small card at the top of Today asks how it went: **Done** (ticks it off in Todoist), **Partly** or **Didn't happen**, then how long it really took (or how long you put in). The desktop reminder asks too (⋯ → Reminders → "When it ends, ask how it went"). A done block's real length teaches Praxis how long that kind of task takes, like a timed focus session, and the record counts the real hours, including the time you put into a block you only partly did.

- **Plans don't undo your phone.** Just before a plan is saved (Accept, or Commit in the morning ritual), Praxis looks at its tasks again and leaves out any that were finished, deleted or moved past today in the meantime. Before, a repeating task ticked off on your phone while the plan was open got its next date pulled back to today.

The release checks now tick a task off "on your phone" and wait for Praxis to show it as done, tick one off while the morning plan is open and make sure the commit leaves it alone, and answer a block's check-in.

## Overlapping blocks (4.5)

Tasks and events that overlap now show clearly everywhere:
- **The edge strip** (top of the screen): overlapping blocks share the line in lanes instead of painting over each other, and the hover card names every block on now, next and under the pointer (two by name, then "+N more").
- **Reminders**: blocks that start together come as one reminder naming all of them ("Write the report + 1 more · Also starting: Call the bank"). Before, only the first was shown and the others were lost.
- **The canvas**: the day along the bottom gives its room to the blocks (its own sky is a thin band there), so four rows of overlapping blocks fit.
- **The tray tooltip** counts the blocks starting next ("next: Write the report (+1) at 2:00 PM").

The release checks now include overlapping blocks.

## The canvas is the default; the city is the wallpaper (4.4)

Praxis opens on the one canvas. The four tabs are still there: untick ⋯ → **One canvas** to go back to them (and tick it to return). The valley wallpaper is retired: the wallpaper is the city, and a wallpaper that was set to the valley moved to the city with this update. (Some of the notes below, from 3.4 to 3.7, describe the valley; the city does the same things.)

## One place for the rituals, and safer releases (4.3)

**The ritual panel.** The morning commit, the shutdown, the weekly review, the Sunday letter, Needs a decision, the backlog cleanup, the fresh start and the leftovers question now open in one panel docked at the right, one at a time, instead of as pop-ups over everything: your day stays in view beside it (and you can drag blocks while the morning commit is open). Esc or × closes it. **One marker** in the top bar shows what's waiting (the shutdown in the evening, the review on Sunday, your letter, decisions to make), in place of the evening pill and the cards at the top of the list; the panel's top line offers whatever else is waiting.

**Safer releases.**
- Before any release is published, GitHub runs the app against a stand-in Todoist and clicks through it in a real browser: the day, week, sky and progress views, the morning commit, the weekly review, the shutdown and the canvas (`npm run check:app`).
- The settings file now carries a version number, and a new release upgrades an older file in tested steps before anything reads it (`server/migrate.ts`). A settings file that can't be read is moved aside, never overwritten.
- **⋯ → Copy diagnostics** copies Praxis's version, its settings (nothing private: no tokens, calendar links or task titles) and the last 200 lines of its log, to paste into a chat when something's wrong.

## Forecasts and a clearer Progress (4.2)

**Forecasts.** Once two of a project's stars are lit, Praxis says when it finishes at the pace you've been lighting them: on the constellation ("Dec 9 at this pace"), in its card, and in the weekly review. The pace comes from its recent stars measured up to today, so a quiet spell pushes the date out. A project that would finish more than a week past its deadline is called out in the record and gets its own group in the weekly review ("moving, but too slowly for its deadline"), with the same three choices as a stalled one.

**Progress** (the Numbers panel in the canvas) now opens with what the record says, in words, followed by how Praxis plans for you, three tiles for this week, and the charts folded away below (they stay open if you open them). Finished work is green; work outside the plan is a quiet grey.

## One canvas (4.1)

The default since 4.4; untick ⋯ → **One canvas** to go back to the tabs.

The four tabs become one screen. The sky is the backdrop, lit by the real time of day (night, dawn, day, golden hour, dusk) over a mountain landscape, with your projects as constellations in it: by day they're drawn like a star chart, dark lines and white stars, so they still read on a blue sky. Today's list and the Now card sit at the left, **the record** (what Praxis has learned, today's limit, stalled projects, the last seven days) at the right, and your day along the bottom.

**Day, Week and Sky** are zoom levels of the same screen: Week puts the week planner along the bottom, Sky gives the whole screen to your constellations (click an area's name for its details). **Numbers** pulls the full Progress page in from the right; Esc puts it away. In the canvas the sky sets light or dark, so the Theme setting applies to the tabs only.

## The feedback loop (4.0)

Praxis already kept each day's plan and what got done. 4.0 reads that record in hours and by time of day, plans around it, and asks you once a week what to do about projects that have stopped moving.

**The record.** Each planned block now remembers its length and when it was due to start. Progress → **What the record says** puts the findings in words: how much you plan against how much you finish on a typical day, whether blocks after a certain hour rarely get done, your hardest and best weekdays, and how often every commitment was kept. Each finding waits until there is enough behind it (five planned days for the typical day; about sixteen blocks for the time of day), and says how far along it is until then.

**Plans that adjust.** Once Praxis knows what you usually finish on a day like today (work days and days off are kept apart), your commitments stop there and the rest of the plan is bonus. The morning commit shows the two side by side; if you star more than fits, **Trim to fit** turns the last ones back into bonus. Work goes before your weak hours when it fits; a block that only fits after them is marked **late slot** and isn't made a commitment. These follow the "learn" switch in Planner settings, and are skipped on low-energy and slammed days.

**The weekly review.** On Sunday (from 9:00) and Monday a card offers the review; it's also under ⋯ → Weekly review and on the Progress tab any day. It shows the week against the plan, the projects that moved, and every project with no star lit in three weeks, each with a decision:

- **Do the next step**: puts its next step on a day you pick.
- **Start smaller**: adds a ten-minute first step on that day (worded by Claude when it's connected).
- **Set it down**: the project rests. It stays in Todoist and, faint, in your sky; its steps lose their dates and stay out of plans until you pick it back up (from the review, or by clicking it in the sky).

When your commitments are rarely all kept (or always are), the review also offers one change to how many you commit to each day.

**Fading.** A project with no star lit for ten days begins to fade in the sky and on the wallpaper, and is faintest at three weeks. Lighting a star, or deciding to keep going in a review, brings it back.

## The city (3.9)

**A second scene for the wallpaper** (the only one since 4.4). The city is a lofi anime cityscape painted as 32 keyframes (4 seasons × dawn, sunrise, noon, golden hour, sunset, dusk, night and a grey day) at 5120 × 2160. Praxis blends the two paintings for the minute you're in, timed from the real sunrise and sunset here, and draws the rest live on top:

- **The season** changes on the calendar dates (spring 20 March, summer 21 June, autumn 22 September, winter 21 December).
- **The sun** rises and sets at the centre of the horizon and arcs up over you in between; **the moon** crosses the night in its real phase. Both hide behind the towers and the hills and dim behind cloud.
- **Window lights** come on one by one through dusk, about half go out after 11:30 PM, and the rest go out around sunrise.
- **Weather**: cloudy days take their light from the grey-day painting, rain flattens and cools the light with haze along the horizon, and rain or snow falls. Stars and your constellations show only where there's sky.
- **Today's weather** sits in the top-left corner as one tidy block: the temperature now and a symbol for most of the day (sun, partly cloudy, cloudy, fog, rain, thunderstorm or snow) on top, today's high and low under them (°F). The symbol is whichever covers the most of today's hours: the forecast for the hours ahead plus what Praxis saw for the hours gone. It's there in both scenes whenever "Match the real weather" is on.

The paintings aren't part of the app: Praxis reads them (never changes them) from `Pictures\Praxis city kit\keyframes-5k`, or another folder you choose in the dialog. It needs `spring-dawn.png` … `winter-overcast.png` and one mask per season (`spring-mask.png` …), which `scripts/city/build_masks.py` and `scripts/city/pack_masks.py` make from the paintings.

## The whole sky (3.8)

**Dawn and dusk.** The morning commit opens on a sunrise: the sun climbs as you choose your commitments and pick the one, and committing ends in a warm glow over the whole window. The shutdown is a sunset: the sun sinks as each leftover gets a home, and closing the day brings out the stars.

**Ideas as clouds.** Not everything in a brain dump is a task yet. Click **☁ Keep as ideas** and each line becomes a small flat cloud drifting across today's sky on the Horizon. Click one to **turn it into tasks with Claude** (it opens the brain dump with the idea in it; once the tasks are added, the cloud goes) or to **let it go**. They live in the app, never on the wallpaper.

**Your areas are the sky.** The Areas tab is now **Sky** (A). Each area of your life is a region of the night sky with its projects as constellations; click a region, or its name along the horizon, to open that area below: milestones, up next, this week's time. Progress (G) is just the numbers now.

**The day's own weather.** Today's sky on the Horizon clouds over as the day fills: clear when there's room, a few clouds, clouding over, overcast, and a storm when there's more planned than fits. Hover the word next to sunset for the numbers. (This is your workload, not the weather outside; that's the wallpaper's job.)

**Dialogs, tidied.** Every dialog has the same frame and padding now.

**Moving wallpaper fix.** The moving wallpaper could sit off to one side of the screen on Windows 11; it now lines up exactly with your main screen.

## Rewards (3.7)

Small, rare, and earned.

**A shooting star** crosses the screen when you finish *the one* (your ★ for the day). If the wallpaper is on, it passes over the valley too, and stays there as a streak for a few hours.

**The aurora** comes out the evening you've kept every commitment for a week (and again at two weeks, three…). Days you didn't commit to anything don't count and don't break it. It glows in your sky in Progress and over the valley on the wallpaper until the next morning.

**Constellation legends.** When a project finishes and joins the Milky Way, Claude writes it a one-line legend from its steps. Click a finished constellation to read it.

**The Sunday letter.** On Sunday (or Monday, if you didn't open Praxis on Sunday) Claude writes you a short letter about your week: real things you finished, what it noticed, and one small suggestion you can drop in your Inbox. It waits at the top of your list; old ones are in ⋯ → Sunday letter. Without Claude connected you get a plain tally instead. Switch it off in Planner settings.

**A note when you finish something** (off by default). Pick a scale in Planner settings — pentatonic, major, minor, dorian, lydian — and each completion plays the next note up, so a good day plays a little tune. It's quiet, and it starts again from the bottom each morning.

## Never rot (3.6)

**When Todoist is down, nothing is lost.** Changes you make (completing, moving, rescheduling, quick-adding) are kept on this computer, marked with a dashed outline and a "changes waiting for Todoist" chip, and sent as soon as Todoist is back (click the chip to try right away). They survive a restart. If a task also changed in Todoist meanwhile (on your phone, say), Todoist's version wins and Praxis tells you which.

**Self-healing days.** Skipped yesterday's shutdown? Praxis can re-home the leftovers for you: one-off tasks spread over the next days within your capacity, missed repeats back on today. A note at the top of your list in the morning says what moved, with an Undo. Because it changes dates while you're not looking, it asks once before it ever does this (change it any time in Planner settings).

**Capture from anywhere: Ctrl+Alt+Q.** Copy any text, press Ctrl+Alt+Q, and it lands in your Todoist Inbox without switching windows: the first line is the title, the rest goes in the notes. (Also in the tray menu.)

## Weather and motion (3.5)

**The real weather.** With the wallpaper on, Praxis checks the weather here every 15 minutes with the US National Weather Service (weather.gov): the nearest station's reading, or the hourly forecast when the station has nothing. Rain falls as rain, fog lies as mist on the lake, overcast greys the light and hides most of the stars, and the wind sets how hard things move. In deep winter, cold rain falls as snow in the valley. No account or key: each request just names the app, as the service asks. Switch it off in the Wallpaper dialog.

**A moving wallpaper (experimental).** Tick "Make it move" and the valley comes alive behind your desktop icons: grass and trees sway in the real wind, the lake shimmers, stars twinkle, mist drifts, rain or snow falls. It holds still while a full-screen app is in front, when the PC is locked and on battery. If Windows ever stops showing it, the still picture is always underneath.

## Your mottos on the valley (3.4)

Turn it on under ⋯ → **Wallpaper…** (or the tray menu). Your Windows wallpaper becomes a landscape drawn live behind your mottos:

- **The season follows the calendar**, a little each day: buds and blossom in spring, deep green in summer, colour moving through the forest in October (each tree turns on its own day), bare branches by mid-November, snow on the peaks first and then the whole valley from about mid-December, a frozen lake in deep winter.
- **The light follows the real sun and moon** where you are (Milpitas by default): dawn, day, golden hour, dusk and night blend into each other; the sun climbs higher in summer than in winter; at night the moon shows its real phase.
- **The motto changes on the hour**, shuffled so none repeats until all have shown. With Claude connected, each motto is matched once to the time of day it suits (from its file name). New mottos you drop in the folder are picked up within the hour.
- **Your projects shine as constellations**, lit star by star as you finish steps. Nothing is ever drawn across the words, and task names never appear on the wallpaper.
- Redrawn every 10 minutes and whenever you come back to the PC. Pictures go to Praxis's own folder; your Mottos folder is only read.
- Turning it off puts your Windows slideshow (or previous wallpaper) back the way it was.

How it works: the valley's land, tree shapes and tree positions are baked once (`public_static/valley`); light, season, weather and your sky are drawn on the graphics card (`src/valley`), and the desktop app sets the result as the wallpaper through Windows' own wallpaper interface.

## Stay in view (3.3)

**The edge horizon.** A strip a few pixels tall runs along the top of your main screen, above full-screen apps too: the day's sky from 6 AM to midnight, the past dimmed, your blocks as colored marks and the sun as a bright tick at "now". Clicks always go straight through it. Rest the mouse on the very top edge for half a second and a small card opens under it with the next block and how long until it (and the block under the mouse, if there is one); move away and it closes. Turn it off from the tray menu: "Edge horizon".

**The tray sundial.** The tray icon is a tiny sundial: the sun moves along its arc through the day (the moon at night), and a badge shows how many of today's commitments are still open. Hover it for the details: commitments left, the next block and sunset.

## The Horizon (3.2)

The Day view runs **left to right as one sky**. The sun crosses it at today's real sunrise and sunset (dotted ahead of you, solid behind), the past dims, and your blocks hang below it at their times. Drag tasks onto the day, drag a block sideways to move it or by its right edge to change its length; the mouse wheel scrolls through the day. Prefer the old top-to-bottom timeline? ⋯ → untick "Day as a horizon".

**The week as seven skies.** Each day in the Week view has a little sky: clear when it's light, cloudier as it fills up, stormy when you've planned more than you have time for. Stars over a day are project steps planned for it. Click today's sky to zoom back into the day. Moving between Day and Week zooms out and in.

**Every block fits its words (3.2.1).** A block shorter than its title is drawn as wide as its words, with a bar along the top showing its real length; a finished block grows to the left so it never crosses the now line. The work-hours band is a faint line with its label on the part still ahead. The Now pop-out puts the time guess on one row and grows to fit.

**Colors follow the time of day.** Buttons, highlights and a faint wash at the top of the window shift through the day: rose at dawn, blue by day, amber at golden hour, violet at dusk, indigo at night. Reminder cards and the Now pop-out match. Every phase keeps text at comfortable reading contrast.

## New projects, getting unstuck, and your sense of time (3.1)

- **New project (N, or "+ New project" on your sky).** Describe a goal; Claude breaks it into steps you can start without thinking, sized and in order. You see the constellation it'll make (Reshape for another), edit the steps, and Praxis writes the milestone and steps to Todoist, with the first step on today if you like.
- **I'm stuck** (on the Now card and the pop-out). One tiny next move, under two minutes. "Another" for a different one; "Add as a step" to keep it. Without Claude connected you still get a plain first move.
- **Guess the time.** When you start a focus session, tap how long you think it'll take (or ignore it). When you finish, Praxis tells you how close you were, and Progress shows your **time sense**: how far off you usually are, which way you lean, and whether you're getting sharper.

If Todoist has a bad minute, Praxis retries a change once by itself and tells you plainly if Todoist is down.

## Your sky (3.0)

Progress opens on a night sky where your projects are constellations:

- Every task labelled **@milestone** is a constellation, and its sub-tasks are its stars. Nothing to set up.
- **Bright stars are done, faint ones are still to do.** You see a project's whole shape from day one and watch it fill in.
- The **next step** has a gold ring, and it pulses when it's on today.
- **Height is the deadline:** the closer it is, the lower the project sinks toward the horizon (amber when it's late).
- **Bigger steps are brighter stars** (from the task's duration).
- **Areas are regions of the sky**, left to right, so a quiet area shows as an empty patch.
- **Finished projects** drift up into the Milky Way; finished tasks that aren't project steps become stardust.
- Stars you've lit since your last look light up in front of you.
- Click a constellation to see its steps, and send the next one to today.

Todoist only keeps about three months of finished tasks, so Praxis keeps its own record of every star: old ones never go dark.

In **focus mode (F)** the task you're doing is the sun, with the focus timer wrapped around it.

## Reminders that reach you (2.1)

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
- **Tiny versions.** Claude writes a 2–5 minute version of your habits and Deep tasks ("Put on rowing shoes and
  row 5 minutes"). On low days the Now card offers **✓ Tiny**. For a repeating task it counts as done; a one-off
  stays open, but the day still counts.
- **Never miss twice.** The streak in the top bar counts days where you did a committed thing (tiny counts) or
  closed the day. One missed day is allowed, and the chip turns amber to say "keep it alive today". Two in a row ends it.
- **Fresh start.** Come back after a couple of days away to a pile of overdue tasks, and Praxis offers one button:
  spread them over the next week (or park them in Someday). Missed repeating tasks just start again today.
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

From 9 PM (change it in Planner settings) a **☾ Shut down the day** pill appears; or press `S` any time.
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

## Roadmap

- ~~Day 2: drag tasks onto the timeline to time-block them~~ ✓
- ~~Day 3: life areas and milestones~~ ✓
- ~~Auto-planner: fills free time, hardest tasks first~~ ✓
- ~~Day 4: Google Calendar events on the timeline (and the planner works around them)~~ ✓
- ~~"Needs a decision" tray so overdue tasks never get lost~~ ✓
- ~~Rebuild on React + TypeScript, desktop app with auto-updates~~ ✓
- ~~Weekly planner: Friday draft, look-back, every overdue task gets a home~~ ✓
- ~~Ultrawide layout, fullscreen and zoom; releases publish themselves~~ ✓
- ~~Day 5: brain-dump inbox with Claude~~ ✓
- ~~Day 6: end-of-day shutdown~~ ✓
- ~~Day 7: taskbar jump list, shortcut help, crash screen, repeating tasks count as done~~ ✓
- ~~1.3: energy check-in, tiny versions, never-miss-twice streak, fresh start, block notifications, rewards~~ ✓
- ~~2.0: Daylight look; 2.1: reminders on top of full-screen apps~~ ✓
- ~~3.0: the night sky (projects as constellations) and the sun in focus mode~~ ✓
- ~~3.1: draw a constellation with Claude, "I'm stuck", guess the time~~ ✓
- ~~3.2: the Horizon (the day left to right), the week as seven skies, colors by time of day~~ ✓
- ~~3.2.1: every block fits its words, the pop-out grows to fit~~ ✓
- ~~3.3: stay in view: the edge horizon strip and the tray sundial~~ ✓
- ~~3.4: the valley: your mottos on a living landscape as the wallpaper (seasons by date, light by the hour)~~ ✓
- ~~3.5: real Milpitas weather on the wallpaper, and an optional live (moving) wallpaper~~ ✓
- ~~3.6: never rot: offline queue, self-healing days, capture hotkey~~ ✓
- ~~3.7: rewards: sky events, constellation legends, the Sunday letter, optional sound~~ ✓
- ~~3.8: finish the theme: sunrise and sunset rituals, ideas as clouds, Areas in the sky, the Horizon clouds over as the day fills~~ ✓
- ~~5.8: real minutes: Garmin activities answer blocks, and a synced workout's length replaces one you guessed~~ ✓
- ~~5.6: a day's limit, one decision for stale tasks, repeats that pile up, one weekly review, connections, contexts and notes in Todoist for the phone, patch saves, what you use~~ ✓
- ~~5.5: the morning commit opens on Arete's suggestion (Garmin sleep, HRV, yesterday's training)~~ ✓
- ~~5.4: a start card for workouts: Hevy targets, last time, program week and the minimum~~ ✓
- ~~5.3: Praxis and Arete share a bridge: workouts answer their blocks, one tiny version per habit~~ ✓
- ~~4.5: overlapping blocks: lanes on the edge strip, one reminder for blocks that start together, room for them on the canvas~~ ✓
- ~~4.4: the canvas is the default; the valley wallpaper is retired (the city stays)~~ ✓
- ~~4.3.1: reminders no longer light up the taskbar button, so an auto-hidden taskbar can hide again~~ ✓
- ~~4.3: one place for the rituals; release checks, versioned settings, copy diagnostics~~ ✓
- ~~4.2: forecasts for projects; Progress leads with the findings, charts below, done in green~~ ✓
- ~~4.1: one canvas (preview): the sky as the backdrop by time of day, Day/Week/Sky as zoom levels, the record beside your day~~ ✓
- ~~4.0: the feedback loop: the record in hours and by time of day, plans that stop at what you finish, the weekly review, fading constellations~~ ✓
- ~~1.1: morning commit, committed vs. bonus, adaptive plans, Now card, first steps, backlog cleanup, Progress, learning~~ ✓
