// Your own places (domain/atlasRedraw.ts): a hobby's names can be redrawn, its shape never, and a place that is yours
// keeps its name. Every name here is made up.
import test from "node:test";
import assert from "node:assert/strict";
import { addProof, charted, cleanName, emptyAtlas, hobbyOf, lookAt, NAME_MAX, placeOf, readAtlas, readRedrawn, type Atlas, type Hobby } from "../src/domain/atlas";
import { STARTER_CHART } from "../src/domain/atlasCharts";
import { canRedraw, changesOf, fitRedrawn, keptPlaces, outlineOf, redraw, unredraw } from "../src/domain/atlasRedraw";

const C = STARTER_CHART, TODAY = "2027-03-10";
const hobby = (id: string, chart = C): Hobby => { const h = hobbyOf(chart, id); assert.ok(h); return h; };
const prove = (a: Atlas, place: string) => addProof(C, a, { place, at: `${TODAY}T19:00` });
/** An answer in the hobby's shape: every place named "<tag> <line>.<level>". */
const answer = (h: Hobby, tag: string) => ({ gate_piece: `${tag} piece`, lines: h.lines.map((l, i) => ({ name: `${tag} line ${i}`, places: l.places.map((_, lv) => `${tag} ${i}.${lv}`) })) });

test("what keeps its name: proof, either end of a shared skill, and anything a workout measures", () => {
  const a = prove(emptyAtlas(1), "drawing-0-0");
  assert.deepEqual([...keptPlaces(C, a, hobby("drawing"))].sort(), ["drawing-0-0", "drawing-2-0", "drawing-2-1"]);
  assert.deepEqual([...keptPlaces(C, a, hobby("cooking"))], []);
  assert.equal(keptPlaces(C, a, hobby("rowing")).size, 15);
  assert.equal(canRedraw(C, a, hobby("drawing")), true);
  assert.equal(canRedraw(C, a, hobby("rowing")), false);
});

test("the outline handed over: every name as it stands, which must stay, and a line with a kept place keeps its name", () => {
  const o = outlineOf(C, prove(emptyAtlas(1), "drawing-0-0"), hobby("drawing"));
  assert.equal(o.hobby, "Drawing");
  assert.deepEqual(o.levels, ["Level 1", "Level 2", "Level 3", "Level 4", "Level 5", "Level 6"]);
  assert.deepEqual(o.lines.map((l) => [l.name, l.keep]), [["Foundations", true], ["Figure", false], ["Picture making", true]]);
  assert.deepEqual(o.lines[0]?.places.slice(0, 2), [{ name: "Confident lines", keep: true }, { name: "Boxes and forms", keep: false }]);
  assert.deepEqual(outlineOf(C, emptyAtlas(1), hobby("piano")).levels.slice(0, 2), ["Start", "Grade 1"]);
});

test("an answer is fitted: kept names go back, free ones take the new name, and the gate's piece changes", () => {
  const a = prove(emptyAtlas(1), "drawing-0-0"), h = hobby("drawing");
  const r = fitRedrawn(C, a, h, answer(h, "New"));
  assert.ok(r);
  assert.equal(r.lines[0]?.name, "Foundations");                       // its first place is proven
  assert.equal(r.lines[1]?.name, "New line 1");
  assert.deepEqual(r.lines[0]?.places.slice(0, 3), ["Confident lines", "New 0.1", "New 0.2"]);
  assert.deepEqual(r.lines[2]?.places.slice(0, 3), ["Composition", "Light on form", "New 2.2"]);   // the shared skills
  assert.equal(r.gatePiece, "New piece");
  const changes = changesOf(h, r);
  assert.equal(changes.filter((c) => c.what === "place").length, 18 - 3);
  assert.deepEqual(changes[0], { what: "place", id: "drawing-0-1", level: 1, was: "Boxes and forms", now: "New 0.1" });
  assert.deepEqual(changes.at(-1), { what: "gate", id: "drawing-gate", level: -1, was: h.gatePiece, now: "New piece" });
});

test("an answer that isn't the hobby's shape is refused; one that is short, repeats itself or is untidy is mended", () => {
  const a = emptyAtlas(1), h = hobby("cooking");
  assert.equal(fitRedrawn(C, a, h, null), null);
  assert.equal(fitRedrawn(C, a, h, { lines: "no" }), null);
  assert.equal(fitRedrawn(C, a, h, { lines: answer(h, "x").lines.slice(1) }), null);       // a line short
  assert.equal(fitRedrawn(C, a, h, { lines: h.lines.map((l) => ({ name: l.name, places: [...l.places] })) }), null);   // nothing changed
  const r = fitRedrawn(C, a, h, { lines: [
    { name: "  1. Knife   skills ", places: ["- Dice an onion", "Dice an onion", 7, "x".repeat(90)] },   // a repeat, a number, too long, one missing
    { name: "", places: [] },
    null,
  ] });
  assert.ok(r);
  assert.equal(r.lines[0]?.name, "Knife skills");
  assert.deepEqual(r.lines[0]?.places, ["Dice an onion", h.lines[0]?.places[1], h.lines[0]?.places[2], "x".repeat(NAME_MAX), h.lines[0]?.places[4]]);
  assert.deepEqual(r.lines[1], { name: h.lines[1]?.name, places: [...(h.lines[1]?.places ?? [])] });
  assert.deepEqual(r.lines[2], { name: h.lines[2]?.name, places: [...(h.lines[2]?.places ?? [])] });
  assert.equal(r.gatePiece, h.gatePiece);
  assert.equal(cleanName("  2)  Sear\n a  steak "), "Sear a steak");
  assert.equal(cleanName(12), "");
});

test("a redrawn hobby is the chart from then on: same ids, same proof, new names, and it can be redrawn again", () => {
  let a = prove(emptyAtlas(1), "cooking-0-0");
  const h = hobby("cooking"), first = fitRedrawn(C, a, h, answer(h, "One"));
  assert.ok(first);
  a = redraw(C, a, "cooking", first);
  const mine = charted(C, a.charts);
  assert.equal(placeOf(mine, "cooking-0-0")?.name, "Knife work");
  assert.equal(placeOf(mine, "cooking-0-1")?.name, "One 0.1");
  assert.equal(hobby("cooking", mine).gatePiece, "One piece");
  assert.equal(hobby("drawing", mine), hobby("drawing"));                              // other hobbies untouched
  assert.equal(lookAt(mine, a, TODAY).state("cooking-0-0"), "proven");
  assert.equal(charted(C, {}), C);
  // Proof at a renamed place fixes the new name, and the next redraw works from the names as they stand.
  a = addProof(mine, a, { place: "cooking-1-0", at: `${TODAY}T20:00` });
  const again = fitRedrawn(mine, a, hobby("cooking", mine), answer(h, "Two"));
  assert.ok(again);
  assert.equal(again.lines[1]?.places[0], "One 1.0");
  assert.equal(again.lines[1]?.name, "One line 1");
  assert.equal(again.lines[1]?.places[1], "Two 1.1");
  // A drawing of another shape, or for no hobby, is not kept.
  assert.equal(redraw(C, a, "cooking", { lines: first.lines.slice(1), gatePiece: "x" }), a);
  assert.equal(redraw(C, a, "nothing", first), a);
});

test("back to the starting breakdown: free places get their first names, places that are yours keep theirs", () => {
  let a = emptyAtlas(1);
  const h = hobby("cooking"), r = fitRedrawn(C, a, h, answer(h, "One"));
  assert.ok(r);
  a = redraw(C, a, "cooking", r);
  assert.deepEqual(unredraw(C, a, "cooking").charts, {});                             // nothing proven: all of it goes
  assert.equal(unredraw(C, a, "drawing"), a);
  a = addProof(charted(C, a.charts), a, { place: "cooking-1-2", at: `${TODAY}T20:00` });
  // Level 3 is behind two gates on a new map, so the proof isn't taken; start the hobby there and it is.
  assert.equal(a.proofs.length, 0);
  a = addProof(charted(C, a.charts), { ...a, starts: { cooking: 2 } }, { place: "cooking-1-2", at: `${TODAY}T20:00` });
  assert.equal(a.proofs.length, 1);
  const back = unredraw(C, a, "cooking"), mine = charted(C, back.charts);
  assert.equal(placeOf(mine, "cooking-1-2")?.name, "One 1.2");
  assert.equal(hobby("cooking", mine).lines[1]?.name, "One line 1");
  assert.equal(placeOf(mine, "cooking-1-1")?.name, h.lines[1]?.places[1]);
  assert.equal(hobby("cooking", mine).lines[0]?.name, h.lines[0]?.name);
  assert.equal(hobby("cooking", mine).gatePiece, h.gatePiece);
});

test("what is kept is read back whatever is there: the right shape stays, the rest is left out", () => {
  const h = hobby("cooking"), r = fitRedrawn(C, emptyAtlas(1), h, answer(h, "One"));
  assert.ok(r);
  const kept = readAtlas(C, { seed: 3, charts: { cooking: r, rowing: r, nothing: r, drawing: { lines: [] }, piano: "x" } }, 1);
  assert.deepEqual(Object.keys(kept.charts), ["cooking"]);
  assert.deepEqual(kept.charts.cooking, r);
  assert.equal(readRedrawn(h, { lines: [{ name: "A" }, {}, 4] })?.lines[0]?.name, "A");
  assert.deepEqual(readRedrawn(h, { lines: [{ name: "A" }, {}, 4] })?.lines[1], { name: h.lines[1]?.name, places: [...(h.lines[1]?.places ?? [])] });
  assert.equal(readRedrawn(hobby("rowing"), { lines: [{}, {}, {}] }), null);
});
