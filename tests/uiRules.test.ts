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

/** The type scale. Anything between two steps reads as a mistake, and nothing is smaller than 12px. */
const SIZES = ["12px", "13px", "15px", "18px", "22px", "30px"];
/** The corners: small marks, controls, panels, pills. */
const CORNERS = ["0", "4px", "8px", "var(--radius)", "999px", "50%", "inherit"];

test("type is on one scale, and nothing is smaller than 12px", () => {
  const sizes = [...css.matchAll(/font-size:\s*([^;}]+)/g)].map((m) => (m[1] ?? "").replace("!important", "").trim());
  const short = [...css.matchAll(/font:\s*([^;{}]+)/g)].map((m) => m[1] ?? "").filter((v) => !/^inherit\b/.test(v.trim()))
    .map((v) => /(?:^|\s)([\d.]+(?:px|em|rem|%))(?:\/|\s)/.exec(v)?.[1] ?? v);
  // Two that aren't steps: the start screen's title grows with the window, and a very wide screen gets a larger body.
  const also = ["clamp(30px, 4.4vw, 54px)", "16px"];
  const off = [...new Set([...sizes, ...short])].filter((v) => !SIZES.includes(v) && !also.includes(v));
  assert.deepEqual(off, [], `sizes off the scale (${SIZES.join(", ")})`);
  assert.equal(sizes.filter((v) => v === "16px").length, 1, "16px is only the body on a very wide screen");
});

test("corners come in four sizes", () => {
  const off = new Set<string>();
  for (const m of css.matchAll(/border-radius:\s*([^;}]+)/g)) {
    for (const part of (m[1] ?? "").replace("!important", "").trim().split(/\s+/)) if (!CORNERS.includes(part)) off.add(part);
  }
  assert.deepEqual([...off], [], `corners that aren't one of ${CORNERS.join(", ")}`);
});

test("the faintest text still reads: 4.5 to 1 on a panel and on the page, light and dark", () => {
  const lum = (hex: string) => {
    const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a: string, b: string) => { const [hi = 0, lo = 0] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
  const themes = [/:root, \[data-theme="light"\] \{([^}]+)\}/.exec(css)?.[1] ?? "", /\n\[data-theme="dark"\] \{([^}]+)\}/.exec(css)?.[1] ?? ""];
  for (const block of themes) {
    const token = (name: string) => new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`).exec(block)?.[1] ?? "";
    for (const ground of ["panel", "bg"]) {
      const r = ratio(token("ink-3"), token(ground));
      assert.ok(r >= 4.5, `--ink-3 ${token("ink-3")} on --${ground} ${token(ground)} is ${r.toFixed(2)} to 1`);
    }
  }
});
