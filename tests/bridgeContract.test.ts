// The bridge contract (src/domain/bridgeContract.ts, a copy of Arete's src/shared/bridgeContract.ts) from Praxis's
// side: what Praxis writes fits it exactly, and Praxis's reader keeps every field of Arete's example file that it uses.
import test from "node:test";
import assert from "node:assert/strict";
import { checkAreteToday, checkPraxisToday, exampleAreteToday, examplePraxisToday, readerGaps, type AreteTodayFile, type PraxisTodayFile } from "../src/domain/bridgeContract";
import { parseAreteToday, praxisToday, type AreteToday } from "../src/domain/arete";

const TODAY = "2026-11-28";

/**
 * Fields of Arete's file that Praxis reads past on purpose. A new field in the contract fails the reader test below
 * until Praxis keeps it or it's added here.
 */
const PRAXIS_IGNORES = [
  "app",                    // checked, not kept
  "units",                  // routines and the body come already in your units
  "readiness.date", "readiness.sleepMinutes", "readiness.usualMinutes", "readiness.hrvStatus", "readiness.hardYesterday",   // the morning commit only needs the suggestion and why
  "week.body.weekStart",    // the same as week.weekStart
];

test("Praxis's file fits the contract exactly, with every field filled in", () => {
  const data = praxisToday({
    appVersion: "5.12.1", date: TODAY, energy: "low",
    blocks: [{ id: "t-row", title: "Morning row", start: `${TODAY}T14:30:00.000Z`, end: `${TODAY}T14:55:00.000Z`, ctx: "body" }],
    tinyDone: ["t-row"], wantSync: "t-row", vault: "C:\\Notes",
    habitTicks: [{ taskId: "t-row", how: "done", at: `${TODAY}T15:00:00.000Z` }], sick: { on: true, at: `${TODAY}T13:00:00.000Z` },
  }, new Date(`${TODAY}T15:00:00Z`));
  assert.deepEqual(checkPraxisToday(JSON.parse(JSON.stringify(data))), []);
  // The bare file, with nothing optional, fits too.
  assert.deepEqual(checkPraxisToday(JSON.parse(JSON.stringify(praxisToday({ appVersion: "5.12.1", date: TODAY, blocks: [], wantSync: null })))), []);
  const typed: PraxisTodayFile = data;
  assert.ok(typed);
  assert.deepEqual(checkPraxisToday(examplePraxisToday()), []);
});

test("Praxis's reader keeps every field of Arete's example file it doesn't knowingly skip", () => {
  const sent = exampleAreteToday(TODAY);
  assert.deepEqual(checkAreteToday(sent), []);
  const read = parseAreteToday(JSON.parse(JSON.stringify(sent)), TODAY);
  assert.ok(read, "the example should parse");
  assert.deepEqual(readerGaps(sent, read, PRAXIS_IGNORES), []);
  // And a file with none of the optional parts still reads.
  const bare: AreteTodayFile = { ...sent };
  delete bare.sync; delete bare.week;
  const r: AreteToday | null = parseAreteToday(JSON.parse(JSON.stringify(bare)), TODAY);
  assert.ok(r && r.sync === undefined && r.week === undefined);
});
