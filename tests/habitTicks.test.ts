// A habit's tick, from Praxis's window to Todoist: the whole server with Arete's engine, against the stand-in Todoist.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import { createRequire } from "module";
import type { AddressInfo } from "net";
// @ts-expect-error a plain script, without types
import { startFakeTodoist } from "../scripts/app-check/fake-todoist.mjs";
import { createPraxisServer } from "../server/app";
import type { AreteDay } from "../arete/src/shared/bridge";
import type { Recent } from "../src/domain/recent";
import type { Task } from "../src/lib/types";

interface Fake { server: import("http").Server; sent: { type: string; id?: string }[]; tasks: () => Task[]; completeOutside: (id: string) => boolean; setDown: (on: boolean) => void }

test("habit ticks: finished once whoever ticks, taken back whole, and kept while Todoist is down", async () => {
  const fake = (startFakeTodoist as (port: number, now: Date) => Fake)(0, new Date());
  await new Promise((r) => fake.server.once("listening", r));
  const base = `http://127.0.0.1:${(fake.server.address() as AddressInfo).port}`;
  process.env.ARETE_TODOIST_BASE = base; process.env.PRAXIS_COMBINED = "on";   // before the engine is loaded
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "praxis-ticks-"));
  fs.writeFileSync(path.join(dir, ".env"), "TODOIST_TOKEN=check\n");
  const s = createPraxisServer({ dataDir: dir, staticDir: dir, appVersion: "9.9.9", todoistBase: base, log: () => undefined,
    arete: { wasmFile: createRequire(import.meta.url).resolve("sql.js/dist/sql-wasm.wasm") } });
  const port = await s.listen(0);
  const post = async (route: string, body: unknown) => (await fetch(`http://localhost:${port}${route}`, { method: "POST", headers: { "X-Planner": "1" }, body: JSON.stringify(body) })).json();
  const op = async <T>(name: string, ...args: unknown[]) => (await post(`/api/arete/op/${name}`, { args }) as { value: T }).value;
  const closes = () => fake.sent.filter((c) => c.type === "close" && c.id === "w0").length;
  const due = () => fake.tasks().find((t) => t.id === "w0")!.due!.date;
  const row = async () => { const d = await op<AreteDay>("dayView"); return { done: d.habits.find((h) => h.taskIds.includes("w0"))?.doneToday, waits: d.ticks.length }; };
  try {
    await op("syncNow");
    const first = due();
    assert.deepEqual(await row(), { done: "none", waits: 0 });

    await op("tickHabitTask", "w0", "done");
    assert.equal(closes(), 1, "finished as soon as it is ticked");
    assert.notEqual(due(), first);
    await op("tickHabitTask", "w0", "done"); await op("syncNow");
    assert.equal(closes(), 1, "a second tick and the habit pass finish nothing more");
    assert.deepEqual(await row(), { done: "full", waits: 0 });
    const recent = async () => (await (await fetch(`http://localhost:${port}/api/changes/recent`, { headers: { "X-Planner": "1" } })).json() as Recent[]).map((r) => [r.said, r.names, r.habit, r.undo, r.undone]);
    assert.deepEqual(await recent(), [["Finished", ["Morning row"], "w0", true, false]], "listed once, with the habit's own undo");

    assert.deepEqual(await op("undoHabitTick", "w0"), { undone: true, movedOn: false });
    assert.equal(due(), first, "the task is back on its date");
    assert.deepEqual(await recent(), [["Finished", ["Morning row"], "w0", false, true]]);
    await op("syncNow");
    assert.deepEqual(await row(), { done: "none", waits: 0 }, "the tick Todoist still has in its log isn't logged again");
    assert.equal(closes(), 1);

    // Ticked on the phone while the window still shows it: logged once, and its next turn is left alone.
    fake.completeOutside("w0");
    const next = due();
    await op("tickHabitTask", "w0", "done"); await op("syncNow");
    assert.deepEqual([closes(), due()], [1, next]);
    assert.equal((await row()).done, "full");
    assert.deepEqual(await op("undoHabitTick", "w0"), { undone: true, movedOn: false });
    await op("syncNow");
    assert.equal((await row()).done, "full", "the phone's own tick still counts");
  } finally { s.close(); fake.server.close(); fake.server.closeAllConnections(); }
});

test("habit ticks: one made while Todoist is down waits and is sent once; taken back meanwhile, it never goes", async () => {
  const fake = (startFakeTodoist as (port: number, now: Date) => Fake)(Number(new URL(process.env.ARETE_TODOIST_BASE!).port), new Date());
  await new Promise((r) => fake.server.once("listening", r));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "praxis-ticks-"));
  fs.writeFileSync(path.join(dir, ".env"), "TODOIST_TOKEN=check\n");
  const start = async () => {
    const s = createPraxisServer({ dataDir: dir, staticDir: dir, appVersion: "9.9.9", todoistBase: process.env.ARETE_TODOIST_BASE!, log: () => undefined,
      arete: { wasmFile: createRequire(import.meta.url).resolve("sql.js/dist/sql-wasm.wasm") } });
    const port = await s.listen(0);
    const post = async (route: string, body: unknown) => (await fetch(`http://localhost:${port}${route}`, { method: "POST", headers: { "X-Planner": "1" }, body: JSON.stringify(body) })).json();
    return { s, post, op: async <T>(name: string, ...args: unknown[]) => (await post(`/api/arete/op/${name}`, { args }) as { value: T }).value };
  };
  const closes = () => fake.sent.filter((c) => c.type === "close" && c.id === "w0").length;
  let app = await start();
  try {
    await app.op("syncNow");
    fake.setDown(true);
    await app.op("tickHabitTask", "w0", "skip");
    assert.deepEqual((await app.op<AreteDay>("dayView")).ticks.map((t) => t.taskId), ["w0"], "still waiting, so the window keeps it out of the lists");
    assert.deepEqual(await app.op("undoHabitTick", "w0"), { undone: true, movedOn: false });
    await app.op("tickHabitTask", "w0", "done");
    app.s.close(); app = await start();
    assert.equal((await app.op<AreteDay>("dayView")).ticks.length, 1, "kept over a restart");
    fake.setDown(false);
    await app.post("/api/changes/send", {});
    assert.equal(closes(), 1);
    await app.op("syncNow");
    const day = await app.op<AreteDay>("dayView");
    assert.deepEqual([closes(), day.ticks.length, day.habits.find((h) => h.taskIds.includes("w0"))?.doneToday], [1, 0, "full"]);
  } finally { app.s.close(); delete process.env.PRAXIS_COMBINED; delete process.env.ARETE_TODOIST_BASE; fake.server.close(); fake.server.closeAllConnections(); }
});
