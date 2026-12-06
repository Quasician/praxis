// Arete's engine inside Praxis's server (src/domain/combined.ts, server/arete.ts, server/areteOwner.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import { createRequire } from "module";
import { createPraxisServer } from "../server/app";
import { combinedMode, opNameOf } from "../src/domain/combined";
import type { AreteDay, BridgeTraining } from "../arete/src/shared/bridge";

const wasmFile = createRequire(import.meta.url).resolve("sql.js/dist/sql-wasm.wasm");

test("the engine runs wherever the app hosts it, unless PRAXIS_COMBINED is off", () => {
  assert.equal(combinedMode(undefined, true), "on");
  assert.equal(combinedMode("on", true), "on");
  assert.equal(combinedMode("look", true), "on", "look-only is gone: anything but off is on");
  assert.equal(combinedMode("off", true), "off");
  assert.equal(combinedMode(undefined, false), "off", "no host, no engine");
  assert.equal(combinedMode("on", false), "off");
});

test("an operation's name comes from the path, letters only", () => {
  assert.equal(opNameOf("/api/arete/op/listWeights"), "listWeights");
  for (const p of ["/api/arete/op/", "/x/api/arete/op/getWeek", "/api/arete/op/list-weights", "/api/arete/op/a/b", "/api/arete/op/__proto__", "/api/arete/opx/getWeek", `/api/arete/op/${"a".repeat(41)}`]) {
    assert.equal(opNameOf(p), null, p);
  }
});

/** A stand-in key vault (the desktop app's is safeStorage): reversible, and visibly not the plain text. */
const FAKE_VAULT = {
  available: () => true,
  encrypt: (t: string) => Buffer.from([...t].reverse().join(""), "utf8"),
  decrypt: (d: Buffer) => [...d.toString("utf8")].reverse().join(""),
};

/**
 * A Praxis server on a fresh data folder. PRAXIS_COMBINED is "on" (development, the checks: no claim, no syncs of its own)
 * unless given; `app: true` starts it as the desktop app does, with none.
 */
async function praxis(o: { dir?: string; env?: string; app?: boolean; engine?: boolean; token?: string; vault?: string; keyVault?: boolean } = {}) {
  const dir = o.dir ?? fs.mkdtempSync(path.join(os.tmpdir(), "praxis-arete-"));
  if (o.vault) {
    fs.writeFileSync(path.join(dir, "praxis.config.json"), JSON.stringify({ configVersion: 2, vault: { path: o.vault, notes: [] } }));
  }
  if (o.token) fs.writeFileSync(path.join(dir, ".env"), `TODOIST_TOKEN=${o.token}\n`);
  const env = o.app ? undefined : o.env ?? "on";
  if (env) process.env.PRAXIS_COMBINED = env; else delete process.env.PRAXIS_COMBINED;
  const lines: string[] = [];
  const s = createPraxisServer({ dataDir: dir, staticDir: dir, appVersion: "5.99.0", log: (m) => lines.push(m),
    ...(o.engine === false ? {} : { arete: { wasmFile, ...(o.keyVault ? { keys: FAKE_VAULT } : {}) } }) });
  const port = await s.listen(0);
  const call = async (name: string, args?: unknown, headers: Record<string, string> = { "X-Planner": "1" }) => {
    const r = await fetch(`http://localhost:${port}/api/arete/op/${name}`, { method: "POST", headers, body: JSON.stringify(args === undefined ? {} : { args }) });
    return { status: r.status, body: await r.json() as { value?: unknown; error?: string } };
  };
  const state = async () => (await (await fetch(`http://localhost:${port}/api/arete/engine`, { headers: { "X-Planner": "1" } })).json() as { mode: string; changes: number });
  const mode = async () => (await state()).mode;
  const postRaw = (route: string, body: unknown) => fetch(`http://localhost:${port}${route}`, { method: "POST", headers: { "X-Planner": "1" }, body: JSON.stringify(body) });
  const post = async (route: string, body: unknown) => (await (await postRaw(route, body)).json()) as unknown;
  const postStatus = async (route: string, body: unknown) => (await postRaw(route, body)).status;
  const done = () => { s.close(); delete process.env.PRAXIS_COMBINED; };
  return { dir, call, mode, state, lines, done, post, postStatus };
}

test("with PRAXIS_COMBINED off, the engine is never loaded and its route answers 404", async () => {
  const p = await praxis({ env: "off" });
  try {
    assert.equal(await p.mode(), "off");
    const r = await p.call("appInfo", []);
    assert.equal(r.status, 404);
    assert.match(r.body.error ?? "", /off/);
    assert.ok(!fs.existsSync(path.join(p.dir, "arete")), "no Arete data folder appears while it's off");
  } finally { p.done(); }
  // A server given nothing for the engine stays off.
  const q = await praxis({ engine: false });
  try {
    assert.equal(await q.mode(), "off");
    assert.equal((await q.call("appInfo", [])).status, 404);
  } finally { q.done(); }
});

/** The Arete app's data folder with a weigh-in and a key, and its owner file as Arete 0.34 writes it while it runs. */
async function installedArete(owner: Record<string, unknown> | null) {
  const arete = await praxis();
  await arete.call("addWeight", [{ date: "2026-12-01", kg: 80.5 }]);
  arete.done();
  const source = path.join(arete.dir, "arete");
  const settingsFile = path.join(source, "settings.json");
  const stored = fs.existsSync(settingsFile) ? JSON.parse(fs.readFileSync(settingsFile, "utf8")) as Record<string, unknown> : {};
  fs.writeFileSync(settingsFile, JSON.stringify({ ...stored, units: "kg", secrets: { hevy: "bWFkZS11cC1rZXk=" } }));
  const say = (o: Record<string, unknown>) => {
    fs.mkdirSync(path.join(source, "bridge"), { recursive: true });
    fs.writeFileSync(path.join(source, "bridge", "arete-owner.json"), JSON.stringify(o));
  };
  if (owner) say(owner);
  return { source, say };
}

test("in the app: Praxis claims Arete's writes, and copies the Arete app's data in once, without its keys", async () => {
  const a = await installedArete({ version: "0.35.0", heartbeat: new Date().toISOString(), quietAt: null, takenBackAt: null });
  const before = fs.readFileSync(path.join(a.source, "arete.sqlite"));
  process.env.PRAXIS_ARETE_DATA = a.source;
  const p = await praxis({ app: true });
  try {
    const claim = JSON.parse(fs.readFileSync(path.join(p.dir, "bridge", "praxis-claim.json"), "utf8")) as { version: string };
    assert.equal(claim.version, "5.99.0", "claimed at start, so the Arete app steps aside");
    assert.equal(await p.mode(), "on");
    const kgs = () => p.call("listWeights", ["2026-11-01", "2026-12-31"]).then((r) => (r.body.value as { kg: number }[]).map((w) => w.kg));
    assert.deepEqual(await kgs(), [80.5], "the Arete app's data, now Praxis's");
    assert.equal(((await p.call("getSettings", [])).body.value as { units: string }).units, "kg");
    assert.deepEqual((await p.state() as unknown as { engine: { found: boolean; imported: boolean } }).engine, { found: true, imported: true });
    assert.ok(!fs.readFileSync(path.join(p.dir, "arete", "settings.json"), "utf8").includes("bWFkZS11cC1rZXk="), "keys stay behind");
    assert.equal((await p.call("addWeight", [{ date: "2026-12-02", kg: 81 }])).status, 200, "and Praxis writes");
    assert.deepEqual(fs.readFileSync(path.join(a.source, "arete.sqlite")), before, "the Arete app's file is never changed");
  } finally { p.done(); }
  // Started again: Praxis's own data stays, whatever the Arete app has.
  const q = await praxis({ dir: p.dir, app: true });
  try {
    assert.deepEqual((await q.call("listWeights", ["2026-11-01", "2026-12-31"])).body.value instanceof Array, true);
    assert.deepEqual(((await q.call("listWeights", ["2026-11-01", "2026-12-31"])).body.value as { kg: number }[]).map((w) => w.kg), [80.5, 81]);
    assert.deepEqual((await q.state() as unknown as { engine: { imported: boolean } }).engine.imported, false);
  } finally { q.done(); }
  // With no Arete app on this computer, Arete's side starts empty.
  process.env.PRAXIS_ARETE_DATA = path.join(a.source, "nowhere");
  const r = await praxis({ app: true });
  try {
    assert.deepEqual((await r.call("listWeights", ["2026-11-01", "2026-12-31"])).body.value, []);
    assert.deepEqual((await r.state() as unknown as { engine: { found: boolean } }).engine.found, false);
  } finally { r.done(); delete process.env.PRAXIS_ARETE_DATA; }
});

test("on: changes are made and kept, and saved on close for the next start", async () => {
  const p = await praxis({ env: "on" });
  try {
    const w = await p.call("addWeight", [{ date: "2026-12-01", kg: 80.5 }]);
    assert.equal(w.status, 200);
    assert.equal((w.body.value as { kg: number }).kg, 80.5);
    // An operation with nothing to answer answers {} (no value).
    assert.deepEqual((await p.call("logWindowError", ["made-up window error"])).body, {});
  } finally { p.done(); }
  const again = await praxis({ dir: p.dir, env: "on" });
  try {
    const list = (await again.call("listWeights", ["2026-11-01", "2026-12-31"])).body.value as { kg: number }[];
    assert.deepEqual(list.map((x) => x.kg), [80.5]);
  } finally { again.done(); }
});

test("the route keeps the server's rules: this machine and Praxis's page only, checked arguments, known operations", async () => {
  const p = await praxis({ env: "on" });
  try {
    assert.equal((await p.call("appInfo", [], {})).status, 403, "no X-Planner header");
    const bad = await p.call("getWeek", ["soon"]);
    assert.equal(bad.status, 400);
    assert.match(bad.body.error ?? "", /couldn't read that request \(0: expected/);
    assert.ok(!(bad.body.error ?? "").includes("soon"), "the reason names the field, not what was in it");
    assert.equal((await p.call("getWeek", "2026-12-07")).status, 400, "args must be a list");
    assert.equal((await p.call("toString", [])).status, 404);
    assert.equal((await p.call("copyDiagnostics", [])).status, 404, "Arete's desktop-only calls aren't operations here");
    assert.equal((await p.call("appInfo")).status, 200, "no args at all means none");
  } finally { p.done(); }
});

test("the engine uses Praxis's Todoist connection, and keys need a vault (npm run serve has none)", async () => {
  const p = await praxis({ env: "on", token: "made-up-todoist-token" });
  try {
    const s = (await p.call("getSettings", [])).body.value as { secrets: Record<string, boolean>; canEncrypt: boolean };
    assert.equal(s.secrets["todoist"], true);
    assert.equal(s.canEncrypt, false);
    const t = await p.call("setSecret", ["todoist", "another-made-up-token"]);
    assert.equal(t.status, 422);
    assert.match(t.body.error ?? "", /comes from Praxis/);
    const k = await p.call("setSecret", ["hevy", "made-up-hevy-key"]);
    assert.equal(k.status, 422);
    assert.match(k.body.error ?? "", /not saved/);
    const stored = fs.readdirSync(path.join(p.dir, "arete")).map((f) => fs.readFileSync(path.join(p.dir, "arete", f)).toString("latin1")).join("\n");
    assert.ok(!stored.includes("made-up"), "no key or token in Arete's files");
  } finally { p.done(); }
});

test("the window's client calls one operation by name with its arguments and gives back its answer", async () => {
  const { areteOp } = await import("../src/data/areteEngine");
  const real = globalThis.fetch;
  const seen: { url: string; init: RequestInit }[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    seen.push({ url, init });
    return url.endsWith("/addWeight")
      ? new Response(JSON.stringify({ error: "Arete couldn't read that request (0: expected)." }), { status: 400 })
      : new Response(JSON.stringify({ value: [{ id: 1, kg: 80.5 }] }), { status: 200 });
  }) as typeof fetch;
  try {
    const list = await areteOp("listWeights", "2026-11-01", "2026-12-31");
    assert.deepEqual(list.map((w) => w.kg), [80.5]);
    assert.equal(seen[0]?.url, "/api/arete/op/listWeights");
    assert.deepEqual(JSON.parse(String(seen[0]?.init.body)), { args: ["2026-11-01", "2026-12-31"] });
    await assert.rejects(areteOp("addWeight", { date: "2026-12-01", kg: 80.5 }), (e: Error & { status?: number }) => e.status === 400 && /couldn't read/.test(e.message));
  } finally { globalThis.fetch = real; }
});

test("Praxis asks the engine for Arete's day, week and training, and the change counter moves on writes only", async () => {
  const p = await praxis({ env: "on" });
  try {
    assert.equal((await p.state()).changes, 0);
    const day = (await p.call("dayView", [])).body.value as AreteDay;
    assert.equal(day.app, "arete");
    assert.equal(day.appVersion, "5.99.0");
    assert.deepEqual(day.habits, []);
    assert.equal((await p.call("weekReview", [])).body.value, null, "no habits yet, so no review");
    assert.equal(((await p.call("trainingHistory", [])).body.value as BridgeTraining).days.length, 28);
    assert.equal((await p.state()).changes, 0, "asking changes nothing");
    assert.equal((await p.call("addWeight", [{ date: "2026-12-01", kg: 80.5 }])).status, 200);
    assert.equal((await p.state()).changes, 1);
    assert.equal((await p.call("addWeight", [])).status, 400);
    assert.equal((await p.state()).changes, 1, "a write refused before it ran changed nothing");
  } finally { p.done(); }
});

test("the engine's reading notes go to Praxis's vault, the one set in Praxis", async () => {
  const vault = fs.mkdtempSync(path.join(os.tmpdir(), "praxis-vault-"));
  fs.mkdirSync(path.join(vault, ".obsidian"));
  const p = await praxis({ env: "on", vault });
  try {
    assert.equal(((await p.call("readingPlan", [])).body.value as { vault: string | null }).vault, vault);
  } finally { p.done(); }
  const q = await praxis({ env: "on" });
  try {
    assert.equal(((await q.call("readingPlan", [])).body.value as { vault: string | null }).vault, null, "no vault set in Praxis, none used");
  } finally { q.done(); }
});

test("Praxis tells the engine of a habit tick, and can take it back; each moves the change counter", async () => {
  const p = await praxis({ env: "on" });
  try {
    const habit = { id: "h1", name: "Made-up row", kind: "row", days: [0, 1, 2, 3, 4, 5, 6], cue: "After coffee", time: null,
      fullMinutes: 20, minimumMinutes: 5, startDate: "2026-01-01", active: true, todoistTaskIds: ["t-row"] };
    assert.equal((await p.call("updateSettings", [{ habits: [habit] }])).status, 200);
    const before = (await p.state()).changes;
    assert.equal((await p.call("tickHabitTask", ["t-row", "tiny"])).status, 200);
    const day = (await p.call("dayView", [])).body.value as AreteDay;
    assert.equal(day.habits[0]?.doneToday, "minimum");
    assert.deepEqual(day.ticks.map((t) => [t.taskId, t.how]), [["t-row", "tiny"]]);
    assert.equal((await p.state()).changes, before + 1);
    assert.deepEqual((await p.call("undoHabitTick", ["t-row"])).body.value, { undone: true, movedOn: false });
    assert.equal((await p.state()).changes, before + 2);
    assert.equal(((await p.call("dayView", [])).body.value as AreteDay).habits[0]?.doneToday, "none");
    const t = await p.call("tickHabitTask", ["not-a-habit", "done"]);
    assert.equal(t.status, 422);
    assert.match(t.body.error ?? "", /isn’t one of your habits/);
  } finally { p.done(); }
});

test("6.1: Praxis asks the Arete app that stepped aside for its keys, and keeps only what it asked for", async () => {
  const a = await installedArete({ version: "0.35.0", heartbeat: new Date(Date.now() - 10 * 60_000).toISOString(), quietAt: null, takenBackAt: null });
  process.env.PRAXIS_ARETE_DATA = a.source;
  const p = await praxis({ app: true, keyVault: true });
  try {
    await p.state();
    const askFile = path.join(p.dir, "bridge", "praxis-keys.json");
    const ask = JSON.parse(fs.readFileSync(askFile, "utf8")) as { port: number; token: string; want: string[] };
    assert.ok(ask.port > 0 && ask.token.length >= 16);
    assert.deepEqual(ask.want, ["hevy", "concept2", "anthropic", "withingsClientId", "withingsSecret", "withingsToken", "garmin"]);
    assert.equal(await p.postStatus("/api/arete/keys", { token: "not-the-token-at-all-000", keys: { hevy: "made-up-hevy" } }), 403);
    // What Arete 0.35 sends: every key it has, in this order. The Withings sign-in token (which the window can't set)
    // and the keys after it are kept too (6.1.1: in 6.1.0 the token stopped the rest, so Withings and Garmin never came).
    const sent = { hevy: "made-up-hevy", concept2: "  ", anthropic: "made-up-claude", withingsClientId: "made-up-wid",
      withingsSecret: "made-up-wsec", withingsToken: JSON.stringify({ access: "made-up-a", refresh: "made-up-r", until: 1 }), garmin: "made-up-garmin" };
    assert.deepEqual(await p.post("/api/arete/keys", { token: ask.token, keys: sent }), { saved: 6, failed: 0 });
    const st = (await p.call("getSettings", [])).body.value as { secrets: Record<string, boolean> };
    for (const n of ["hevy", "anthropic", "withingsClientId", "withingsSecret", "withingsToken", "garmin"]) assert.equal(st.secrets[n], true, n);
    assert.equal(st.secrets["concept2"], false, "an empty key isn't kept");
    assert.ok(!fs.readFileSync(path.join(p.dir, "arete", "settings.json"), "utf8").includes("made-up-hevy"), "kept in the vault, never in the clear");
    assert.ok(!fs.existsSync(askFile), "the ask is gone once answered");
    assert.equal(await p.postStatus("/api/arete/keys", { token: ask.token, keys: { hevy: "another" } }), 403, "answered once");
    assert.equal(await p.postStatus("/api/arete/keys", { token: ask.token, keys: { todoist: "made-up" } }), 400, "never Todoist's");
  } finally { p.done(); delete process.env.PRAXIS_ARETE_DATA; }
});
