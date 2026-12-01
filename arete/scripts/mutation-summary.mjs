// Turns Stryker's JSON report into a Markdown table: the mutation score of each file, weakest first.
// `node scripts/mutation-summary.mjs reports/mutation/mutation.json [--functions] [--survivors]`: --functions adds a
// table per top-level function (weakest first), --survivors lists every surviving mutant.
// The weekly CI run (.github/workflows/mutation.yml) writes this into the run's summary.
import fs from "fs";

const [file = "reports/mutation/mutation.json"] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const listSurvivors = process.argv.includes("--survivors");
const byFunction = process.argv.includes("--functions");
if (!fs.existsSync(file)) { console.log(`No mutation report at ${file}.`); process.exit(0); }
const report = JSON.parse(fs.readFileSync(file, "utf8"));

const pct = (n, d) => (d ? ((100 * n) / d).toFixed(1) : "–");
const rows = [];
const all = { killed: 0, survived: 0, noCov: 0, other: 0 };
for (const [name, f] of Object.entries(report.files)) {
  const c = { killed: 0, survived: 0, noCov: 0, other: 0 };
  for (const m of f.mutants) {
    if (m.status === "Killed" || m.status === "Timeout") c.killed++;
    else if (m.status === "Survived") c.survived++;
    else if (m.status === "NoCoverage") c.noCov++;
    else c.other++; // CompileError, RuntimeError, Ignored: not counted in the score
  }
  for (const k of Object.keys(all)) all[k] += c[k];
  rows.push({ name, ...c });
}
const score = (c) => pct(c.killed, c.killed + c.survived + c.noCov);
const covered = (c) => pct(c.killed, c.killed + c.survived);
rows.sort((a, b) => a.killed / (a.killed + a.survived + a.noCov || 1) - b.killed / (b.killed + b.survived + b.noCov || 1));

console.log("## Mutation score\n");
console.log(`**${score(all)}%** of ${all.killed + all.survived + all.noCov} mutants caught (${covered(all)}% of those the tests reach).\n`);
console.log("| File | Score | Of reached | Caught | Survived | Not reached |");
console.log("|---|---:|---:|---:|---:|---:|");
for (const r of rows) console.log(`| ${r.name} | ${score(r)}% | ${covered(r)}% | ${r.killed} | ${r.survived} | ${r.noCov} |`);

if (byFunction) {
  // A mutant belongs to the nearest top-level declaration above it (good enough for one-declaration-per-rule files).
  const decl = /^(?:export\s+)?(?:async\s+)?(?:function\*?\s+(\w+)|(?:const|let)\s+(\w+)\s*[:=])/;
  const fns = [];
  for (const [name, f] of Object.entries(report.files)) {
    const starts = f.source.split("\n").map((l, i) => { const m = decl.exec(l); return m ? { line: i + 1, fn: m[1] ?? m[2] } : null; }).filter(Boolean);
    const groups = new Map();
    for (const m of f.mutants) {
      const owner = starts.filter((s) => s.line <= m.location.start.line).pop()?.fn ?? "(top level)";
      const c = groups.get(owner) ?? { name: `${name.replace(/^src\/(domain|shared)\//, "")} ${owner}`, killed: 0, survived: 0, noCov: 0, other: 0 };
      if (m.status === "Killed" || m.status === "Timeout") c.killed++;
      else if (m.status === "Survived") c.survived++;
      else if (m.status === "NoCoverage") c.noCov++;
      else c.other++;
      groups.set(owner, c);
    }
    fns.push(...groups.values());
  }
  // Most missed mutants first: where a new test (or a proof) buys the most.
  fns.sort((a, b) => b.survived + b.noCov - (a.survived + a.noCov));
  console.log("\n## By function (most missed first, 10+ mutants)\n");
  console.log("| Function | Score | Caught | Survived | Not reached |");
  console.log("|---|---:|---:|---:|---:|");
  for (const r of fns.filter((r) => r.killed + r.survived + r.noCov >= 10)) console.log(`| ${r.name} | ${score(r)}% | ${r.killed} | ${r.survived} | ${r.noCov} |`);
}

if (listSurvivors) {
  console.log("\n## Survivors\n");
  for (const [name, f] of Object.entries(report.files)) {
    const lines = f.source.split("\n");
    for (const m of f.mutants.filter((x) => x.status === "Survived")) {
      const l = m.location.start.line;
      console.log(`- ${name}:${l} ${m.mutatorName}: \`${(lines[l - 1] ?? "").trim().slice(0, 140)}\` → \`${String(m.replacement ?? "").replace(/\s+/g, " ").slice(0, 100)}\``);
    }
  }
}
