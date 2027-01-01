// Every request body the window sends to the local server is checked against a schema (src/domain/requests.ts).
// The bodies below are the ones the window really sends; the fuzzing feeds every schema random JSON.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import fc from "fast-check";
import * as B from "../src/domain/requests";
import { check } from "../src/domain/validate";
import { createPraxisServer } from "../server/app";

const ok = <T>(r: { ok: true; value: T } | { ok: false; error: string }): T => { assert.ok(r.ok, r.ok ? "" : r.error); return (r as { value: T }).value; };
const refused = (r: { ok: boolean }, why: string) => assert.equal(r.ok, false, why);

test("the bodies the window sends are accepted, with text cut to the old lengths", () => {
  assert.deepEqual(ok(check(B.AiBody, { provider: "cli" })), { provider: "cli" });
  assert.equal(ok(check(B.NudgeBody, { action: "done", key: "k".repeat(500) })).key?.length, 200);
  ok(check(B.GateBody, { action: "snooze", at: 1764000000000, reason: "lunch" }));
  ok(check(B.WallpaperBody, { action: "folder", folder: "C:\\Pictures\\Mottos" }));
  ok(check(B.TrayBody, { img16: "data:image/png;base64,AAAA", img32: "data:image/png;base64,BBBB", tip: "3 left" }));
  ok(check(B.MiniFitBody, { height: 412.5 }));
  ok(check(B.ClaudeTasksBody, { today: "Mon Mar 02 2026", tasks: [{ id: "1", content: "Call the bank", description: "", project: undefined, overdueDays: 4, moves: 2 }] }));
  ok(check(B.ClaudeTasksBody, { today: "x", tasks: [{ id: "1", content: "Old thing", project: "Home", due: "2026-01-01", ageDays: 90, labels: ["deep"], description: "" }] }));
  ok(check(B.LegendBody, { name: "Run a 5k", steps: ["Buy shoes", "Run once"], days: 30 }));
  const letter = ok(check(B.LetterBody, { week: "2026-03-01", done: ["a", "b"], kept: 3, committedDays: 5, projects: [{ name: "P", lit: 2, finished: false, extra: 1 }], busiest: null, total: 7, more: "kept" }));
  assert.equal(letter.projects.length, 1);
  ok(check(B.ConstellationBody, { goal: "Ship it", notes: "", deadline: undefined, area: "Work", today: "Monday, March 2" }));
  ok(check(B.UnstickBody, { task: "Write", notes: "", project: "Book", tried: ["Open the doc"], minutesIn: 12, today: "Monday" }));
  const chart = ok(check(B.ChartBody, { hobby: "Piano", about: "a".repeat(7000), gatePiece: "A piece", levels: ["Level 1"], lines: [{ name: "Basics", keep: true, places: [{ name: "n".repeat(200), keep: false }, { name: "Chords" }] }] }));
  assert.equal(chart.about?.length, 6000);
  assert.equal(chart.lines[0]?.places[0]?.name.length, 80);
  refused(check(B.ChartBody, { hobby: "Piano", about: "x", lines: [] }), "a hobby with no lines");
  refused(check(B.ChartBody, { hobby: "Piano", about: "x", lines: [{ name: "Basics", places: "Scales" }] }), "places that aren't a list");
  const cmd = ok(check(B.CommandBody, { text: "move dentist to 3pm", now: "2:05 PM", today: "Mon", tasks: [{ id: "1", title: "Dentist", when: undefined }] }));
  assert.deepEqual(cmd.tasks, [{ id: "1", title: "Dentist", when: undefined }]);
  ok(check(B.SortBody, { text: "buy milk", inbox: [{ id: "1", content: "x", description: "" }], today: "Monday, 2026-03-02", timezone: "America/Los_Angeles",
    projects: [{ id: "p", name: "Inbox", area: undefined }], labels: ["errand"], planner: { workDays: "Mon", workHours: "9–5", deepLabel: "deep", lightLabel: "light" } }));
  ok(check(B.BackupBody, { action: "now" }));
  ok(check(B.RestoreBody, { name: "praxis-2026-03-01.zip", confirm: "restore" }));
  assert.equal(ok(check(B.VaultTextBody, {})).text, "");
  ok(check(B.VaultLogBody, { note: "Art/Hub.md", session: { date: "2026-03-02", title: "Sketch", outcome: "partly", minutes: 30, note: "bars 9–16" } }));
  ok(check(B.ConfigPatchBody, { set: { ui: {} }, unset: ["old"] }));
  ok(check(B.CalendarTestBody, { url: "https://calendar.google.com/x.ics" }));
});

test("wrong types are refused, naming the field and not the value", () => {
  refused(check(B.AiBody, { provider: "gpt" }), "unknown provider");
  refused(check(B.WallpaperBody, { action: "format-disk" }), "unknown wallpaper action");
  refused(check(B.TrayBody, { img16: "data:image/jpeg;base64,AA", img32: "data:image/png;base64,AA" }), "not a PNG");
  refused(check(B.TrayBody, { img16: "data:image/png;base64," + "A".repeat(60_000), img32: "data:image/png;base64,AA" }), "too large");
  refused(check(B.ClaudeTasksBody, { tasks: [] }), "no tasks");
  refused(check(B.ClaudeTasksBody, { tasks: Array.from({ length: 81 }, (_, i) => ({ id: String(i), content: "x" })) }), "81 tasks");
  refused(check(B.ClaudeTasksBody, { tasks: [{ content: "no id" }] }), "a task with no id");
  refused(check(B.SortBody, { text: "x".repeat(20001), today: "", timezone: "", projects: [], labels: [], planner: { workDays: "", workHours: "", deepLabel: "", lightLabel: "" } }), "too long");
  refused(check(B.SortBody, { text: "x" }), "no context");
  refused(check(B.BackupBody, { action: "delete-everything" }), "unknown backup action");
  refused(check(B.VaultLogBody, { note: "a", session: { date: "tomorrow", title: "x", outcome: "done" } }), "not a date");
  refused(check(B.VaultLogBody, { note: "a", session: { date: "2026-01-01", title: "x", outcome: "skipped" } }), "not an outcome");
  refused(check(B.ConfigPatchBody, { set: [1, 2] }), "set a list");
  refused(check(B.ConfigPatchBody, { unset: [1] }), "unset not strings");
  refused(check(B.ConfigBody, []), "settings a list");
  refused(check(B.NudgeBody, { action: 5 }), "a number for a string");
  const r = check(B.KeyBody, { key: { secret: "sk-ant-private" } });
  assert.equal(r.ok, false);
  if (!r.ok) { assert.match(r.error, /^key: expected/); assert.doesNotMatch(r.error, /sk-ant/); }
});

const SCHEMAS = Object.entries(B).filter(([, s]) => s && typeof s === "object" && "~standard" in s) as [string, Parameters<typeof check>[0]][];

test("property: every request schema answers any JSON with a value or a reason, never a crash", () => {
  assert.ok(SCHEMAS.length >= 20, `found ${SCHEMAS.length} schemas`);
  for (const [name, schema] of SCHEMAS) {
    fc.assert(fc.property(fc.jsonValue(), (j) => {
      const r = check(schema, j);
      if (!r.ok) assert.ok(r.error.length > 0 && r.error.length < 400, name);
    }), { numRuns: 300 });
  }
});

test("property: text that passes is never longer than the limit the server uses", () => {
  fc.assert(fc.property(fc.record({ task: fc.string({ maxLength: 2000 }), notes: fc.string({ maxLength: 3000 }), tried: fc.array(fc.string({ maxLength: 400 }), { maxLength: 20 }), minutesIn: fc.double() }, { requiredKeys: [] }), (body) => {
    const r = check(B.UnstickBody, body);
    if (!r.ok) return;
    assert.ok((r.value.task?.length ?? 0) <= 300);
    assert.ok((r.value.notes?.length ?? 0) <= 1000);
    assert.ok(r.value.tried.length <= 8 && r.value.tried.every((t) => t.length <= 200));
    assert.ok(r.value.minutesIn === undefined || Number.isFinite(r.value.minutesIn));
  }), { numRuns: 500 });
});

test("the server answers a bad body with 400 and a log line, not a crash", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "praxis-req-"));
  const lines: string[] = [];
  const { server, listen } = createPraxisServer({ dataDir: dir, staticDir: dir, log: (m) => lines.push(m) });
  const port = await listen(0);
  const post = (p: string, body: string) => fetch(`http://localhost:${port}${p}`, { method: "POST", headers: { "X-Planner": "1" }, body });
  try {
    // Before, a token request that wasn't JSON fell through to "Couldn't reach Todoist".
    assert.equal((await post("/api/token", "{not json")).status, 400);
    const r = await post("/api/token", JSON.stringify({ token: 12345 }));
    assert.equal(r.status, 400);
    assert.match((await r.json() as { error: string }).error, /token: expected string/);
    assert.equal((await post("/api/ai", JSON.stringify({ provider: "cli" }))).status, 200);
    assert.equal((await post("/api/backup", JSON.stringify({ action: "wipe" }))).status, 400);
    assert.equal((await post("/api/config/patch", JSON.stringify({ unset: [1] }))).status, 400);
    assert.deepEqual(lines.map((l) => l.split(":")[0]), ["Refused POST /api/token", "Refused POST /api/backup", "Refused POST /api/config/patch"]);
  } finally {
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
