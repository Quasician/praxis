// The Todoist relay only passes on what Praxis uses: the endpoints the window calls and the sync commands it sends.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import http from "http";
import os from "os";
import path from "path";
import fc from "fast-check";
import { checkRelayBody, relayRoute, SYNC_COMMANDS } from "../src/domain/todoistRelay";
import { createPraxisServer } from "../server/app";

test("the endpoints the window uses are relayed, with their query", () => {
  const ok: [string, string][] = [
    ["GET", "/projects"], ["GET", "/labels"], ["GET", "/tasks"], ["GET", "/tasks/filter"], ["GET", "/tasks/completed/by_completion_date"],
    ["GET", "/activities"], ["GET", "/tasks/6X7rM8997g3RQmvh"], ["POST", "/sync"],
  ];
  for (const [m, p] of ok) assert.deepEqual(relayRoute(m, p, "?limit=200"), { ok: true, path: `${p}?limit=200` }, `${m} ${p}`);
});

test("everything else is refused: other endpoints, other methods, odd ids", () => {
  const no: [string, string, number][] = [
    ["DELETE", "/tasks/123", 405], ["PUT", "/tasks/123", 405], ["PATCH", "/tasks", 405],
    ["GET", "/user", 403], ["POST", "/projects", 403], ["POST", "/tasks/123/delete", 403], ["GET", "/tasks/123/close", 403],
    ["POST", "/projects/123", 403], ["GET", "/tasks/../user", 403], ["GET", "/tasks/a%2Fb", 403], ["GET", "/", 403], ["GET", "", 403],
    ["POST", "/sync/", 403], ["GET", "/tasks//close", 403], ["POST", "/labels", 403],
    // Tasks change only through server/changes.ts.
    ["POST", "/tasks", 403], ["POST", "/tasks/quick", 403], ["POST", "/tasks/123", 403], ["POST", "/tasks/123/close", 403], ["POST", "/tasks/123/reopen", 403], ["POST", "/uploads", 403],
  ];
  for (const [m, p, status] of no) {
    const r = relayRoute(m, p);
    assert.equal(r.ok, false, `${m} ${p} should be refused`);
    if (!r.ok) assert.equal(r.status, status, `${m} ${p}`);
  }
});

const cmd = (type: string, extra: Record<string, unknown> = {}) => ({ type, uuid: "u1", args: { id: "1" }, ...extra });

test("a sync must be the kinds of command Praxis sends", () => {
  for (const t of SYNC_COMMANDS) assert.deepEqual(checkRelayBody("/sync", JSON.stringify({ commands: [cmd(t, { temp_id: "t1" })] })), { ok: true }, t);
  for (const t of ["item_add", "item_update", "item_move", "item_close", "item_delete", "project_delete", "project_add", "label_delete", "filter_add", "item_uncomplete", "user_update"]) {
    const r = checkRelayBody("/sync", JSON.stringify({ commands: [cmd("note_add"), cmd(t)] }));
    assert.equal(r.ok, false, `${t} should be refused`);
    if (!r.ok) assert.match(r.error, /commands\.1\.type/);
  }
  assert.equal(checkRelayBody("/sync", "").ok, false);
  assert.equal(checkRelayBody("/sync", "{}").ok, false);
  assert.equal(checkRelayBody("/sync", JSON.stringify({ commands: [] })).ok, false);
  assert.equal(checkRelayBody("/sync", JSON.stringify({ commands: [{ type: "note_add", args: {} }] })).ok, false, "no uuid");
  assert.equal(checkRelayBody("/sync", JSON.stringify({ commands: [{ type: "note_add", uuid: "u", args: [] }] })).ok, false, "args a list");
  assert.equal(checkRelayBody("/sync", "{oops").ok, false);
});

test("other bodies only need to be a JSON object, or nothing", () => {
  assert.deepEqual(checkRelayBody("/tasks", JSON.stringify({ content: "x" })), { ok: true });
  assert.deepEqual(checkRelayBody("/tasks/1/close", ""), { ok: true });
  assert.equal(checkRelayBody("/tasks", "[1]").ok, false);
  assert.equal(checkRelayBody("/tasks", "null").ok, false);
  assert.equal(checkRelayBody("/tasks", "not json").ok, false);
});

test("a refusal names where and what, never the value sent", () => {
  const r = checkRelayBody("/sync", JSON.stringify({ commands: [{ type: "secret task name", uuid: "u", args: {} }] }));
  assert.equal(r.ok, false);
  if (!r.ok) assert.doesNotMatch(r.error, /secret task name/);
});

test("property: the relay never throws, and only passes paths on its list", () => {
  const seg = fc.oneof(fc.constantFrom("tasks", "sync", "projects", "labels", "close", "reopen", "quick", "filter", "..", "", "user", "completed"), fc.string({ maxLength: 12 }));
  const pathArb = fc.oneof(fc.string(), fc.array(seg, { maxLength: 5 }).map((xs) => "/" + xs.join("/")));
  fc.assert(fc.property(fc.constantFrom("GET", "POST", "DELETE", "PUT", "", "get"), pathArb, (m, p) => {
    const r = relayRoute(m, p);
    if (r.ok) {
      assert.ok(m === "GET" || m === "POST");
      assert.match(p, /^\/(projects|labels|tasks|sync|activities)(\/[A-Za-z0-9_-]+){0,2}$/);
      assert.ok(!p.includes(".."));
    }
  }), { numRuns: 2000 });
});

test("property: any JSON body is either accepted or refused with a message, never a crash", () => {
  fc.assert(fc.property(fc.constantFrom("/sync", "/tasks", "/tasks/1"), fc.oneof(fc.jsonValue().map((j) => JSON.stringify(j)), fc.string()), (p, text) => {
    const r = checkRelayBody(p, text);
    if (!r.ok) assert.ok(r.error.length > 0);
  }), { numRuns: 1000 });
  // Shaped like a sync, with random commands: accepted exactly when every command is one Praxis sends.
  const command = fc.record({ type: fc.oneof(fc.constantFrom(...SYNC_COMMANDS), fc.string()), uuid: fc.string({ minLength: 1, maxLength: 40 }), args: fc.dictionary(fc.string(), fc.jsonValue()) });
  fc.assert(fc.property(fc.array(command, { minLength: 1, maxLength: 8 }), (commands) => {
    const r = checkRelayBody("/sync", JSON.stringify({ commands }));
    assert.equal(r.ok, commands.every((c) => (SYNC_COMMANDS as readonly string[]).includes(c.type)));
  }), { numRuns: 500 });
});

test("the server relays an allowed call and refuses the rest without reaching Todoist", async () => {
  const seen: string[] = [];
  const fake = http.createServer((req, res) => { seen.push(`${req.method} ${req.url}`); res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ results: [], next_cursor: null })); });
  await new Promise<void>((r) => fake.listen(0, "127.0.0.1", r));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "praxis-relay-"));
  const lines: string[] = [];
  const { server, listen, store } = createPraxisServer({ dataDir: dir, staticDir: dir, todoistBase: `http://127.0.0.1:${(fake.address() as { port: number }).port}`, log: (m) => lines.push(m) });
  store.setToken("abcdefghij0123456789abcd");
  const port = await listen(0);
  const call = (method: string, p: string, body?: unknown) => fetch(`http://localhost:${port}/api/todoist${p}`, { method, headers: { "X-Planner": "1" }, body: body === undefined ? undefined : JSON.stringify(body) });
  try {
    assert.equal((await call("GET", "/tasks?limit=200")).status, 200);
    assert.equal((await call("POST", "/sync", { commands: [cmd("note_add")] })).status, 200);
    assert.equal((await call("DELETE", "/tasks/123")).status, 405);
    assert.equal((await call("GET", "/user")).status, 403);
    assert.equal((await call("POST", "/sync", { commands: [cmd("project_delete")] })).status, 400);
    assert.deepEqual(seen, ["GET /tasks?limit=200", "POST /sync"]);
    assert.equal(lines.length, 3);
    assert.ok(lines.every((l) => l.startsWith("Todoist relay refused")));
  } finally {
    server.close(); fake.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
