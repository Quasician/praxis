// The combined app: Arete's engine inside Praxis's server, behind its switch (src/domain/combined.ts, server/arete.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import { createRequire } from "module";
import { createPraxisServer } from "../server/app";
import { combinedMode, opNameOf } from "../src/domain/combined";

const wasmFile = createRequire(import.meta.url).resolve("sql.js/dist/sql-wasm.wasm");

test("the switch: PRAXIS_COMBINED wins, the setting can only choose look-only, anything else is off", () => {
  assert.equal(combinedMode(undefined, undefined), "off");
  assert.equal(combinedMode(undefined, "look"), "look");
  assert.equal(combinedMode(undefined, "on"), "off", "writing from Praxis waits for the move-in step");
  assert.equal(combinedMode(undefined, true), "off");
  assert.equal(combinedMode("on", undefined), "on");
  assert.equal(combinedMode("look", "off"), "look");
  assert.equal(combinedMode("off", "look"), "off");
  assert.equal(combinedMode("yes", "look"), "look", "an unknown value is ignored");
});

test("an operation's name comes from the path, letters only", () => {
  assert.equal(opNameOf("/api/arete/op/listWeights"), "listWeights");
  for (const p of ["/api/arete/op/", "/x/api/arete/op/getWeek", "/api/arete/op/list-weights", "/api/arete/op/a/b", "/api/arete/op/__proto__", "/api/arete/opx/getWeek", `/api/arete/op/${"a".repeat(41)}`]) {
    assert.equal(opNameOf(p), null, p);
  }
});

/** A Praxis server on a fresh data folder, with the switch as given (the setting and PRAXIS_COMBINED). */
async function praxis(o: { dir?: string; setting?: string; env?: string; engine?: boolean; token?: string } = {}) {
  const dir = o.dir ?? fs.mkdtempSync(path.join(os.tmpdir(), "praxis-arete-"));
  if (o.setting) fs.writeFileSync(path.join(dir, "praxis.config.json"), JSON.stringify({ configVersion: 2, combined: o.setting }));
  if (o.token) fs.writeFileSync(path.join(dir, ".env"), `TODOIST_TOKEN=${o.token}\n`);
  if (o.env) process.env.PRAXIS_COMBINED = o.env; else delete process.env.PRAXIS_COMBINED;
  const lines: string[] = [];
  const s = createPraxisServer({ dataDir: dir, staticDir: dir, appVersion: "5.99.0", log: (m) => lines.push(m),
    ...(o.engine === false ? {} : { arete: { wasmFile } }) });
  const port = await s.listen(0);
  const call = async (name: string, args?: unknown, headers: Record<string, string> = { "X-Planner": "1" }) => {
    const r = await fetch(`http://localhost:${port}/api/arete/op/${name}`, { method: "POST", headers, body: JSON.stringify(args === undefined ? {} : { args }) });
    return { status: r.status, body: await r.json() as { value?: unknown; error?: string } };
  };
  const mode = async () => (await (await fetch(`http://localhost:${port}/api/arete/engine`, { headers: { "X-Planner": "1" } })).json() as { mode: string }).mode;
  const done = () => { s.close(); delete process.env.PRAXIS_COMBINED; };
  return { dir, port, call, mode, lines, done };
}

test("with the switch off (as released), the engine is never loaded and its route answers 404", async () => {
  const p = await praxis();
  try {
    assert.equal(await p.mode(), "off");
    const r = await p.call("appInfo", []);
    assert.equal(r.status, 404);
    assert.match(r.body.error ?? "", /off/);
    assert.ok(!fs.existsSync(path.join(p.dir, "arete")), "no Arete data folder appears while it's off");
  } finally { p.done(); }
  // A server given nothing for the engine stays off whatever the switch says.
  const q = await praxis({ env: "on", engine: false });
  try {
    assert.equal(await q.mode(), "off");
    assert.equal((await q.call("appInfo", [])).status, 404);
  } finally { q.done(); }
});

test("look-only (the setting): reads answer from Arete's data in Praxis's folder, every change is refused", async () => {
  const p = await praxis({ setting: "look" });
  try {
    assert.equal(await p.mode(), "look");
    assert.deepEqual((await p.call("appInfo", [])).body.value, { version: "5.99.0", packaged: false });
    assert.deepEqual((await p.call("listWeights", ["2026-11-01", "2026-12-31"])).body.value, []);
    const w = await p.call("addWeight", [{ date: "2026-12-01", kg: 80.5 }]);
    assert.equal(w.status, 403);
    assert.match(w.body.error ?? "", /look-only/);
    assert.deepEqual((await p.call("listWeights", ["2026-11-01", "2026-12-31"])).body.value, []);
    assert.ok(fs.existsSync(path.join(p.dir, "arete", "arete.sqlite")), "Arete's data lives in <data folder>/arete");
    assert.ok(p.lines.includes("Arete's addWeight refused (403)"));
  } finally { p.done(); }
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
      ? new Response(JSON.stringify({ error: "Arete is look-only here, so nothing was changed." }), { status: 403 })
      : new Response(JSON.stringify({ value: [{ id: 1, kg: 80.5 }] }), { status: 200 });
  }) as typeof fetch;
  try {
    const list = await areteOp("listWeights", "2026-11-01", "2026-12-31");
    assert.deepEqual(list.map((w) => w.kg), [80.5]);
    assert.equal(seen[0]?.url, "/api/arete/op/listWeights");
    assert.deepEqual(JSON.parse(String(seen[0]?.init.body)), { args: ["2026-11-01", "2026-12-31"] });
    await assert.rejects(areteOp("addWeight", { date: "2026-12-01", kg: 80.5 }), (e: Error & { status?: number }) => e.status === 403 && /look-only/.test(e.message));
  } finally { globalThis.fetch = real; }
});

test("on: the bridge routes talk to the engine directly, with no files, and the window reads them as before", async () => {
  const { examplePraxisToday } = await import("../src/domain/bridgeContract");
  const { parseAreteToday } = await import("../src/domain/arete");
  const bridgeDir = fs.mkdtempSync(path.join(os.tmpdir(), "praxis-bridge-"));
  process.env.PRAXIS_BRIDGE_DIR = bridgeDir;
  process.env.PRAXIS_ARETE_FILE = path.join(bridgeDir, "arete-today.json");
  const p = await praxis({ env: "on" });
  const port = async (route: string, init?: RequestInit) => {
    const r = await fetch(`http://localhost:${p.port}${route}`, { ...init, headers: { "X-Planner": "1" } });
    return await r.json() as Record<string, unknown>;
  };
  try {
    const today = new Date().toLocaleDateString("en-CA");
    const got = await port("/api/arete");
    assert.equal(got["bridge"], true);
    assert.equal((got["arete"] as { app?: string }).app, "arete");
    assert.ok(parseAreteToday(got["arete"], today), "the window's own reader takes Arete's side as it comes");
    // Praxis's side: a sick day taken in Praxis reaches the engine at once (no workout to wait on, no habit ticks).
    const mine = { ...examplePraxisToday(today), writtenAt: new Date().toISOString(), wantSync: null, habitTicks: [], sick: { on: true, at: new Date().toISOString() } };
    assert.deepEqual(await port("/api/arete", { method: "POST", body: JSON.stringify(mine) }), { written: true });
    assert.deepEqual(await port("/api/arete", { method: "POST", body: JSON.stringify({ ...mine, writtenAt: new Date(Date.now() + 1000).toISOString() }) }), { written: false }, "the same day again is not news");
    const s = (await p.call("getSettings", [])).body.value as { sick: { date: string; on: boolean } | null };
    assert.equal(s.sick?.date, today);
    assert.equal(s.sick?.on, true);
    assert.equal(((await p.call("praxisSeen", [])).body.value as { writtenAt: string }).writtenAt, mine.writtenAt);
    assert.deepEqual(fs.readdirSync(bridgeDir), [], "no bridge file is written either way");
    assert.equal((await port("/api/arete", { method: "POST", body: JSON.stringify({ app: "arete" }) }))["error"], "Not Praxis's bridge file");
  } finally {
    p.done();
    delete process.env.PRAXIS_BRIDGE_DIR; delete process.env.PRAXIS_ARETE_FILE;
    fs.rmSync(bridgeDir, { recursive: true, force: true });
  }
});

test("look-only: the bridge stays the files the installed Arete reads and writes", async () => {
  const bridgeDir = fs.mkdtempSync(path.join(os.tmpdir(), "praxis-bridge-"));
  process.env.PRAXIS_BRIDGE_DIR = bridgeDir;
  process.env.PRAXIS_ARETE_FILE = path.join(bridgeDir, "arete-today.json");
  fs.writeFileSync(path.join(bridgeDir, "arete-today.json"), JSON.stringify({ app: "arete", made: "up" }));
  const p = await praxis({ setting: "look" });
  try {
    const get = await fetch(`http://localhost:${p.port}/api/arete`, { headers: { "X-Planner": "1" } });
    assert.deepEqual(await get.json(), { bridge: true, arete: { app: "arete", made: "up" } });
    const post = await fetch(`http://localhost:${p.port}/api/arete`, { method: "POST", headers: { "X-Planner": "1" }, body: JSON.stringify({ app: "praxis", date: "2026-12-05" }) });
    assert.deepEqual(await post.json(), { written: true });
    assert.ok(fs.existsSync(path.join(bridgeDir, "praxis-today.json")));
  } finally {
    p.done();
    delete process.env.PRAXIS_BRIDGE_DIR; delete process.env.PRAXIS_ARETE_FILE;
    fs.rmSync(bridgeDir, { recursive: true, force: true });
  }
});
