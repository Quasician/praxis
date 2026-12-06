// Shapes of the data Praxis works with (Todoist API v1 + Praxis settings).

export interface Due {
  date: string;              // "2026-11-22" or "2026-11-22T19:00:00" (floating) or with Z
  datetime?: string;
  string?: string;           // e.g. "every day at 8am"
  is_recurring?: boolean;
  timezone?: string | null;
  lang?: string;
}
export interface Duration { amount: number; unit: "minute" | "day" }

export interface Task {
  id: string;
  content: string;
  description?: string;
  project_id: string;
  parent_id?: string | null;
  priority: number;          // 4 = p1 (urgent) … 1 = p4
  due: Due | null;
  deadline?: { date: string } | null;
  duration?: Duration | null;
  labels?: string[];
  child_order?: number;
  checked?: boolean;
  is_deleted?: boolean;
  completed_at?: string;
  added_at?: string;
  recurring?: boolean;       // a completion of a repeating task (from the activity log)
}

export interface Project {
  id: string;
  name: string;
  color: string;
  inbox_project?: boolean;
  is_inbox_project?: boolean;
  is_archived?: boolean;
}

export interface CalEvent {
  uid?: string;
  title: string;
  location: string;
  start: string;
  end: string;
  allDay: boolean;
  date?: string;
  endDate?: string;
  transparent: boolean;
  calendarId?: string;
  calendar?: string;
  color?: string;
}

export interface Area { id: string; name: string; color: string; projects: string[] }

export interface PlannerSettings {
  auto: boolean;
  dayStart: string;
  dayEnd: string;
  workDays: number[];
  workStart: string;
  workEnd: string;
  afterWork: number;
  gap: number;
  keepFree: number;
  milestoneSteps: number;
  deepLabel: string;
  lightLabel: string;
  lastAuto: string | null;
  weeklyAuto: boolean;
  weeklyDay: number;
  lastWeekPlan: string | null;
  lastWeekPrompt: string | null;
  shutdownAt: string;          // "21:00": when the shut-down reminder appears
  lastShutdown: string | null; // ymd of the last day closed
  fill: number;                // % of free time the daily plan fills (starting point; adapts)
  adaptive: boolean;           // nudge `fill` up or down with your recent completion rate
  commitCount: number;         // tasks you commit to each day (at most one Deep); the rest are bonus
  selfHeal?: boolean;          // 3.6: re-home leftovers by itself (asked once); 6.13: the one-off tasks when catching up
  healedOn?: string;           // 6.13: the day Praxis last caught up
  chime?: import("../domain/rewards").ScaleName; // 3.7: a note on each completion, in this scale ("off" by default)
  sundayLetter?: boolean;      // 3.7: a short weekly letter from Claude on Sundays (on unless switched off)
  morningCommit: boolean;      // open the one-minute morning commit instead of a bare plan
  learn: boolean;              // schedule Deep work in your best hours, scale durations to reality
  // 5.2: contexts.
  batch?: boolean;             // keep the same context together (on unless switched off)
  maxContexts?: number;        // at most this many contexts in a day's plan (0: no limit)
  seam?: number;               // extra minutes between blocks when the context changes
  peakWeekday?: string;        // "15:30-18:00": deep work goes here on work days ("" to leave it to what Praxis learns)
  peakWeekend?: string;        // "08:30-12:00": the same on days off
  phoneMirror?: boolean;       // 5.6: contexts as @ctx- labels and where-you-left-off notes as comments in Todoist (default on)
  moveUnfit?: boolean;         // 5.7: when a plan is accepted, what was due today but didn't fit moves to a day with room (default on)
  dayLimit?: number;           // 5.6: minutes of tasks a day can hold before Praxis spreads the extras (0: off; 5.9: it does it by itself)
  away?: TimeAway | null;      // 6.4: time away: these days plan as days off and the chosen Arete habits rest
  awayPast?: { from: string; to: string }[]; // 6.4: days of earlier stays, kept so the streaks still step over them
  windows?: TimeWindow[];      // 5.9: when kinds of tasks belong (reading in the morning…); undefined: not set up yet (drafts are offered)
}

/** 6.4: a stay away, both days included, and the Arete habits (ids) that rest meanwhile. */
export interface TimeAway { from: string; to: string; habits: string[] }

/**
 * 5.9 A time window for a kind of task. `match`: words in the task's name, @labels or #Project names, comma-separated.
 * `work` / `off`: "HH:MM-HH:MM" on work days and days off ("" = no preference that day). Strict: only ever planned inside
 * it (if there's no room, it waits for another day); otherwise inside it when there's room, anywhere else when not.
 * A window may start before "Day starts" or end after "Day ends": that time opens for these tasks only.
 */
export interface TimeWindow { id: string; name: string; match: string; work: string; off: string; strict?: boolean; why?: string }

export interface CalendarSetting { id: string; name: string; url: string; color: string; enabled?: boolean }
export interface TaskMemory { due: string; moves: number }

/** What the plan held on a day (for the Progress view and adaptive planning). */
/** min and start (4.0): the block's length and its start (minutes of the day), so the record can be read in hours and by time of day. */
export interface PlannedItem { id: string; content: string; wp: number; project: string; committed: boolean; star?: boolean; tiny?: string; min?: number; start?: number }
export type Energy = "full" | "low" | "slammed";
export interface DayRecord {
  planned: PlannedItem[];
  committedAt?: string;
  shutdown?: boolean;
  energy?: Energy;
  tinyDone?: string[];                      // tasks whose tiny version you did today (counts as done for the day)
  habitTicks?: import("../domain/arete").HabitTick[]; // 5.13: habit ticks handed to Arete today (it logs them and closes the tasks)
  star?: { id: string; prevPriority: number }; // "the one" was raised to p1 in Todoist; put back the next morning
  actual?: Record<string, import("../domain/actuals").Actual>; // 4.6: how each block went when it ended, by task id
  unlocked?: { id: string; what: string; at: string }[];       // 4.7: focus locks you lifted early
  seen?: Record<string, import("../domain/trace").Seen>;       // 5.0: where today's blocks sat
  moves?: import("../domain/trace").Move[];                     // 5.0: blocks moved once their time had come
  gate?: { id: string; choice: "start" | "move" | "skip"; at: string }[];  // 4.7: what you chose at each block's gate
  overload?: "spread" | "kept" | "auto";    // 5.6: what you chose when the day was over its limit (5.9: "auto", Praxis spread it)
  spread?: SpreadNote;                      // 5.9: what Praxis moved off a too-busy day by itself, for the note and its undo
  leftovers?: string[];                     // 5.9: tasks with no room left this week, waiting for you: today or next week
  decided?: Record<string, "today" | "next">; // 5.9: what you chose for each of them
  routines?: import("../domain/routines").RoutineNote; // 5.17: missed routines moved to the weekend, for the note and its undo
  catchUp?: CatchUpNote;                    // 6.13: what catching up did this morning, for its card and the undo
  sick?: SickDay;                           // 5.18: a sick day taken (or taken back) here or in Arete
}
/** 5.18: a sick day: on or taken back, when that last changed, and the plan it cleared (so taking it back restores it). */
export interface SickDay { on: boolean; at: string; planned?: PlannedItem[] | undefined }
/**
 * 6.13: what catching up did: each task's due before and after. "missed": a repeat that waits for its next turn;
 * "training": the same, for a session; "today": a rare repeat still to do; "spread": a one-off moved to a day with room.
 */
export interface CatchUpNote {
  moved: { id: string; title: string; from: Due | null; to: Due | null; kind: "missed" | "training" | "today" | "spread" }[];
  /** One-off tasks waiting for your answer, the first time: spread them, or leave them. */
  ask?: string[] | undefined;
  seen?: boolean | undefined;
  undone?: boolean | undefined;
}
/** 5.9: tasks Praxis moved off a too-busy day, with where they were (for the undo). */
export interface SpreadNote { moved: { id: string; content: string; to: string; due: Due | null }[]; seen?: boolean; undone?: boolean }
/** A finished focus session: how long a task really took vs. its estimate. */
export interface Sample { wp: number; est: number; actual: number; at: string; guess?: number }
export interface Focus { taskId: string; content: string; startedAt: string; minutes: number; guess?: number;
  lock?: boolean;              // 4.7: the focus lock is on for this timer (while the setting is on)
  unlockedAt?: string | null;  // you unlocked early
  due?: string | null;         // 5.1.8: the task's due when the timer started (a move after that stops the timer)
}

/** canvas: the one canvas instead of the four tabs (4.1 preview; the default since 4.4, false = the tabs). */
export interface Appearance { theme?: "auto" | "dark" | "light"; warmEvenings?: boolean; focus?: boolean; dayLayout?: "horizon" | "classic"; canvas?: boolean }

export interface Config {
  areas?: Area[];
  contextMusic?: Partial<Record<import("../domain/contexts").Ctx, string>>;   // 5.2: a playlist that starts with each context
  activityMusic?: { match: string; link: string }[];                          // 5.2.1: a playlist for an activity (wins over its context)
  resume?: Record<string, { text: string; at: string }>;                      // 5.2: where you left off, by task
  vault?: import("../domain/vault").VaultCfg;                                 // 5.10: your Obsidian vault and its hobby notes
  staleDecided?: Record<string, string>;                                        // 5.6: stale tasks you decided about, and when
  usage?: Record<string, string[]>;                                             // 5.6: days each feature was used (last 60), for pruning
  areasSeen?: string[];                     // 5.1.5: projects already considered for an area (new ones join one by name)
  planner?: Partial<PlannerSettings>;
  calendars?: CalendarSetting[];
  taskMemory?: Record<string, TaskMemory>;
  history?: Record<string, DayRecord>;
  samples?: Sample[];
  focus?: Focus | null;
  focusLock?: Partial<import("../domain/focuslock").FocusLockCfg>;
  tiny?: Record<string, string>;            // task id → its 2-minute version
  lastOpen?: string;                        // ymd Praxis was last opened (for the fresh start)
  ui?: Appearance;
  reminders?: Partial<import("../domain/nudges").Reminders>;
  sky?: import("../domain/sky").SkyRecord;
  lastSeenVersion?: string;
  combined?: "off" | "look" | "on";                // 6.0-6.3's switch for Arete in Praxis; read no more (Arete is always part of Praxis now)
  rewards?: import("../domain/rewards").Rewards;
  letters?: Record<string, import("../domain/rewards").Letter>;
  ideas?: Idea[];
  reviews?: Record<string, import("../domain/review").Review>;   // 4.0: the weekly review's decisions, by the week's Sunday
  [key: string]: unknown;
}

export interface SyncCommand { type: string; uuid: string; temp_id?: string; args: Record<string, unknown> }

/** 3.8: a brain-dump line that isn't a task yet, drifting across today's sky. */
export interface Idea { id: string; text: string; at: string }
