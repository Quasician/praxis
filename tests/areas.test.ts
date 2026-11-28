// 5.1.5: new Todoist projects join an area by name, once.
import test from "node:test";
import assert from "node:assert/strict";
import { adoptProjects } from "../src/domain/areas";
import type { Area, Project } from "../src/lib/types";

const proj = (id: string, name: string, extra: Partial<Project> = {}) => ({ id, name, color: "grey", ...extra }) as Project;
const areas = (): Area[] => [
  { id: "h", name: "Health", color: "green", projects: ["row"] },
  { id: "m", name: "Money", color: "olive_green", projects: [] },
  { id: "o", name: "Home", color: "sky_blue", projects: ["daily"] },
];

test("areas: a new Training project joins Health, Finances joins Money", () => {
  const ps = [proj("row", "Rowing Program"), proj("daily", "Daily Tasks"), proj("tr", "Training"), proj("fin", "Finances"), proj("ppl", "People")];
  const r = adoptProjects(areas(), ps, ["row", "daily"]);
  assert.deepEqual(r.areas.find((a) => a.id === "h")!.projects, ["row", "tr"]);
  assert.deepEqual(r.areas.find((a) => a.id === "m")!.projects, ["fin"]);
  assert.deepEqual(r.placed.map((x) => x.area), ["Health", "Money"]);
  assert.ok(r.seen.includes("ppl"), "an unmatched project is still marked seen");
});

test("areas: a project you took out of an area stays out", () => {
  const r = adoptProjects(areas(), [proj("row", "Rowing Program"), proj("tr", "Training")], ["row", "tr"]);
  assert.equal(r.placed.length, 0);
  assert.deepEqual(r.areas.find((a) => a.id === "h")!.projects, ["row"]);
});

test("areas: with no record yet, projects outside every area are treated as new; archived ones and the inbox are skipped", () => {
  const ps = [proj("in", "Inbox", { inbox_project: true }), proj("old", "Old workout", { is_archived: true }), proj("tr", "Training")];
  const r = adoptProjects(areas(), ps, undefined);
  assert.deepEqual(r.placed, [{ project: "Training", area: "Health" }]);
});

test("areas: no matching area (renamed or deleted) means the project is left alone", () => {
  const r = adoptProjects([{ id: "x", name: "Body", color: "green", projects: [] }], [proj("tr", "Training")], []);
  assert.equal(r.placed.length, 0);
});
