import { test } from "node:test";
import assert from "node:assert/strict";
import { SYNC_STALE_MS, syncNote } from "../src/domain/syncNote";

const at = new Date(2026, 11, 6, 10, 0).getTime();

test("the top bar says nothing about syncing while all is well", () => {
  assert.equal(syncNote({ failed: false, first: false, at, now: at }), "");
  assert.equal(syncNote({ failed: false, first: false, at, now: at + SYNC_STALE_MS }), "", "ten minutes is still fine");
  assert.equal(syncNote({ failed: false, first: false, at: 0, now: at }), "", "never read and not reading: nothing to say");
});

test("it speaks up when a sync fails, is the first one, or the last good one is old", () => {
  assert.equal(syncNote({ failed: true, first: false, at, now: at }), "Couldn't sync, retrying soon");
  assert.equal(syncNote({ failed: true, first: true, at: 0, now: at }), "Couldn't sync, retrying soon", "a failure comes first");
  assert.equal(syncNote({ failed: false, first: true, at: 0, now: at }), "Syncing…");
  assert.equal(syncNote({ failed: false, first: false, at, now: at + SYNC_STALE_MS + 1 }), "Last synced 10:00 AM");
});
