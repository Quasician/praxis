// The UI rules in CLAUDE.md ("UI rules"), as far as a test can hold them. Each rule here is one the app already
// meets; a step that makes the app meet another adds its check in the same PR, never before.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const css = fs.readFileSync("src/styles.css", "utf8");

/** The animations that may loop for ever, and what each one says. A loop says "this is happening now" (something is
    in flight) or is the sky itself, which is drawn from the real time and weather. Anything else that loops is
    decoration: give it an end, or show the state another way. */
const LOOPS: Record<string, string> = {
  spin: "in flight: a refresh or a save is running",
  shimmer: "in flight: the list is still loading",
  breathe: "in flight: a focus timer is running",
  "sun-breathe": "in flight: the focus screen, while its timer runs",
  "wcloud-sway": "the sky: the weather's clouds",
  "idea-drift": "the sky: kept ideas drifting by",
  "celebrate-glow": "older than these rules (the mark on a habit that has formed): don't copy it",
};

test("only what is in flight, or the sky, loops for ever", () => {
  const looping = new Set([...css.matchAll(/animation:\s*([\w-]+)[^;{}]*\binfinite\b/g)].map((m) => m[1] ?? ""));
  for (const name of looping) assert.ok(name in LOOPS, `"${name}" loops for ever: say why in LOOPS (tests/uiRules.test.ts), or give it an end`);
  for (const name of Object.keys(LOOPS)) assert.ok(looping.has(name), `"${name}" no longer loops: take it off LOOPS`);
  assert.ok(!/animation-iteration-count:\s*infinite/.test(css), "write a loop in the animation shorthand, where this test can read its name");
});

test("no eyebrows: uppercase labels don't grow", () => {
  // Six were there when the rules were written (settings subheads, the routine panel's title, the start screen, a
  // recipe's subheads). A new small uppercase label above a heading is an eyebrow: use sentence case and the type scale.
  const n = (css.match(/text-transform:\s*uppercase/g) ?? []).length;
  assert.ok(n <= 6, `${n} uppercase rules in src/styles.css, 6 at most: lower this number when you remove one`);
});

test("monospace is for keys and code the user pastes, nowhere else", () => {
  const allowed = ["#claude-key", ".claude-form code"];
  const rules = css.replace(/--mono:[^;]*;/g, "");
  const using = [...rules.matchAll(/([^{}]+)\{[^{}]*(?:var\(--mono|monospace)[^{}]*\}/g)].map((m) => (m[1] ?? "").trim());
  assert.deepEqual(using, allowed);
});

test("Progress has one look: Arete's screens take their colours, corners and type from Praxis", () => {
  const scope = css.slice(css.indexOf("\n.arete-scope {"));
  assert.ok(scope.length > 1000, "the .arete-scope part of src/styles.css is the last part");
  // Each of Arete's tokens is one of Praxis's (the --p-* names .pv-main sets), so a change to Praxis's look reaches every screen.
  for (const [token, from] of Object.entries({ "--primary": "--p-accent", "--panel": "--p-panel", "--panel-border": "--p-line", "--text": "--p-ink", "--subtle": "--p-ink-2", "--radius": "--p-radius" })) {
    const set = [...scope.matchAll(new RegExp(`\\s${token}:\\s*([^;]+);`, "g"))].map((m) => (m[1] ?? "").trim());
    assert.deepEqual(set, [`var(${from})`], `${token} in .arete-scope`);
  }
  assert.ok(!scope.includes("data-arete-theme"), "Arete's screens have no themes of their own: light or dark follows the canvas");
  assert.ok(!/font-family:(?!\s*inherit)/.test(scope.replace(/font-family:\s*(?:var\(--mono\)|ui-monospace|monospace)[^;]*;/g, "")), "Arete's screens use Praxis's typeface");
});
