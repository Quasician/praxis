// Constellations never clash: wherever the layout puts them, no two (stars, halos or labels) meet.
import test from "node:test";
import assert from "node:assert/strict";
import fc from "fast-check";
import { layoutSky, skyBox, type SkyRecord, type SkyConstellation } from "../src/domain/sky";

const NOW = new Date("2026-12-04T10:00:00");
const AREAS = ["a1", "a2", "a3", "a4", "a5"].map((id, i) => ({ id, name: `Area ${i + 1}`, color: "blue" }));
const opts = (width: number, areas: number, k: number) => ({
  width, areas: AREAS.slice(0, areas) as never, colorOf: () => "#8ab4ff", nextIds: new Map<string, string>(), todayIds: new Set<string>(),
  seenAt: 0, now: NOW, labelScale: k,
});
const con = (i: number, steps: number, lit: number, area: string | undefined, due: number | null, name: string): SkyConstellation => ({
  name, steps: Array.from({ length: steps }, (_, j) => ({ id: `s${i}-${j}`, title: `Step ${j}`, min: 20, ...(j < lit ? { done: "2026-12-01T09:00:00" } : {}) })),
  since: "2026-11-01", ...(area ? { area } : {}),
  ...(due === null ? {} : { target: new Date(NOW.getTime() + due * 864e5).toISOString().slice(0, 10) }),
});

const overlap = (a: ReturnType<typeof skyBox>, b: ReturnType<typeof skyBox>) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

function checkNoClash(sky: SkyRecord, width: number, areas: number, k: number) {
  const lay = layoutSky(sky, opts(width, areas, k) as never);
  const live = Object.values(sky.cons).filter((c) => c.steps.length && !c.finished).length;
  assert.equal(lay.constellations.length, live, "every project is in the sky");
  const boxes = lay.constellations.map((c) => skyBox(c, k));
  boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b, j) =>
    assert.ok(!overlap(a, b), `${lay.constellations[i]?.name} meets ${lay.constellations[i + 1 + j]?.name}`)));
  lay.constellations.forEach((c) => {
    assert.ok(c.x >= 0 && c.x + c.w <= lay.width + 1e-6, `${c.name} stays inside the sky`);
    if (c.label !== "none") assert.ok(c.y + c.h <= lay.horizon, `${c.name} stays above the horizon`);
  });
}

test("constellations never meet, whatever the sky holds", () => {
  const proj = fc.record({
    steps: fc.integer({ min: 1, max: 9 }), lit: fc.integer({ min: 0, max: 9 }), area: fc.integer({ min: -1, max: 4 }),
    due: fc.option(fc.integer({ min: -10, max: 90 }), { nil: null }), name: fc.string({ minLength: 1, maxLength: 34 }),
  });
  fc.assert(fc.property(fc.array(proj, { maxLength: 14 }), fc.integer({ min: 600, max: 2600 }), fc.integer({ min: 1, max: 5 }), fc.double({ min: 0.5, max: 1.6, noNaN: true }),
    (ps, width, areas, k) => {
      const cons: Record<string, SkyConstellation> = {};
      ps.forEach((p, i) => { cons[`p${i}`] = con(i, p.steps, p.lit, p.area < 0 ? undefined : AREAS[p.area]?.id, p.due, p.name); });
      checkNoClash({ cons, dust: {} }, width, areas, k);
    }), { numRuns: 60 });
});

test("a crowded area with close deadlines: neighbours move apart and keep their labels", () => {
  const cons: Record<string, SkyConstellation> = {};
  for (let i = 0; i < 6; i++) cons[`p${i}`] = con(i, 6, 2, "a1", 3 + (i % 2), `Project number ${i}`);
  checkNoClash({ cons, dust: {} }, 1050, 2, 0.66);   // a 1600 x 640 sky on screen
  const lay = layoutSky({ cons, dust: {} }, opts(1050, 2, 0.66) as never);
  assert.ok(lay.constellations.every((c) => c.label === "full"));
});

test("far more projects than fit: smaller and unlabelled, still apart", () => {
  const cons: Record<string, SkyConstellation> = {};
  for (let i = 0; i < 40; i++) cons[`p${i}`] = con(i, 9, 3, AREAS[i % 3]?.id, i % 5, `A rather long project name ${i}`);
  checkNoClash({ cons, dust: {} }, 1050, 3, 0.66);
});

test("a sky with room keeps every full label", () => {
  const cons = { p0: con(0, 4, 1, "a1", 10, "Garden"), p1: con(1, 5, 2, "a2", null, "Taxes") };
  const lay = layoutSky({ cons, dust: {} }, opts(1800, 2, 1) as never);
  assert.deepEqual(lay.constellations.map((c) => c.label), ["full", "full"]);
});
