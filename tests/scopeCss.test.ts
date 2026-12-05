// The combined app's Progress shows Arete's own screens: their stylesheet scoped (src/lib/scopeCss.ts) and their packages shared.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { scopeAreteCss } from "../src/lib/scopeCss";

const SAMPLE = `:root,
:root[data-theme='night'] {
  --bg: #000;
}
:root[data-theme="day"] .card { color: red; }
html,
body,
#root {
  height: 100%;
}
body {
  font-size: 14px;
}
.card { padding: 4px; }
@media (max-width: 900px) {
  .card { padding: 2px; }
}
@keyframes pop {
  from { opacity: 0; }
  to { opacity: 1; }
}
`;

test("Arete's styles are nested under .arete-scope: :root and body become the scope, themes an attribute on it", () => {
  const out = scopeAreteCss(SAMPLE);
  const body = out.slice(out.indexOf(".arete-scope {"));
  assert.ok(body.startsWith(".arete-scope {\n") && body.trimEnd().endsWith("}"));
  assert.ok(body.includes("&,\n&[data-arete-theme='night'] {"));
  assert.ok(body.includes("&[data-arete-theme='day'] .card { color: red; }"));
  assert.ok(!/:root|\bhtml\b|\bbody\s*\{|#root/.test(body), "nothing left that styles the whole window");
  assert.ok(body.includes("@media (max-width: 900px)"));
});

test("@keyframes can't nest, so they stay at the top level, whole", () => {
  const out = scopeAreteCss(SAMPLE);
  assert.ok(out.indexOf("@keyframes pop") < out.indexOf(".arete-scope {"));
  assert.ok(out.includes("@keyframes pop {\n  from { opacity: 0; }\n  to { opacity: 1; }\n}"));
  assert.equal(out.match(/@keyframes/g)?.length, 1);
});

test("Arete's real stylesheet keeps no rule for the whole window once scoped", () => {
  const out = scopeAreteCss(fs.readFileSync("arete/src/renderer/src/styles.css", "utf8"));
  const body = out.slice(out.indexOf(".arete-scope {"));
  assert.ok(!/:root|(^|[\s,}])html[\s,{]|(^|[\s,}])body\s*[,{]|#root/.test(body));
  assert.ok(!body.includes("@keyframes"));
});

test("the packages Arete's engine and screens use from the root are the versions Arete asks for", () => {
  const all = (f: string) => { const p = JSON.parse(fs.readFileSync(f, "utf8")); return { ...p.dependencies, ...p.devDependencies } as Record<string, string>; };
  const root = all("package.json"), arete = all("arete/package.json");
  for (const name of ["drizzle-orm", "sql.js", "fflate", "@types/sql.js", "echarts", "react", "react-dom", "@tanstack/react-query", "zustand"]) {
    assert.equal(root[name], arete[name], `${name}: the root has ${root[name]}, arete/ ${arete[name]}`);
  }
});
