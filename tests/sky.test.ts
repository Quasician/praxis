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

test("the compact sky behind Day and Week: inside its band, never touching, readable, the rest counted", () => {
  const proj = fc.record({
    steps: fc.integer({ min: 1, max: 9 }), lit: fc.integer({ min: 0, max: 9 }), area: fc.integer({ min: -1, max: 4 }),
    due: fc.option(fc.integer({ min: -10, max: 90 }), { nil: null }), name: fc.string({ minLength: 1, maxLength: 34 }),
  });
  fc.assert(fc.property(fc.array(proj, { maxLength: 14 }), fc.integer({ min: 900, max: 3400 }), fc.integer({ min: 1, max: 5 }), fc.double({ min: 0.6, max: 2.2, noNaN: true }),
    fc.double({ min: 0.25, max: 0.9, noNaN: true }), (ps, width, areas, k, land) => {
      const cons: Record<string, SkyConstellation> = {};
      ps.forEach((p, i) => { cons[`p${i}`] = con(i, p.steps, p.lit, p.area < 0 ? undefined : AREAS[p.area]?.id, p.due, p.name); });
      const band = { top: 12 * k, floor: 420 * land };
      const lay = layoutSky({ cons, dust: {} }, { ...opts(width, areas, k), compact: band } as never);
      assert.equal(lay.constellations.length + lay.hidden, ps.length, "every project is shown or counted");
      const boxes = lay.constellations.map((c) => skyBox(c, k, true));
      boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => assert.ok(!overlap(a, b), "two constellations meet")));
      boxes.forEach((b, i) => {
        const c = lay.constellations[i]!;
        assert.ok(b.y >= band.top - 1e-6 && b.y + b.h <= band.floor + 1e-6, `${c.name} stays in the open sky`);
        assert.ok(c.label === "name" || c.label === "side", "always named");
      });
    }), { numRuns: 40 });
});

test("compact: a constellation on the band's last row sits on the floor, not a hair past it", () => {
  // Found by the property above: adding grid steps drifted the last row just past the floor.
  const k = 2.0326783701705105, floor = 420 * 0.37473274317682154;
  const cons = { p0: con(0, 6, 0, "a1", 0, " "), p1: con(1, 6, 0, "a1", 0, " ") };
  const lay = layoutSky({ cons, dust: {} }, { ...opts(900, 1, k), compact: { top: 12 * k, floor } } as never);
  assert.equal(lay.constellations.length, 2);
  for (const c of lay.constellations) { const b = skyBox(c, k, true); assert.ok(b.y + b.h <= floor + 1e-9, `${c.id} ends at ${b.y + b.h}, the floor is ${floor}`); }
});

test("compact: a short band shows the projects that matter now, and says how many wait in the Sky", () => {
  const cons: Record<string, SkyConstellation> = {};
  for (let i = 0; i < 11; i++) cons[`p${i}`] = con(i, 6, 2, AREAS[i % 3]?.id, i === 7 ? -2 : 20 + i * 5, `Project number ${i}`);
  // Week on a 1600 x 1000 screen: about 1544 x 198 pixels of sky, mountains from about 40% down.
  const k = 420 / 198;
  const lay = layoutSky({ cons, dust: {} }, { ...opts(420 * 1544 / 198, 3, k), compact: { top: 12 * k, floor: 420 * 0.4 } } as never);
  assert.ok(lay.hidden > 0 && lay.constellations.length > 0);
  assert.ok(lay.constellations.some((c) => c.id === "p7"), "a late project is never the one left out");
});

// 6.7: Arete's goals as constellations beside the projects.
import { goalConstellations, GOALS_REGION } from "../src/domain/sky";
import type { SkyGoal } from "../arete/src/shared/skyGoals";

const goal = (id: string, kind: SkyGoal["kind"], lit: number, extra: Partial<SkyGoal> = {}): SkyGoal => ({
  id, kind, name: `Goal ${id}`, line: "best 62 of 72 kg · on pace", target: "2027-02-28", behind: false, reached: null,
  stars: Array.from({ length: 7 }, (_, j) => ({ title: `Step ${j}`, lit: j < lit, on: j < lit && kind !== "habit" ? `2026-11-${String(10 + j).padStart(2, "0")}` : null })),
  ...extra,
});

test("goals become constellations in a region of their own, to the right of the areas", () => {
  const sky: SkyRecord = { cons: { p1: con(1, 4, 2, "a1", 20, "Project one") }, dust: {} };
  const goals = [goal("lift:g1", "lift", 3), goal("habit:h1", "habit", 4, { target: null, line: "Building · 20 more days in a row to formed" }), goal("weight", "weight", 1, { behind: true })];
  const lay = layoutSky(sky, { ...opts(1800, 2, 1), goals } as never);
  assert.deepEqual(lay.regions.map((r) => r.name), ["Area 1", GOALS_REGION.name]);
  assert.equal(lay.constellations.length, 4);
  const lift = lay.constellations.find((c) => c.id === "lift:g1")!;
  assert.equal(lift.lit, 3);
  assert.equal(lift.goal?.kind, "lift");
  assert.equal(lift.pace, null);
  assert.equal(lift.dim, 0);
  assert.equal(lift.sub, "best 62 of 72 kg · on pace · by Feb 28");
  const habit = lay.constellations.find((c) => c.id === "habit:h1")!;
  assert.equal(habit.lit, 4, "a habit's stars are lit without a day");
  assert.equal(habit.sub, "Building · 20 more days in a row to formed");
  assert.equal(lay.constellations.find((c) => c.id === "weight")?.goal?.behind, true);
  const region = lay.regions.find((r) => r.id === GOALS_REGION.id)!;
  for (const c of lay.constellations.filter((x) => x.goal)) {
    const mid = c.x + c.w / 2;
    assert.ok(mid >= region.x && mid <= region.x + region.w, `${c.name} sits in the goals region`);
  }
  const boxes = lay.constellations.map((c) => skyBox(c, 1));
  boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => assert.ok(!overlap(a, b))));
});

test("a reached goal goes up into the Milky Way; no goals, no goals region", () => {
  const lay = layoutSky({ cons: {}, dust: {} }, { ...opts(1800, 2, 1), goals: [goal("lift:g1", "lift", 7, { reached: "2026-11-16" })] } as never);
  assert.equal(lay.constellations.length, 0);
  assert.equal(lay.milky[0]?.id, "lift:g1");
  const none = layoutSky({ cons: { p1: con(1, 4, 2, "a1", 20, "P") }, dust: {} }, opts(1800, 2, 1) as never);
  assert.ok(!none.regions.some((r) => r.id === GOALS_REGION.id));
  const other = layoutSky({ cons: { p1: con(1, 4, 2, undefined, 20, "P") }, dust: {} }, { ...opts(1800, 2, 1), goals: [goal("sleep", "sleep", 3)] } as never);
  assert.deepEqual(other.regions.map((r) => r.name), ["Other", GOALS_REGION.name], "a project with no area stays in Other, never with the goals");
});

test("goalConstellations keys stars by goal and keeps the goal's own facts", () => {
  const cons = goalConstellations([goal("reading", "reading", 2), goal("empty", "sleep", 0, { stars: [] })], NOW);
  assert.deepEqual(Object.keys(cons), ["reading"]);
  const c = cons["reading"]!;
  assert.equal(c.area, GOALS_REGION.id);
  assert.equal(c.steps[0]?.id, "reading#0");
  assert.equal(c.steps[0]?.done, "2026-11-10");
  assert.equal(c.steps[3]?.done, undefined);
  assert.deepEqual(c.goal, { kind: "reading", line: "best 62 of 72 kg · on pace", behind: false });
});
