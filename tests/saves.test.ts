// Saving settings: changes made while another save is on its way are never lost (src/data/actions.ts).
import test from "node:test";
import assert from "node:assert/strict";
import { applyConfigPatch, type ConfigPatch } from "../src/lib/configPatch";
import type { Config } from "../src/lib/types";

/** A server whose first read of the settings waits for `answer`. */
function slow(start: Record<string, unknown>) {
  const real = globalThis.fetch, s = { now: start, answer: () => {}, restore: () => { globalThis.fetch = real; } };
  const held = new Promise<void>((r) => { s.answer = r; });
  globalThis.fetch = (async (_url: string, o?: { body?: string }) => {
    if (o?.body) s.now = applyConfigPatch(s.now, JSON.parse(o.body) as ConfigPatch); else await held;
    return new Response(JSON.stringify(s.now));
  }) as typeof fetch;
  return s;
}

test("saves: a change made while a fresh save reads the settings isn't undone by the next one", async () => {
  const server = slow({ sky: { cons: { m2: { name: "Piano" } } }, history: {} });
  try {
    const { updateConfig, updateConfigFresh } = await import("../src/data/actions");
    const { queryClient, qk } = await import("../src/data/queries");
    queryClient.setQueryData(qk.config, structuredClone(server.now));
    const sky = (c: Config, more: object) => ({ ...c, sky: { ...c.sky!, cons: { m2: { ...c.sky!.cons["m2"]!, ...more } } } }) as Config;
    const saves: Promise<unknown>[] = [updateConfigFresh((c) => ({ ...c, history: { d: { planned: [] } } }) as Config)];
    saves.push(updateConfig((c) => sky(c, { rest: "now" })));   // the project is set down while that read is under way
    // The moment the read is back, the sky record is brought up to date from what the window holds.
    let once = false;
    const seen = queryClient.getQueryCache().subscribe(() => {
      const c = queryClient.getQueryData<Config>(qk.config);
      if (c?.history?.["d"] && !once) { once = true; saves.push(updateConfig((x) => sky(x, { area: "music" }))); }
    });
    server.answer();
    await saves[0]; await Promise.all(saves);
    seen();
    assert.equal(saves.length, 3);
    assert.deepEqual(server.now, { sky: { cons: { m2: { name: "Piano", rest: "now", area: "music" } } }, history: { d: { planned: [] } } });
  } finally { server.restore(); }
});

test("saves: two changes to the same part, one of them made while the other reads the settings, are both kept", async () => {
  const server = slow({ history: {} });
  try {
    const { updateConfig, updateConfigFresh } = await import("../src/data/actions");
    const { queryClient, qk } = await import("../src/data/queries");
    queryClient.setQueryData(qk.config, structuredClone(server.now));
    const day = (d: string) => (c: Config) => ({ ...c, history: { ...c.history, [d]: { planned: [] } } }) as Config;
    const saves = [updateConfigFresh(day("a")), updateConfig(day("b"))];
    server.answer();
    await Promise.all(saves);
    assert.deepEqual(server.now, { history: { a: { planned: [] }, b: { planned: [] } } });
    assert.deepEqual(queryClient.getQueryData(qk.config), server.now);
  } finally { server.restore(); }
});
