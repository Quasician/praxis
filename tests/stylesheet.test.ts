// One stylesheet (src/styles.css). Its last part styles Arete's screens inside Progress, nested under .arete-scope so
// it can never reach the rest of the window.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const css = fs.readFileSync("src/styles.css", "utf8");
const start = css.lastIndexOf("\n.arete-scope {\n");

test("Arete's screens' styles are one block nested under .arete-scope, at the end of the stylesheet", () => {
  assert.ok(start > 0, "the .arete-scope block is there");
  assert.equal(css.slice(start).trimEnd().split("\n").pop(), "}", "and nothing follows it");
});

test("nothing in that block styles the whole window", () => {
  const body = css.slice(start + "\n.arete-scope {\n".length);
  assert.ok(!/:root|(^|[\s,}])html[\s,{]|(^|[\s,}])body\s*[,{]|#root/.test(body));
  assert.ok(!body.includes("@keyframes"), "@keyframes can't nest: they sit above the block");
});

test("no second stylesheet: only main.tsx imports CSS of Praxis's own", () => {
  const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? files(`${dir}/${d.name}`) : [`${dir}/${d.name}`]));
  const own = files("src").filter((f) => /\.tsx?$/.test(f) && /import\s+["'][.][^"']*\.css["']/.test(fs.readFileSync(f, "utf8")));
  assert.deepEqual(own, ["src/main.tsx"]);
  assert.deepEqual(files("src").filter((f) => f.endsWith(".css")), ["src/styles.css"]);
});
