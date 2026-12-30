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
  // Three are left (the start screen's, mostly). A new small uppercase label above a heading is an eyebrow: use sentence case and the type scale.
  const n = (css.match(/text-transform:\s*uppercase/g) ?? []).length;
  assert.ok(n <= 3, `${n} uppercase rules in src/styles.css, 3 at most: lower this number when you remove one`);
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

// ---------- copy ----------
/** The folders whose copy has been through the pass ("copy is about the user's task"). A later pass adds its folder. */
const COPY_DIRS = ["src/components", "src/domain", "src/data", "src/state", "src/lib"];
/** Old release notes say what was true then. */
const COPY_SKIP = ["src/data/news.ts"];
/** Words about how Praxis is made or where it runs. Each is fine in code and comments; none belongs in what the user reads. */
const MADE_OF = [/\bArete\b/, /@(?:habit|ctx|someday|milestone)\b/, /\bthis (?:PC|Mac)\b/, /\bbrowser tab\b/i, /\bdesktop app\b/i, /\bAPI (?:key|token)\b/i,
  /\b(?:tell|chat with) Claude\b/i];
/** The same, where the word is also an everyday name in code: looked for only in sentences and in text between tags. */
const MADE_OF_IN_SENTENCES = [/\b(?:engine|bridge|server)\b/i, /\bp[1-4]s?\b/];
/** What may stay, and why. */
const COPY_ALLOWED = [
  /labelled <code>@habit<\/code>/, // the one place that says which Todoist label makes a task a habit (Habits › Habits from Todoist)
  /Personal API Key/, // Garmin's own name for the menu the user has to find
  /Copy API token/, // and Todoist's name for its button
  /label like <b>@ctx-money<\/b>/, // the one place that says how to set a task's context by hand (Settings › Planner)
  /match: "@ctx-/, // a time window's own matching words, which the user edits (Settings › Time windows)
  /@habit\\b\/i|\} @habit`|\/ @habit\$\//, // the label Praxis writes on a habit's task, and takes off what it shows (the + box)
  /\^From \(Hevy\|/, // reads answers saved before the names changed
];
const sources = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? sources(`${dir}/${e.name}`) : /\.tsx?$/.test(e.name) ? [`${dir}/${e.name}`] : []));
const uncommented = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:"'`\\])\/\/[^\n]*/g, "$1").replace(/^import [^\n]*$/gm, "");

test("copy is about the user's task, never about how Praxis is made", () => {
  const found: string[] = [];
  for (const file of COPY_DIRS.flatMap(sources).filter((f) => !COPY_SKIP.includes(f))) {
    const code = uncommented(fs.readFileSync(file, "utf8"));
    code.split("\n").forEach((line, i) => {
      if (COPY_ALLOWED.some((ok) => ok.test(line))) return;
      const said = [...line.matchAll(/>([^<>{}]*[A-Za-z][^<>{}]*)</g), ...line.matchAll(/(["'`])((?:\\.|(?!\1)[^\\])*)\1/g)]
        .map((m) => m[2] ?? m[1] ?? "").filter((s) => /[A-Za-z]{2,} [A-Za-z]{2,}/.test(s));
      for (const word of MADE_OF) if (word.test(line)) found.push(`${file}:${i + 1} ${word.source}: ${line.trim().slice(0, 120)}`);
      for (const word of MADE_OF_IN_SENTENCES) if (said.some((s) => word.test(s))) found.push(`${file}:${i + 1} ${word.source}: ${line.trim().slice(0, 120)}`);
    });
  }
  assert.deepEqual(found, []);
});

/** What a reader sees of a line of help: the words between the tags and the computed parts. Only for counting
 *  characters; nothing here is shown or run. */
const words = (jsx: string) => jsx.split(/\$?\{[^{}]*\}|<[^>]*>/).join("").split(/\s+/).join(" ").trim();

test("say less: a Progress heading has one short line of help at most, and a chart's caption is one sentence long", () => {
  const found: string[] = [];
  for (const file of sources("src/components/progress/sections")) {
    const code = uncommented(fs.readFileSync(file, "utf8"));
    code.split("\n").forEach((line, i) => {
      const at = `${file}:${i + 1}`;
      for (const m of line.matchAll(/\b(sub|about|how)(?:=|: )(?:"([^"]*)"|\{`([^`]*)`\}|\{<>(.*)<\/>\})/g)) {
        const said = words(m[2] ?? m[3] ?? m[4] ?? ""), most = m[1] === "how" ? 120 : 90;
        if (said.length > most) found.push(`${at} ${m[1]} is ${said.length} characters (${most} at most): ${said.slice(0, 80)}…`);
      }
    });
  }
  assert.deepEqual(found, [], "cut it, or move how the rule works to the README (Help › How it works)");
});

// ---------- icons ----------
/** Characters that draw a picture: geometric shapes, symbols and dingbats, the less common arrows, emoji. A plain
 *  arrow in a sentence ("Settings → Planner", "10:30 PM → 6:45 AM") and a Mac key's own sign are writing, not icons. */
const PICTURES = /[↩-⇦⇨-⇿■-➿⤀-⧿⬀-⯿]|[\u{1F000}-\u{1FAFF}]/u;
/** A cross or an arrow that is all a button or a chip says. */
const LONE_MARK = />\s*[×✕←↑↓]\s*<\/(?:button|a)>|^\s*[×✕←↑→↓✓]\s*$/;
/** What may stay, and why. */
const ICONS_ALLOWED = [
  /match: "read, reading, |match: "meditat\*, /, // a time window's own matching words: the emoji people put in task names
];

test("an icon is drawn one way: from the one set, never as a character, an emoji or a one-off shape", () => {
  const found: string[] = [];
  for (const file of COPY_DIRS.flatMap(sources).filter((f) => !COPY_SKIP.includes(f))) {
    const code = uncommented(fs.readFileSync(file, "utf8"));
    code.split("\n").forEach((line, i) => {
      if (ICONS_ALLOWED.some((ok) => ok.test(line))) return;
      const at = `${file}:${i + 1}: ${line.trim().slice(0, 120)}`;
      if (PICTURES.test(line)) found.push(`a character as an icon, ${at}`);
      if (LONE_MARK.test(line)) found.push(`a cross or an arrow on its own, ${at}`);
      if (file !== "src/components/Icon.tsx" && /viewBox="0 0 24 24"/.test(line)) found.push(`an icon drawn by hand, ${at}`);
    });
  }
  assert.deepEqual(found, [], "use <Icon name=…> (src/components/Icon.tsx), adding the shape from Lucide if the set lacks it");
});

test("every icon in the set is used, and the sparkles only where Claude does the work", () => {
  const all = COPY_DIRS.flatMap(sources).map((f) => [f, uncommented(fs.readFileSync(f, "utf8"))] as const);
  const set = fs.readFileSync("src/components/Icon.tsx", "utf8");
  const names = [...set.matchAll(/^ {2}"?([a-z-]+)"?: </gm)].map((m) => m[1] ?? "");
  assert.ok(names.length > 10, "the set's names were not found");
  const used = all.filter(([f]) => f !== "src/components/Icon.tsx").map(([, code]) => code).join("\n");
  for (const name of names) assert.ok(used.includes(`"${name}"`), `"${name}" is in the set and nothing draws it: take it out`);
  for (const [file, code] of all) code.split("\n").forEach((line, i, lines) => {
    if (line.includes('name="sparkles"')) assert.match(lines.slice(i, i + 2).join(" "), /Claude|suggest|First step/i, `${file}:${i + 1} draws the sparkles: they mean "Claude does this"`);
  });
});

// ---------- boxes ----------
test("space and rules before boxes: Week's columns and Progress's sections are not cards in a panel", () => {
  // Inside the Week panel only a task card is a box; inside the Progress panel nothing is (a dialog floats above it).
  const FLAT = [".day-col", ".lane", ".lookback", ".training-strip", ".pvs-card", ".pvs-stat", ".pvs-goals", "  .card"];
  for (const sel of FLAT) {
    const head = `\n${sel} {`, at = `\n${css}`.indexOf(head);
    assert.ok(at >= 0, `${sel.trim()} has no rule of its own any more: take it off FLAT`);
    const body = `\n${css}`.slice(at + head.length).split("}")[0] ?? "";
    const box = body.split(";").map((d) => d.split(":")[0]?.trim() ?? "").filter((prop) => ["background", "border", "border-radius", "box-shadow"].includes(prop));
    assert.deepEqual(box, [], `${sel.trim()} is drawn as a box again: separate it with space or a rule (border-top, border-left)`);
  }
});

// ---------- room ----------
test("a box to type in is never the browser's own: every kind has a style in a dialog", () => {
  // The base covers any input but the ones that aren't boxes; naming types one by one is how the playlist links, the
  // app lists and the backup folder were each left bare and tight.
  assert.match(css, /:where\(\.dialog\) :where\(input:not\(\[type=checkbox\], \[type=radio\], \[type=range\], \[type=color\], \[type=file\]\), select, textarea\) \{/);
  assert.match(css, /\n\.seg button, [^{]*\{[^}]*padding:/, "a row of choices has its own look wherever it is");
});

test("a form over Progress is a real dialog, on a solid ground", () => {
  // Drawn as a fixed box it was caught inside the panel, scrolled away with the page and let the page show through.
  const found = sources("src/components").filter((f) => /className="[^"]*\bmodal\b/.test(uncommented(fs.readFileSync(f, "utf8"))));
  assert.deepEqual(found, ["src/components/progress/arete/components/Modal.tsx"]);
  assert.match(css, /\n {2}\.modal \{[^}]*background: var\(--p-raised\)/);
});
