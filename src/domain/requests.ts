// The shape of every request body the window sends to the local server (server/app.ts), checked before the server acts
// on it. Fields the window doesn't send are kept but ignored; text is cut to the lengths the server always used; a wrong
// type is refused with a 400 that says which field, never what was in it.
import { CHANGE_KINDS } from "./changes";
import * as v from "valibot";
import { optNum, optText, optTexts, plainObject } from "./validate";

const loose = v.looseObject;
const str = (min: number, max: number) => v.pipe(v.string(), v.minLength(min), v.maxLength(max));

export const AiBody = loose({ provider: v.nullish(v.picklist(["auto", "cli", "api"])) });

export const NudgeBody = loose({ action: optText(20), key: optText(200) });
export const GateBody = loose({ action: optText(20), at: optNum, reason: optText(300) });

export const WALLPAPER_ACTIONS = ["state", "enable", "disable", "refresh", "folder", "pick-folder", "live-on", "live-off", "weather-on", "weather-off"] as const;
export const WallpaperBody = loose({ action: v.picklist(WALLPAPER_ACTIONS), folder: optText(500) });

const smallPng = v.pipe(v.string(), v.startsWith("data:image/png;base64,"), v.maxLength(59_999));
export const TrayBody = loose({ img16: smallPng, img32: smallPng, tip: optText(200) });

export const MiniFitBody = loose({ height: optNum });

export const TokenBody = loose({ token: optText(200) });
export const KeyBody = loose({ key: optText(400) });

/** A task as the triage, backlog and tiny-version dialogs describe it to Claude. */
const ClaudeTask = loose({
  id: str(1, 100), content: v.pipe(v.string(), v.transform((s) => s.slice(0, 500))),
  description: optText(2000), project: optText(200), due: optText(40),
  overdueDays: optNum, moves: optNum, ageDays: optNum, labels: optTexts(30, 100),
});
export const ClaudeTasksBody = loose({
  tasks: v.pipe(v.array(ClaudeTask), v.minLength(1, "between 1 and 80 tasks"), v.maxLength(80, "between 1 and 80 tasks")),
  today: optText(40),
});

export const MottoTagsBody = loose({ names: optTexts(400, 300) });

export const LegendBody = loose({ name: optText(200), steps: optTexts(40, 160), days: optNum });
export const LetterBody = loose({
  week: optText(10), done: optTexts(60, 140), kept: optNum, committedDays: optNum, busiest: optText(12), total: optNum,
  projects: v.pipe(v.nullish(v.array(loose({ name: optText(120), lit: optNum, finished: v.nullish(v.boolean()) })), []), v.transform((xs) => (xs || []).slice(0, 12))),
});

export const ConstellationBody = loose({ goal: optText(600), notes: optText(2000), deadline: optText(10), area: optText(60), today: optText(40) });
export const UnstickBody = loose({ task: optText(300), notes: optText(1000), project: optText(80), tried: optTexts(8, 200), minutesIn: optNum, today: optText(40) });

/** A hobby as the atlas hands it over to be redrawn (domain/atlasRedraw.ts): its lines and places as they stand, and which keep their names. */
const ChartName = v.pipe(v.string(), v.transform((s) => s.slice(0, 80)));
export const ChartBody = loose({
  hobby: optText(60), about: optText(6000), gatePiece: optText(200), levels: optTexts(12, 40),
  lines: v.pipe(
    v.array(loose({ name: ChartName, keep: v.nullish(v.boolean()), places: v.pipe(v.array(loose({ name: ChartName, keep: v.nullish(v.boolean()) })), v.minLength(1), v.maxLength(12)) })),
    v.minLength(1), v.maxLength(6)),
});

export const CommandBody = loose({
  text: optText(300), now: optText(20), today: optText(40),
  tasks: v.pipe(v.nullish(v.array(loose({ id: v.union([v.string(), v.number()]), title: optText(200), when: optText(40) })), []),
    v.transform((xs) => (xs || []).slice(0, 80).map((t) => ({ id: String(t.id).slice(0, 40), title: t.title || "", when: t.when })))),
});

/** The brain dump: the text, the Inbox tasks to file, and what Claude needs to know to sort them. */
export const SortBody = loose({
  text: v.pipe(v.string(), v.maxLength(20000, "at most 20,000 characters")),
  inbox: v.nullish(v.pipe(v.array(loose({ id: str(1, 100), content: v.string(), description: v.nullish(v.string()), project: v.nullish(v.string()) })), v.maxLength(80, "at most 80 tasks"))),
  today: str(0, 80),
  timezone: str(0, 80),
  projects: v.pipe(v.array(loose({ id: str(1, 100), name: v.string(), area: v.nullish(v.string()) })), v.maxLength(1000)),
  labels: v.pipe(v.array(v.string()), v.maxLength(2000)),
  planner: loose({ workDays: v.string(), workHours: v.string(), deepLabel: v.string(), lightLabel: v.string() }),
});

/** A call to one of Arete's operations (POST /api/arete/op/<name>): its arguments, which the engine checks against the operation's own schema. */
export const AreteOpBody = loose({ args: v.optional(v.array(v.unknown()), []) });
/** Arete's keys, handed over by the Arete that stepped aside, with the one-time token Praxis asked with. */
export const AreteKeysBody = loose({
  token: v.pipe(v.string(), v.maxLength(200)),
  keys: v.record(v.picklist(["hevy", "concept2", "anthropic", "withingsClientId", "withingsSecret", "withingsToken", "garmin"]), v.pipe(v.string(), v.maxLength(5000))),
});

export const BackupBody = loose({ action: v.picklist(["pick-folder", "folder", "now", "keep"]), folder: optText(500) });
export const RestoreBody = loose({ name: optText(300), confirm: optText(40) });

export const VaultTextBody = loose({ file: optText(500), text: v.pipe(v.nullish(v.string(), ""), v.transform((s) => s ?? "")) });
export const VaultLogBody = loose({
  note: str(1, 500),
  session: loose({
    date: v.pipe(v.string(), v.regex(/^\d{4}-\d{2}-\d{2}$/, "a YYYY-MM-DD date")),
    title: v.pipe(v.string(), v.transform((s) => s.slice(0, 200))),
    outcome: v.picklist(["done", "partly"]),
    minutes: optNum,
    note: optText(300),
  }),
});

/** A change to tasks (server/changes.ts): moves of tasks there are, new tasks, or a line of text to add. */
const Id = (what: string) => v.pipe(v.string(), v.regex(/^[A-Za-z0-9_-]{1,64}$/, what));
const ChangeId = v.pipe(v.string(), v.regex(/^[A-Za-z0-9-]{8,64}$/, "a change id"));
const Day = v.pipe(v.string(), v.regex(/^\d{4}-\d{2}-\d{2}$/, "a date"));
const lang = v.exactOptional(str(0, 10));
const DueBody = v.union([
  v.object({
    date: v.pipe(v.string(), v.regex(/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/, "a date")),
    string: v.exactOptional(str(0, 300)), is_recurring: v.exactOptional(v.boolean()), lang,
  }),
  v.strictObject({ string: str(1, 300), lang }),
]);
const fields = {
  due: v.optional(v.nullable(DueBody)),
  duration: v.optional(v.nullable(v.object({ amount: v.pipe(v.number(), v.integer(), v.minValue(1)), unit: v.picklist(["minute", "day"]) }))),
  labels: v.optional(v.pipe(v.array(str(1, 100)), v.maxLength(500))),
  description: v.optional(str(0, 16384)),
  priority: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(4))),
  deadline: v.optional(v.nullable(v.object({ date: Day }))),
  project_id: v.optional(Id("a project id")),
};
export const ChangeBody = v.pipe(loose({
  id: ChangeId, what: v.picklist(CHANGE_KINDS),
  moves: v.optional(v.pipe(v.array(v.object({ ...fields, id: Id("a task id"), content: v.optional(str(1, 2000)), close: v.optional(v.boolean()), seen: v.optional(str(1, 60)) })), v.maxLength(500)), []),
  adds: v.optional(v.pipe(v.array(v.object({ ...fields, key: Id("a key"), content: str(1, 2000), parent_id: v.optional(Id("a task id")), child_order: v.optional(v.number()) })), v.maxLength(200)), []),
  quick: v.optional(v.object({ text: str(1, 2000), today: v.optional(Day) })),
}), v.check((b) => !!(b.moves.length || b.adds.length || b.quick), "a change to make"));
export const UndoBody = loose({ id: ChangeId });

export const ConfigPatchBody = loose({ set: v.nullish(plainObject), unset: v.nullish(v.array(v.string())) });
export const ConfigBody = plainObject;

export const CalendarTestBody = loose({ url: optText(2000) });
