// 5.16 Crash and error capture: what lands in errors.log is scrubbed, capped and counted.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import fc from "fast-check";
import { appendCapped, errorLine, errorSummary, pageOf, readReport, safeText, scrub, scrubStack } from "../src/domain/errorlog";
import { createErrorLog } from "../server/errorlog";

test("addresses keep only their host; keys, emails and names in paths are removed", () => {
  const s = scrub("GET https://calendar.example.com/private-abc123/basic.ics?key=zzz failed for sam@example.com at C:\\Users\\sam\\AppData\\Roaming\\Praxis and /home/sam/x");
  assert.equal(s.includes("private-abc123"), false);
  assert.equal(s.includes("zzz"), false);
  assert.equal(s.includes("sam"), false);
  assert.match(s, /https:\/\/calendar\.example\.com\/…/);
  assert.match(s, /<email>/);
  assert.match(s, /C:\\Users\\<user>\\AppData/);
  assert.match(s, /\/home\/<user>\/x/);
});

test("tokens and keys are removed", () => {
  for (const k of ["0123456789abcdef0123456789abcdef01234567", "sk-ant-api03-AAAAbbbbCCCCdddd", "Bearer abc.def.ghi", "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8"]) {
    const s = scrub(`failed with ${k} here`);
    assert.equal(s.includes(k), false, k);
  }
});

test("a task's title quoted in a message is left out; short property names stay", () => {
  assert.equal(scrub(`Couldn't move "Call the dentist about the crown on Tuesday"`), `Couldn't move "…"`);
  assert.equal(scrub("Cannot read properties of undefined (reading 'start')"), "Cannot read properties of undefined (reading 'start')");
});

test("long messages are cut and kept on one line", () => {
  const s = scrub("a\nb\tc " + "x ".repeat(400));
  assert.equal(s.includes("\n"), false);
  assert.ok(s.length <= 300);
});

test("stacks keep the function and file name only", () => {
  const frames = scrubStack(`TypeError: x is undefined
    at buildPlan (C:\\Users\\sam\\AppData\\Local\\Programs\\Praxis\\resources\\app.asar\\dist\\electron\\main.cjs:120:7)
    at async Server.<anonymous> (/home/sam/praxis/dist/server/standalone.cjs:88:12)
    at http://localhost:4321/assets/index-abc.js?v=1:3:9
    render@http://localhost:4321/assets/index-abc.js:10:2`);
  assert.deepEqual(frames, ["buildPlan (main.cjs:120)", "Server.<anonymous> (standalone.cjs:88)", "<anonymous> (index-abc.js:3)", "render (index-abc.js:10)"]);
});

test("a line has the time, kind, page and message", () => {
  const l = errorLine({ kind: "window", source: "gate", message: "TypeError: boom", stack: "at f (/x/y.js:1:2)" }, new Date("2026-12-01T10:00:00Z"));
  assert.equal(l, "2026-12-01T10:00:00.000Z window [gate] TypeError: boom | f (y.js:1)");
});

test("the page a window shows is named without the rest of its address", () => {
  assert.equal(pageOf(`http://localhost:4321/?gate=${encodeURIComponent(JSON.stringify({ title: "Secret task" }))}`), "gate");
  assert.equal(pageOf("http://localhost:4321/"), "main");
  assert.equal(pageOf("http://localhost:4321/?mini=1"), "mini");
  assert.equal(pageOf("nonsense"), "unknown");
});

test("a window's report is checked before it's written", () => {
  assert.deepEqual(readReport({ kind: "window", message: "x", source: "main", extra: 1 }), { kind: "window", message: "x", source: "main" });
  for (const b of [null, [], "x", { kind: "nope", message: "x" }, { kind: "window" }, { kind: "window", message: 3 }]) assert.equal(readReport(b), null);
});

test("the log keeps its last lines and counts the last day", () => {
  let lines: string[] = [];
  for (let i = 0; i < 10; i++) lines = appendCapped(lines, String(i), 4);
  assert.deepEqual(lines, ["6", "7", "8", "9"]);
  const now = new Date("2026-12-02T12:00:00Z");
  const s = errorSummary(["2026-11-30T12:00:00.000Z main a", "2026-12-02T01:00:00.000Z window b", "2026-12-02T11:00:00.000Z csp c"], now, 2);
  assert.deepEqual(s, { count: 3, lastDay: 2, last: ["2026-12-02T01:00:00.000Z window b", "2026-12-02T11:00:00.000Z csp c"] });
});

test("errors.log on disk: written scrubbed, capped, and a flood is held back", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "praxis-errors-"));
  let t = new Date("2026-12-01T10:00:00Z").getTime();
  const log = createErrorLog(dir, () => new Date(t));
  assert.equal(log.recordError("main", new Error("failed at https://example.com/secret?token=abc")), true);
  assert.match(fs.readFileSync(path.join(dir, "errors.log"), "utf8"), /main Error: failed at https:\/\/example\.com\/…( \|[^\n]*)?\n$/);
  for (let i = 0; i < 40; i++) log.record({ kind: "window", message: `boom ${i}` });
  assert.equal(log.read().length, 30);
  t += 61_000;
  log.record({ kind: "window", message: "later" });
  const lines = log.read();
  assert.match(lines[lines.length - 2], /11 more in the last minute not written/);
  assert.match(lines[lines.length - 1], /later$/);
  assert.equal(log.summary().count, 32);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("a thrown value with no usable toString is still recorded", () => {
  const odd = { toString: null } as unknown;
  assert.equal(safeText(odd), `{"toString":null}`);
  assert.equal(scrub(odd), `{"toString":null}`);
  assert.equal(safeText(Object.create(null)), "{}");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "praxis-errors-"));
  assert.equal(createErrorLog(dir).recordError("rejection", odd), true);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("property: scrubbing never throws, stays on one line and within its length", () => {
  fc.assert(fc.property(fc.string({ maxLength: 2000 }), (s) => {
    const r = scrub(s);
    return r.length <= 300 && !/[\r\n]/.test(r);
  }), { numRuns: 2000 });
  fc.assert(fc.property(fc.jsonValue(), (v) => { readReport(v); errorLine({ kind: "window", message: safeText(v), stack: safeText(v) }, new Date(0)); scrub(v); return true; }));
});

test("property: an email or a long key inside any text never survives", () => {
  fc.assert(fc.property(fc.string({ maxLength: 100 }), fc.emailAddress(), fc.string({ maxLength: 100 }), (a, email, b) => !scrub(`${a} ${email} ${b}`, 10_000).includes(email)));
  fc.assert(fc.property(fc.string({ maxLength: 100 }), fc.stringMatching(/^[A-Za-z0-9]{40}$/), (a, key) => !scrub(`${a} ${key} `, 10_000).includes(key)));
});
