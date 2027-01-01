// Claude's answers are checked before they reach the window: a list item that can't be used is dropped, a field of the
// wrong type is left out, and an answer without its list is "incomplete". Uses a fake Messages API on this machine.
import test from "node:test";
import assert from "node:assert/strict";
import http from "http";
import fc from "fast-check";
import * as A from "../src/domain/claudeAnswers";
import { chartHobby, ClaudeError, drawConstellation, readCommand, sortDump, tagMottos, type Auth } from "../server/claude";

test("a list keeps the items that fit and counts the rest", () => {
  const r = A.readList(A.FirstStep, [{ id: "1", step: "Open the form" }, { id: 2, step: "x" }, null, "step", { id: "3", step: "  " }, { id: "4", step: " Call ", extra: 1 }]);
  assert.deepEqual(r?.items, [{ id: "1", step: "Open the form" }, { id: "4", step: "Call", extra: 1 }]);
  assert.equal(r?.dropped, 4);
  assert.equal(A.readList(A.FirstStep, { not: "a list" }), null);
});

test("a field of the wrong type is left out instead of losing the task", () => {
  const r = A.readList(A.SortedTask, [{ content: "Buy milk", project_id: 7, duration_min: "15", willpower: "huge", priority: 9, date: "2026-03-02", labels: "errand" }]);
  assert.deepEqual(JSON.parse(JSON.stringify(r?.items)), [{ content: "Buy milk", date: "2026-03-02" }]);
});

test("the command bar only passes on a known kind and the fields Praxis reads", () => {
  const r = A.readList(A.Command, [{ kind: "move", taskId: "1", time: "15:00", day: 1.2, sneaky: "<script>" }, { kind: "delete_all" }]);
  assert.equal(r?.dropped, 1);
  assert.equal(r?.items[0].kind, "move");
  assert.equal(r?.items[0].day, 1);
  assert.ok(!("sneaky" in (r?.items[0] || {})));
});

test("property: every answer schema reads any JSON without throwing", () => {
  const items = [A.SortedTask, A.Question, A.FirstStep, A.BacklogDecision, A.TinyVersion, A.ConstellationStep, A.ChartLine, A.NextMove, A.MottoTag, A.Legend, A.Paragraph, A.Command];
  fc.assert(fc.property(fc.jsonValue(), fc.array(fc.jsonValue(), { maxLength: 6 }), (one, many) => {
    for (const s of items) {
      assert.equal(A.readList(s, one) === null, !Array.isArray(one));
      const r = A.readList(s, many)!;
      assert.equal(r.items.length + r.dropped, many.length);
    }
  }), { numRuns: 500 });
});

// ---------- end to end against a fake Messages API ----------
async function withFakeApi(reply: (body: { tools: { name: string }[] }) => unknown, fn: () => Promise<void>, status = 200) {
  const server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c)).on("end", () => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(reply(JSON.parse(raw || "{}"))));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const was = process.env.ANTHROPIC_BASE;
  process.env.ANTHROPIC_BASE = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  try { await fn(); } finally { process.env.ANTHROPIC_BASE = was; if (was === undefined) delete process.env.ANTHROPIC_BASE; server.close(); }
}
const auth: Auth = { kind: "api", key: "sk-ant-test" };
const toolUse = (input: unknown) => (b: { tools: { name: string }[] }) => ({ stop_reason: "tool_use", content: [{ type: "text", text: "hi" }, { type: "tool_use", name: b.tools[0].name, input }] });
const ctx = { text: "milk", today: "Monday", timezone: "UTC", projects: [{ id: "p", name: "Inbox" }], labels: [], planner: { workDays: "", workHours: "", deepLabel: "deep", lightLabel: "light" } };

test("the brain dump keeps the tasks it can use and drops the rest", async () => {
  await withFakeApi(toolUse({ tasks: [{ content: "Buy milk", project_id: "p", duration_min: 15, willpower: "light", priority: 1 }, { project_id: "p" }, 42], questions: ["Which shop?", 7] }), async () => {
    const r = await sortDump(auth, ctx);
    assert.deepEqual(r.tasks.map((t) => t.content), ["Buy milk"]);
    assert.deepEqual(r.questions, ["Which shop?"]);
  });
});

test("an answer without its list, or not shaped like a reply, is 'incomplete', not a crash", async () => {
  for (const reply of [toolUse({ tasks: "none" }), toolUse(null), toolUse([1]), () => ({ content: "nope" }), () => null, () => [1, 2], () => ({ content: [{ type: "tool_use", name: "other", input: { tasks: [] } }] })]) {
    await withFakeApi(reply, async () => {
      await assert.rejects(sortDump(auth, ctx), (e: unknown) => e instanceof ClaudeError && e.status === 502);
    });
  }
});

test("motto tags only for the names asked about, the command only with a known kind, a constellation's name falls back to the goal", async () => {
  await withFakeApi(toolUse({ tags: [{ name: "a.png", time: "night" }, { name: "b.png", time: "noon" }, { name: "other.png", time: "day" }] }), async () => {
    assert.deepEqual(await tagMottos(auth, ["a.png", "b.png"]), { "a.png": "night" });
  });
  await withFakeApi(toolUse({ commands: [{ kind: "format_disk" }] }), async () => {
    await assert.rejects(readCommand(auth, { text: "x", now: "", today: "", tasks: [] }), (e: unknown) => e instanceof ClaudeError && e.status === 502);
  });
  await withFakeApi(toolUse({ name: 12, steps: [{ title: "Start", minutes: 20, effort: "light" }, { title: "" }] }), async () => {
    const r = await drawConstellation(auth, { goal: "Run a 5k", today: "Monday" });
    assert.equal(r.name, "Run a 5k");
    assert.deepEqual(r.steps.map((s) => s.title), ["Start"]);
  });
});

test("a hobby handed over to be redrawn says which names stay, and the answer's lines are read whatever they hold", async () => {
  let asked: { system?: string; messages?: { content: string }[] } = {};
  const lines = [{ name: "Basics", keep: true, places: [{ name: "Scales", keep: true }, { name: "Chords", keep: false }] }, { name: "Pieces", keep: false, places: [{ name: "A tune", keep: false }, { name: "A duet", keep: false }] }];
  await withFakeApi((b) => { asked = b as typeof asked; return toolUse({ gate_piece: "  A tune played through  ", lines: [{ name: " Basics ", places: ["Scales", 4] }, { places: ["x"] }, "no", { name: "Pieces", places: ["A round", "A duet"] }] })(b); }, async () => {
    const r = await chartHobby(auth, { hobby: "Piano", about: "I play a little", gatePiece: "A piece", levels: ["Level 1", "Level 2"], lines });
    assert.deepEqual(r.lines.map((l) => l.name), ["Basics", "Pieces"]);          // the two that aren't lines are dropped
    assert.deepEqual(r.lines[0]?.places, ["Scales", 4]);
    assert.equal(r.gatePiece, "A tune played through");
  });
  const user = asked.messages?.[0]?.content ?? "";
  assert.match(user, /^Hobby: Piano$/m);
  assert.match(user, /^1\. Basics \[keep\]: Scales \[keep\] \| Chords$/m);
  assert.match(user, /^2\. Pieces: A tune \| A duet$/m);
  assert.match(user, /I play a little$/);
  assert.match(asked.system ?? "", /exactly 2 lines.*exactly 2 places/);
  await withFakeApi(toolUse({ lines: "none" }), async () => {
    await assert.rejects(chartHobby(auth, { hobby: "Piano", about: "x", gatePiece: "", levels: [], lines }), (e: unknown) => e instanceof ClaudeError && e.status === 502);
  });
});

test("an API error's message is read safely whatever its shape", async () => {
  for (const body of [{ error: { message: "bad thing" } }, { error: "flat" }, null, [1]]) {
    await withFakeApi(() => body, async () => {
      await assert.rejects(sortDump(auth, ctx), (e: unknown) => e instanceof ClaudeError && e.status === 400);
    }, 400);
  }
});
