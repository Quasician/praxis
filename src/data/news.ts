// 5.0 What's new, in a few plain lines per version, shown once in the app after an update (instead of a link out).
// Newest first. Keep each line short: what you'll notice, not how it was built.

export interface News { v: string; title: string; lines: string[] }

export const NEWS: News[] = [
  { v: "6.24.0", title: "The Atlas: your hobbies as one island", lines: [
    "A new view, Atlas (press H): each hobby is a region of one island, and each small skill a place under mist.",
    "A place clears when you have something to show for it. Say what you made and hang it there.",
    "Rowing and lifting places clear on their own from your workouts.",
    "Each level ends at a gate that opens for one finished piece.",
    "Pick two hobbies in focus, and Next tells you what to work on.",
  ] },
  { v: "6.23.0", title: "Recent changes", lines: [
    "⋯ → Recent changes lists what you and Praxis did to your tasks over the last 30 days, nearly all with their own Undo.",
    "Take something back hours or days later, after its note is gone.",
    "An Undo that finds nothing to put back can be tried again.",
  ] },
  { v: "6.22.0", title: "Undo for habits too", lines: [
    "Undoing a habit's tick puts its task back on its date in Todoist, not only its log.",
    "A habit you also ticked on your phone never loses its next turn.",
    "A habit or a book finished while Todoist is down waits, and is sent once it's back.",
  ] },
  { v: "6.21.0", title: "Undo for everything you do to a task", lines: [
    "Skipping, adding, breaking down, a brain dump and the backlog clean-up have Undo now. One click takes back the whole of it.",
    "Undoing a finished repeating task puts it back on its date.",
    "Undoing an edit leaves alone what you've changed since.",
    "New projects, steps and brain dumps made while Todoist is down now wait and are sent once it's back.",
  ] },
  { v: "6.20.0", title: "Room to breathe", lines: [
    "On a laptop screen nothing in Day touches the edge of its panel, and the Now card gives your task its full width.",
    "The forms for habits, books and goals open over the whole window, and Escape closes them.",
    "Settings and Progress have even gaps between boxes, rows and columns.",
    "Finish any book from the reading list: click its round in the plan, or search for it, and press Finished.",
  ] },
  { v: "6.19.0", title: "Undo for every move", lines: [
    "Accepting the week or the day's plan, and dragging a task to a new time, now have Undo. It stays up for ten seconds.",
    "Undo leaves a task alone if you've moved it since, on your phone say, and tells you.",
    "Undoing Someday on a repeating task brings its repeat back too.",
    "If Todoist was down and then refuses a change that was waiting, Praxis says which task wasn't saved.",
  ] },
  { v: "6.18.0", title: "Fewer boxes", lines: [
    "Week is seven plain columns with a line between them, not seven cards in a panel. Tasks are still cards you can drag.",
    "A day in Week that is filling up says so in a word beside its name (Some clouds, Full, Stormy). A clear day says nothing.",
    "Progress puts its numbers, charts and goals under a heading and a line instead of a card each.",
  ] },
  { v: "6.17.0", title: "Plainer words, one set of icons", lines: [
    "Screens talk about your task, not about how Praxis is built: no key names, label names or priority codes.",
    "Progress says less: no paragraph under every heading, and the rules behind habits are in Help › How it works.",
    "Icons are one sharp set, the same on Windows and the Mac. The sparkles mean Claude does it; the star is a must-do.",
    "Food asks you to connect Claude only when it isn't connected, with a link to Connections.",
    "Todoist no longer asks for a key in Connections: Praxis already has it.",
  ] },
  { v: "6.16.0", title: "A quieter, more readable Praxis", lines: [
    "Small grey text is darker and nothing is smaller than 12px, so times, hints and chart labels are easier to read.",
    "Progress is one look: Habits, Training, Food, Reading and Connections match the rest of Praxis, by day and by night.",
    "Training shows active minutes once, on the fuller chart.",
    "The top bar only speaks up when a sync fails; the version is in the ⋯ menu.",
    "Progress no longer marks every service you haven't connected. A note appears only when a sync fails.",
  ] },
  { v: "6.15.0", title: "Simpler: edit in place, one + box, two routines", lines: [
    "One + Add button (or the + key): “call bank 3pm” is a task, “lunch salad 600” logs lunch, “ran 30 min” a run.",
    "“project: learn guitar” starts a project, “habit: floss” makes a habit, several lines go to the brain dump.",
    "Click a task to change its time, length, priority, project or repeat right there; right-click for Today, Tomorrow and more.",
    "Week gives the screen to your days, and the list no longer shows Praxis's own labels.",
    "Empty Progress tiles set things up for you: name a habit, add a first book, log a meal or connect an app.",
    "Two routines: Start the day, and Your Sunday (look back, your letter, plan the week, tidy up).",
    "No evening shutdown: a quiet Tonight note sits at the top of Today, and the morning sorts what's left.",
    "What needs you is one list at the top of Today, in plain words. The ⋯ menu is much shorter.",
  ] },
  { v: "6.14.1", title: "Catching up keeps time on clock-change days", lines: [
    "On the mornings the clocks change, catching up no longer reads a repeat's time an hour off.",
  ] },
  { v: "6.14.0", title: "Your body steers the plan", lines: [
    "Set a weight goal and Food shows today's calories and protein against a daily target, worked out from where you are now.",
    "The record now says how much of the plan you finish after a short night, and on days you train.",
    "After a short night that usually costs you, the morning plan commits to less, and says why.",
    "Shutting down the day now covers your habits, today's food, when to be asleep and tomorrow's training.",
  ] },
  { v: "6.13.0", title: "Catching up after falling behind", lines: [
    "Fallen behind? A missed habit or chore waits for its next turn instead of piling onto today.",
    "Missed training waits for its own day next week: two sessions never land on one day.",
    "Monthly chores and bills stay on today; one-off tasks go to days with room, never past a day's limit.",
    "One Catch up card says what moved, with one Undo. Your plan and the morning commit wait until you say OK.",
  ] },
  { v: "6.12.1", title: "One layout, and Edit areas is back", lines: [
    "The canvas is Praxis's only layout now: the old four tabs and the top-to-bottom day are gone, with their switches in Settings.",
    "Edit areas is back: open Sky, then Areas in detail, and it's at the top of the panel.",
  ] },
  { v: "6.12.0", title: "Your cookbook, inside Praxis", lines: [
    "Pick a meal in Food's plan and its ingredients and steps show right there, no sign-in.",
    "Food has a Cookbook: search all your recipes by dish, cuisine or ingredient, or by meal.",
    "Click a dish under From your grocery plan to open its recipe in the Cookbook.",
    "New recipes from the weekly grocery plan arrive by themselves.",
  ] },
  { v: "6.11.0", title: "Your day shows the whole day", lines: [
    "Your day now shows last night's sleep, the day's meals, the workouts you did and tonight's bedtime along the bottom of its sky.",
    "Planned meals have a dashed edge until you log them. Workouts sit at the time you did them, as long as they took.",
    "Hover any of them for the details.",
  ] },
  { v: "6.10.0", title: "Every Progress section, charts first", lines: [
    "Each section of Progress now looks like the rest of Praxis: its numbers and charts first, then the details.",
    "What you can set, such as your goals and the reading plan, sits in its own panel at the bottom.",
    "Reading shows your rounds on a timeline, with books a month and sessions a week.",
    "Training shows twelve weeks of active minutes, Food four weeks of calories and protein.",
    "Habits opens on a four-week grid: a square a day for every habit, with its strength.",
  ] },
  { v: "6.9.0", title: "Your goals in the Sky, and recipes in Food", lines: [
    "The Sky now shows your goals next to your projects, in a region called Body and mind.",
    "Strength and weight goals get a star for each step to the target. Your reading plan gets a star per book.",
    "Each habit still forming gets a star per tenth of the way. Sleep shows the last two weeks of nights.",
    "Click a goal to see its steps, then Open in Progress to go to where it's kept.",
    "Each meal in Food's plan links to its recipe in the cookbook, ingredients and steps open.",
    "The cookbook opens in a Praxis window of its own: sign in to Claude there once.",
    "Yesterday's meals stay in view, in Earlier this grocery week.",
  ] },
  { v: "6.8.0", title: "Progress at a glance, and cook days stay put", lines: [
    "Progress opens on an overview: one tile per section, each with its number and a small chart of the last weeks.",
    "Click a tile to open its section; hover a chart to see that day.",
    "A @cook-day task stays on its day: Praxis no longer moves it when a day is too busy or the plan runs out of room.",
  ] },
  { v: "6.7.0", title: "Day fits your laptop", lines: [
    "Today's list now runs the full height of the window, so on a laptop you see your tasks, not just the Now card.",
    "On a smaller screen the record folds to a chip at the top right of the sky: click it to see the whole record.",
    "A check-in card no longer pushes the list off the screen.",
  ] },
  { v: "6.6.0", title: "Time away", lines: [
    "Going away? ⋯ › Time away… takes the first and last day: those days plan as days off, with no work hours.",
    "Your streaks wait for you, and the habits you leave ticked rest: no misses and no dip in strength while you're away.",
    "A chip at the top says when you're away until; click it to change the dates or say I'm back.",
  ] },
  { v: "6.5.0", title: "Arete is simply part of Praxis", lines: [
    "Arete's side is always on now: no look-only mode, no moving in, and Settings no longer has an Arete in Praxis section.",
    "If an old Arete app is still on a computer, Praxis takes over from it by itself and copies its data the first time.",
    "On a Mac, Praxis now updates itself: it downloads the new version, checks it, and swaps it in when you restart or quit.",
    "No more downloading the disk image and clicking Open Anyway for each version (this one is the last).",
    "Progress › Food shows this week's meal plan, a day per row: pick a meal to see how to cook it (the notes from its Cook task in Todoist).",
  ] },
  { v: "6.4.0", title: "The sky travels with you", lines: [
    "Sunrise, sunset and the sky's colours now follow your computer's time zone, so they're right wherever you are.",
    "Nothing to set: change the time zone (or let your computer do it when you land) and the sky follows.",
  ] },
  { v: "6.3.0", title: "Simpler settings", lines: [
    "Settings has six sections instead of ten, and each shows only what you'd change.",
    "Options you set once (contexts, playlists, time windows, Obsidian, extras) are folded underneath: click one open, or search.",
    "Calendars and Claude are under Connections now, the wallpaper under Look, and backups under App and backups.",
  ] },
  { v: "6.2.0", title: "Sync now", lines: [
    "Settings › Connections has Sync now: Todoist, your calendars and Arete's side all at once, then a note on what synced.",
    "Progress › Connections has one too, beside your keys, with when each of Hevy, Concept2, Garmin, Withings and Todoist last synced.",
  ] },
  { v: "6.1.1", title: "Withings and Garmin come over too", lines: [
    "Your Withings sign-in and Garmin key now move over from Arete by themselves, like the other keys.",
    "Keep Arete open for a minute after this update: Praxis asks it again for just those two.",
  ] },
  { v: "6.1.0", title: "Your Arete keys move over by themselves", lines: [
    "Once Arete lives in Praxis, Arete 0.35 hands over your Hevy, Concept2, Garmin, Withings and Claude keys within a minute.",
    "Praxis takes only the keys it doesn't have yet, keeps them encrypted, and never takes Arete's Todoist key (it uses its own).",
  ] },
  { v: "6.0.0", title: "Praxis and Arete, one app", lines: [
    "Arete's habits, training, sleep, body, food and reading are in Progress, from the Arete on this computer.",
    "Move Arete into Praxis (the chip at the top, or Settings › Arete in Praxis): Praxis then syncs and logs for both.",
    "After moving in: + Log for meals, weigh-ins and sessions, and one backup holds everything. Paste your keys once in Connections.",
    "Changed your mind? Use Arete again, in Arete, or Hand back to Arete here.",
  ] },
  { v: "5.21.0", title: "Arete's side on Day and Week", lines: [
    "With Arete in Praxis on, Day opens with This morning: last night's sleep, your weight trend and today's calories.",
    "Week's look back adds your training sessions, sleep and weight beside what got done.",
    "Sick today in Arete's Habits screen takes Praxis's sick day too: one sick day for both.",
  ] },
  { v: "5.20.0", title: "A first look at Arete inside Praxis", lines: [
    "Settings › Arete in Praxis has a look-only switch, off unless you turn it on.",
    "On, Progress shows Arete's habits, training, sleep, body, food and reading, every chart, beside Praxis's numbers.",
    "It reads a fresh copy of this computer's Arete and changes nothing: keep logging in Arete for now.",
  ] },
  { v: "5.19.1", title: "A sky that never clashes", lines: [
    "In Sky, constellations and their labels no longer sit on top of each other, however many projects you have.",
    "Behind Day and Week, the sky shows the projects that fit at a readable size, each with its name, the late ones first.",
    "When some don't fit, \"+N more in Sky\" opens the full Sky.",
  ] },
  { v: "5.19.0", title: "Praxis on your Mac", lines: [
    "Praxis now has a Mac version for Apple Silicon, with a menu bar, Dock menu and Mac shortcuts (⌃⌥⇧⌘D for done, since ⌘⌥D hides the Dock).",
    "On a Mac, a new version shows a notice with a Download button instead of updating itself. Windows still updates on its own.",
    "Backups say which computer made them. When your other computer has a newer copy, Praxis offers it and pauses its own copies so nothing buries it.",
    "Restoring a copy from a newer Praxis asks you to update first, and a notes folder that isn't on this computer is cleared instead of left broken.",
  ] },
  { v: "5.18.0", title: "Sick days", lines: [
    "Feeling ill? Pick Sick in the morning commit (or ⋯ → Take a sick day). The plan clears and today's tasks move to the coming days, with an undo.",
    "No reminders or block gate today, and your streaks wait for you.",
    "With Arete, it sets today's habits aside too, with no misses. Either app can start it or take it back.",
  ] },
  { v: "5.17.0", title: "Missed lifts go to the weekend", lines: [
    "Miss or skip a lift and it moves to Saturday (or Sunday if Saturday already has one). Every other day stays put.",
    "A note at the top of Today says what moved, with an undo.",
  ] },
  { v: "5.16.1", title: "Steadier edge cases", lines: [
    "A calendar event with a negative length no longer ends before it starts.",
    "A few rare crashes in planning (an empty week, an unexpected effort level) can't happen any more.",
  ] },
  { v: "5.16.0", title: "Safer and steadier", lines: [
    "One odd event in a calendar no longer hides the whole calendar: that event is skipped and the rest shows.",
    "When Arete hasn't written for a day, a small chip in the top bar says so. No Arete at all is fine and says \"optional\".",
    "Praxis now only opens web pages, email, Obsidian notes and Spotify from a link, never a file or a program.",
    "Errors that slip through are noted on this computer, scrubbed of anything private, and counted in Copy diagnostics. Nothing is sent anywhere.",
  ] },
  { v: "5.15.0", title: "Low days keep your Deep work in sight", lines: [
    "On a Low or Slammed day, Deep work without a tiny version isn't planned. It's now listed as \"set aside for a fuller day\" instead of vanishing from the plan.",
    "It stays on today's list and is never moved for you.",
    "Behind the scenes, the planner's rules (free time, no double-booking, no task dropped, reschedule dates) are now proved, not just tested.",
  ] },
  { v: "5.12.1", title: "Fixes for dates in the tray", lines: [
    "\"This weekend\" on a Saturday now means Sunday, and on a Sunday means today. It used to skip to the next weekend.",
    "A task that keeps slipping and is 1 day overdue now says so, instead of \"due today\".",
  ] },
  { v: "5.12.0", title: "The weekly review sees Arete's side", lines: [
    "Keep these first: any habit Arete says is slipping or has lapsed opens the review's habits, before anything new.",
    "A Body line: active minutes against your goal, workouts done, sleep, weight trend and food logged, for the same week.",
  ] },
  { v: "5.11.0", title: "Your notes feed your practice", lines: [
    "A hobby block's start card shows the next thing to try, from the \"What to try\" lists in that hobby's notes.",
    "When the block ends, one tap ticks it off in the note. Your own list in the hobby's note comes first, then your newest notes.",
    "Ctrl+Alt+N sends the clipboard (a video link, a thought) to your vault's Inbox as a note, not a task. A video link plays in the note.",
    "Or type \"note: …\" in the command bar.",
  ] },
  { v: "5.10.0", title: "Your notes in Obsidian", lines: [
    "Point Praxis at your Obsidian vault (Planner settings → Notes in Obsidian) and it finds your hobby notes.",
    "A block for a hobby opens its note when it starts, so where you left off is right there.",
    "Each session you answer goes into that note's Practice log: the date, the real minutes, and where you left off.",
  ] },
  { v: "5.9.0", title: "Busy days spread themselves, and things happen at their time", lines: [
    "A day over its limit now spreads itself: the extras move to days this week with room, and a note shows what moved, with an undo.",
    "What has no room anywhere this week asks you, one line each: take it today, or next week (it names the day).",
    "Plans do the same with what didn't fit: days with room this week, and the rest to you.",
    "Time windows (Planner settings): reading in the morning, chores after work, the wind-down before bed. Drafted from your own tasks.",
    "A window marked \"only here\" is never planned elsewhere; with no room left, the task waits for another day. Other tasks leave it room.",
    "A repeat set at a time outside its window (reading at 7:30pm) gets a one-click change in Planner settings.",
  ] },
  { v: "5.8.0", title: "Real minutes for your workouts", lines: [
    "Walks, hikes, runs and rows you record on your Garmin watch now answer their blocks too (with Arete 0.23), at their real length.",
    "Answered a block before the workout synced? Your answer stays, and the workout's real length replaces the one you gave.",
    "Skips stay skips, and a reason you typed for \"partly\" is kept.",
  ] },
  { v: "5.7.0", title: "Nothing left hanging on today", lines: [
    "When you accept a plan, tasks due today that didn't fit move to the next day with room, so today's list matches your timeline.",
    "Daily repeats, p1s, anything with a deadline today and bills stay on today. The plan shows which is which before you accept.",
    "A task that keeps not fitting counts as a slip, so it ends up in triage instead of moving forever. Turn this off in Planner settings.",
  ] },
  { v: "5.6.0", title: "A lighter, steadier week", lines: [
    "A day holds about five hours of tasks (see Planner settings). Past that, one card offers to spread the extras; repeats and deadlines stay.",
    "A one-off task that keeps getting moved gets one question: do it today, make it smaller, put it on Someday, or call it done.",
    "One weekly review: it now shows your Arete habits, and repeating tasks that keep landing on one day, with a button to spread them.",
    "Settings → Connections shows whether Todoist, calendars, weather, Claude and Arete's syncs work. Anything broken shows in the top bar.",
    "For your phone: today's tasks get their context as a @ctx- label in Todoist, and where you left off is added as a comment.",
    "Settings → Connections also lists what you use, so features you never open can go. Saves only send what changed.",
  ] },
  { v: "5.5.0", title: "Mornings that know how you slept", lines: [
    "With Garmin connected in Arete, the morning commit opens on Full or Low from last night's sleep, your HRV and yesterday's training.",
    "A line under \"How's today?\" says why. Pick another and yours stands.",
  ] },
  { v: "5.4.0", title: "A start card for your workouts", lines: [
    "When a block for one of Arete's habits starts, its card shows where the habit stands and, for rows, the program week.",
    "Lifting blocks show today's targets from the Hevy routine (from \"Hevy routine: …\" in the task) next to what you did last time.",
    "Rows and other sessions show today's length and your last one; every card shows the minimum that still counts.",
  ] },
  { v: "5.3.0", title: "Praxis and Arete, together", lines: [
    "With Arete installed, the two apps now share a small file each on this PC, so each knows what the other does.",
    "A block for one of Arete's habits is answered by the real workout from Hevy or Concept2: no question, and its real length is kept.",
    "When a workout hasn't arrived yet, Praxis asks Arete to sync, a few times over the next hour.",
    "An Arete habit's tiny version is its minimum from Arete, and doing it in Praxis logs the minimum there, not the full length.",
  ] },
  { v: "5.2.1", title: "A playlist per activity", lines: [
    "Give an activity its own playlist in Planner settings (say, walks get your Walking playlist). It wins over the context's.",
  ] },
  { v: "5.2.0", title: "One context at a time", lines: [
    "Your plan keeps the same kind of work together (money, home, creative, body…) and holds at most four kinds a day.",
    "When the kind of work changes, a 10-minute seam gives you time to land. Deep work goes into your best hours.",
    "A block that ends unfinished asks where you left off; its start card shows that note and the first small step.",
    "Starting a block opens what it needs (its link, and a playlist for its context if you set one in Planner settings).",
    "Your shutdown and morning streaks now forgive a single missed day too: only two in a row end them.",
  ] },
  { v: "5.1.8", title: "The lock, only when it should", lines: [
    "The focus lock now only comes on for deep work. Chores, light tasks and anything without a deep label never lock Firefox.",
    "When a deep block starts, tick “Needs the browser” on its card to start it with nothing locked.",
    "Moving a block to later stops its focus timer and lifts the lock, whether you move it in Praxis, Todoist or on your phone.",
  ] },
  { v: "5.1.7", title: "A clearer week", lines: [
    "From Friday on, the week view starts with tomorrow, so the weekend shows ahead of next week.",
    "When the week is already planned, it says so and there's no Accept button to press.",
    "Accepting a changed week tells you how many tasks moved, and how many didn't fit.",
  ] },
  { v: "5.1.6", title: "The weather stays put", lines: [
    "The wallpaper's weather box no longer disappears for a while after you change something in Praxis.",
  ] },
  { v: "5.1.5", title: "Whole names, tidier areas", lines: [
    "Constellation names on your wallpaper are shown in full: long ones wrap onto a second line instead of ending in “…”.",
    "New Todoist projects join an area by themselves when their name fits one, like Training into Health.",
    "Praxis tells you when it places one; move it any time in Edit areas.",
    "The Areas and Numbers panel closes when you click outside it, and its ✕ is no longer hidden under the top bar.",
  ] },
  { v: "5.1.4", title: "Your year, edge to edge", lines: [
    "Your year along the horizon now runs the full width of the screen, with each month's name centred on its own stretch.",
    "“Today” marks the bright right end of the band.",
  ] },
  { v: "5.1.3", title: "Done on the focus timer", lines: [
    "“Done” on the focus timer's reminder ticks the task off and ends the session, so the reminder no longer comes back after a restart.",
  ] },
  { v: "5.1.2", title: "The sky, lined up", lines: [
    "The moving sky now fills your screen exactly: no more strip of an older picture down the left edge.",
    "Your projects' constellations show their names.",
    "Your year along the horizon fills in from Todoist's record of what you finished, not just since Praxis started counting.",
  ] },
  { v: "5.1.2", title: "Done means done", lines: [
    "“Done” on a reminder now ticks the task off in Todoist every time, even if Praxis can't save how the block went.",
    "If a reminder's button ever can't finish the job, Praxis tells you instead of doing nothing.",
  ] },
  { v: "5.1.0", title: "The living sky", lines: [
    "Your wallpaper is now a living sky: the real sun, moon and stars over Milpitas, the real weather, and the motto fitted in between.",
    "Your projects shine as gold constellations, and everything you finished this year glows along the horizon.",
    "Switching windows no longer lags: the moving wallpaper draws one picture a minute instead of redrawing all the time.",
  ] },
  { v: "5.0.1", title: "The block gate holds", lines: [
    "When a block's full-screen card is up, Alt+Tab (or clicking anywhere else) can't send it away: it comes straight back until you start, move or skip.",
    "If it ever gets stuck, the tray menu's “Close the block gate” still closes it.",
    "Quitting Praxis, or restarting for an update, now works even while the gate or the lock card is up.",
  ] },
  { v: "5.0.0", title: "Your day, as it happened", lines: [
    "Finished blocks stay on the day, ticked; a block you moved after its time leaves a faint outline pointing to its new time.",
    "One thing asks at a time: check-ins, notes and reminders take turns, and several ended blocks are asked about in one card.",
    "Press / (or Ctrl+K) and type what you want: “move groceries to 4”, “skip the report, too tired”, “focus on taxes for 45 min”.",
    "All settings in one place (⋯ → Settings), with a search box.",
  ] },
  { v: "4.7.0", title: "The block gate and the focus lock", lines: [
    "When a block starts, a full-screen card asks you to start, move or skip it.",
    "While you focus, Firefox, Steam and Reddit are out of reach; unlocking early takes a minute and is noted.",
  ] },
  { v: "4.6.0", title: "In step with Todoist", lines: [
    "Ticks made on your phone or the web show up within a minute; what you finished today is listed under Today.",
    "When a block ends, Praxis asks how it went and how long it really took.",
  ] },
  { v: "4.5.0", title: "Overlapping blocks", lines: ["Blocks at the same time sit side by side everywhere, the top strip included."] },
];

const parts = (v: string) => v.split(/[.-]/).slice(0, 3).map((x) => parseInt(x, 10) || 0);
export function newer(a: string, b: string): boolean {
  const x = parts(a), y = parts(b);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}

/** What's new since the version you last saw (up to `current`), newest first, at most three versions. */
export function newsSince(seen: string | undefined, current: string): News[] {
  if (!seen) return [];
  return NEWS.filter((n) => newer(n.v, seen) && !newer(n.v, current)).slice(0, 3);
}
