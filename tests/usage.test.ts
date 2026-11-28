// 5.5 what you use.
import test from "node:test";
import assert from "node:assert/strict";
import { recordUse, usageReport } from "../src/domain/usage";

test("usage: once a day per feature, and nothing is called unused before two weeks of tracking", () => {
  let u = recordUse(undefined, "view:week", "2026-10-20")!;
  assert.equal(recordUse(u, "view:week", "2026-10-20"), null, "a second open the same day saves nothing");
  u = recordUse(u, "view:week", "2026-11-20")!;
  u = recordUse(u, "dialog:review", "2026-11-22")!;
  const early = usageReport({ "view:week": ["2026-11-25"] }, "2026-11-28");
  assert.equal(early.ready, false);
  const r = usageReport(u, "2026-11-28");
  assert.equal(r.ready, true);
  assert.deepEqual(r.used.map((x) => [x.key, x.days30]), [["view:week", 1], ["dialog:review", 1]], "Oct 20 is outside the 30 days");
  assert.ok(r.unused.some((x) => x.key === "view:areas"));
});
