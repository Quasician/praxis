// Release checks (4.3): starts the built app against a stand-in Todoist, opens it in a real browser, and clicks through the
// main screens and rituals the way you would. Every release waits for these to pass (.github/workflows).
//
//   npm run build && npm run check:app
//
// Set PRAXIS_CHECK_CHANNEL=chrome to use an installed Chrome instead of Playwright's own Chromium,
// and PRAXIS_CHECK_SHOTS=folder to keep a screenshot of each step.
process.env.TZ = "America/Los_Angeles";
import { chromium } from "playwright";
import { spawn } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { startFakeTodoist } from "./app-check/fake-todoist.mjs";

const PKG = JSON.parse(fs.readFileSync("package.json", "utf8"));
const FAKE_PORT = Number(process.env.PRAXIS_CHECK_FAKE_PORT) || 4998;
const APP_PORT = Number(process.env.PRAXIS_CHECK_PORT) || 4597;
const BASE = `http://localhost:${APP_PORT}`;
const SHOTS = process.env.PRAXIS_CHECK_SHOTS || "";
const DAY = 864e5;
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

// The checks run at 10 in the morning of today, whatever time it really is.
const now = new Date(); now.setHours(10, 0, 0, 0);
const today = ymd(now);

// ---------- a data folder with ten days of history and settings from before 4.3 (no version number) ----------
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "praxis-check-"));
const history = {};
for (let n = 1; n <= 10; n++) history[ymd(new Date(+now - n * DAY))] = { committedAt: "x", planned: [
  { id: `h${n}-0`, content: "Morning block", wp: 3, project: "work", committed: true, min: 60, start: 540 },
  { id: `h${n}-1`, content: "Evening block", wp: 2, project: "home", committed: true, min: 60, start: 1140 },
] };
fs.writeFileSync(path.join(dataDir, "praxis.config.json"), JSON.stringify({
  areas: [{ id: "a1", name: "Home", color: "blue", projects: ["home"] }, { id: "a2", name: "Music", color: "violet", projects: ["music"] }, { id: "a3", name: "Work", color: "green", projects: ["work"] }],
  planner: { lastAuto: today, morningCommit: true, selfHeal: false, sundayLetter: false, weeklyAuto: false, workDays: [], dayStart: "07:00", dayEnd: "21:30" },   // no Friday/weekend week draft taking over the screen: the checks start on the day
  history, lastOpen: today, lastSeenVersion: PKG.version, ui: { theme: "light" },
  // The projects have been in the sky for two months (a project Praxis has only just seen counts as brand new, never as stalled).
  sky: { dust: {}, cons: Object.fromEntries(["m1", "m2", "m3"].map((id) => [id, { name: id, since: new Date(+now - 60 * DAY).toISOString(), steps: [] }])) },
}));

// 5.3: the bridge to Arete. Arete's file says the 7:00 "Morning row" habit was rowed on Concept2 at 7:02 for 31 minutes.
const bridgeDir = path.join(dataDir, "bridge"), areteFile = path.join(dataDir, "arete-today.json");
const atToday = (h, m) => { const d = new Date(now); d.setHours(h, m, 0, 0); return d.toISOString(); };
fs.writeFileSync(areteFile, JSON.stringify({ version: 1, app: "arete", appVersion: "0.12.0", writtenAt: atToday(7, 40), date: today,
  habits: [{ id: "h-row", name: "Morning row", kind: "row", context: "body", taskIds: ["w0"], scheduledToday: true, doneToday: "full", fullMinutes: 30, minimumMinutes: 5,
    minimum: "Just 5 minutes: Morning row", stage: "building", strength: 0.4, dontMissTwice: false }],
  sessions: [{ kind: "row", context: "body", source: "concept2", startedAt: atToday(7, 2), minutes: 31, title: "Zone 2" }], food: { meals: 1 },
  // 5.5: last night from Garmin, through Arete: the morning commit opens on Low.
  readiness: { suggest: "full", why: "Full: 7 h 30 m of sleep · HRV balanced.", hasSleep: true },
  // 5.12: the week for Praxis's review: a habit to keep first and the body.
  week: { weekStart: today, keptRate: 0.75, slipped: null, habits: [{ name: "Morning row", scheduled: 4, kept: 3, minimum: 1 }], suggestions: [],
    keeping: [{ name: "Reading time", state: "lapsed", quietDays: 9 }],
    body: { partial: true, activeMinutes: 162, activeGoal: 150, workoutsDone: 3, workoutsPlanned: 4, sleep: { nights: 5, avgMinutes: 425, atGoal: 1, goal: 480 },
      weight: { trend: 181.4, change: -0.4, units: "lb" }, food: { days: 5, kcal: 1880, proteinG: 128 } } },
  // 5.14: four weeks of training: a hard lower-body lift every Monday and a row every other day, a program in its third week.
  training: { plan: [["lift"], ["row"], [], ["lift"], ["row"], [], []], program: { name: "Base block", kind: "row", start: ymd(new Date(+now - 15 * DAY)), weeks: 8 },
    days: Array.from({ length: 28 }, (_, i) => {
      const d = new Date(+now - (27 - i) * DAY), wd = (d.getDay() + 6) % 7, planned = [["lift"], ["row"], [], ["lift"], ["row"], [], []][wd];
      return { date: ymd(d), sleepMinutes: 450, planned, sessions: planned.map((kind) => ({ kind, minutes: 45, hard: wd === 0 })) };
    }) } }));

const plus = (n) => ymd(new Date(+now + n * DAY));
const EX = [
  [1, "Grocery run", 45, "home"], [1, "Call Mom", 30, "home"], [1, "Clean the kitchen", 40, "home"],
  [2, "Meal prep for the week", 90, "home"], [2, "Read: chapter 9", 30, "music"], [2, "Laundry", 30, "home"],
  [3, "Quarterly planning doc", 90, "work"], [3, "1:1 with Sam", 30, "work"], [3, "Reply to recruiter", 15, "work"], [3, "Pay rent", 10, "home"],
  [4, "Design review", 60, "work"], [4, "Fix the login bug", 90, "work"], [4, "Book dentist", 10, "home"],
  [5, "Write the release notes", 45, "work"], [5, "Team lunch", 60, "work"], [5, "Practice scales", 30, "music"],
  [6, "Interview prep", 60, "work"], [6, "Pick up the package", 20, "home"], [6, "Budget check-in", 30, "home"],
  [7, "Demo for the team", 45, "work"], [7, "Sketch the new logo", 60, "home"],
  [8, "Hike with friends", 180, "home"], [9, "Plan next week", 30, "home"], [9, "Call Grandpa", 30, "home"],
];
// A busy sky: more projects with deadlines close together, so the shots show constellations making room for each other.
const st = (n, done) => Array.from({ length: n }, (_, i) => [`Step ${i + 1}`, i < done ? 3 + i : null]);
const PROJECTS = [
  ["m4", "Holiday cards", "home", st(5, 2), 7], ["m5", "Fix the bike", "home", st(3, 1), 5], ["m6", "Tax paperwork", "home", st(6, 1), 40],
  ["m7", "Recital pieces", "music", st(7, 3), 8], ["m8", "Learn chord voicings", "music", st(4, 0), null],
  ["m9", "Q1 roadmap", "work", st(6, 2), 9], ["m10", "Onboarding guide", "work", st(5, 1), 9], ["m11", "Hiring loop", "work", st(4, 2), 12],
];
const fake = startFakeTodoist(FAKE_PORT, now, { projects: PROJECTS, extra: EX.map(([d, c, m, p], i) => ({ id: `x${i}`, content: c, project_id: p, due: { date: plus(d) }, duration: { amount: m, unit: "minute" }, child_order: 30 + i })) });
const app = spawn(process.execPath, ["dist/server/standalone.cjs"], {
  env: { ...process.env, PORT: String(APP_PORT), PRAXIS_DATA_DIR: dataDir, TODOIST_TOKEN: "check", TODOIST_BASE: `http://127.0.0.1:${FAKE_PORT}`,
    PRAXIS_BRIDGE_DIR: bridgeDir, PRAXIS_ARETE_FILE: areteFile },
  stdio: ["ignore", "pipe", "pipe"],
});
let appLog = "";
app.stdout.on("data", (b) => (appLog += b)); app.stderr.on("data", (b) => (appLog += b));

const config = async () => (await fetch(`${BASE}/api/config`, { headers: { "X-Planner": "1" } })).json();
async function waitFor(fn, what, ms = 15000) {
  const t0 = Date.now();
  for (;;) {
    try { const v = await fn(); if (v) return v; } catch { /* not yet */ }
    if (Date.now() - t0 > ms) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 200));
  }
}

const results = [];
let browser, page;
const pageErrors = [];
async function check(name, fn) {
  try { await fn(); results.push([true, name]); console.log(`  ✓ ${name}`); }
  catch (e) { results.push([false, name, e.message]); console.log(`  ✗ ${name}\n      ${String(e.message).split("\n")[0]}`); }
  if (SHOTS && page) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, `${results.length}-${name.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.png`) }).catch(() => undefined); }
}
const tick = async (ms = 1500) => { await page.clock.runFor(ms); await page.waitForTimeout(300); };
const OUT = process.env.OUT || "/tmp/preview-shots";
fs.mkdirSync(OUT, { recursive: true });
const shot = (n) => page.screenshot({ path: path.join(OUT, n + ".png") });
try {
  await waitFor(async () => (await fetch(`${BASE}/api/status`, { headers: { "X-Planner": "1" } })).ok, "server");
  browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium", args: ["--no-sandbox"] });
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2, timezoneId: "America/Los_Angeles", colorScheme: "light" });
  page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("pageerror", e.message));
  await page.clock.install({ time: now });
  await page.goto(BASE); await page.waitForSelector("#canvas"); await tick(4000);
  await waitFor(async () => (await page.locator("#list li.task").count()) >= 4, "tasks");
  await tick(3000);
  await shot("day");
  await page.click("#log-btn"); await tick(600); await shot("log"); await page.click("#log-btn"); await tick(400);
  const rects = (n) => page.evaluate(() => Object.fromEntries([".cv-mid", ".cv-sky", ".cv-sky-svg", ".cv-land", ".cv-bottom", ".cv-left", ".cv-right"].map((s) => { const r = document.querySelector(s)?.getBoundingClientRect(); return [s, r ? [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)] : null]; }))).then((r) => process.env.RECTS && console.log(n, JSON.stringify(r)));
  await rects("day");
  await page.click('[data-view="week"]'); await tick(2500); await shot("week"); await rects("week");
  await page.click('[data-view="areas"]'); await tick(2500); await shot("sky");
  await page.click('[data-view="progress"]'); await tick(2500); await shot("progress-planning");
  // Whole sections, top to bottom: the panel grows to fit instead of scrolling, and the window grows with it.
  const tall = async (n) => {
    await page.addStyleTag({ content: ".pv-main{max-height:none!important;overflow:visible!important}" });
    const need = await page.evaluate(() => { const m = document.querySelector("#progress-view"); return m ? m.getBoundingClientRect().top + m.scrollHeight + 40 : 1000; });
    await page.setViewportSize({ width: 1600, height: Math.max(1000, Math.ceil(need)) }); await tick(400);
    const need2 = await page.evaluate(() => { const m = document.querySelector("#progress-view"); return m ? m.getBoundingClientRect().top + m.scrollHeight + 40 : 1000; });
    if (need2 > need + 4) { await page.setViewportSize({ width: 1600, height: Math.ceil(need2) }); await tick(300); }
    await shot(n);
    await page.setViewportSize({ width: 1600, height: 1000 }); await tick(300);
  };
  await tall("progress-planning-full");
  for (const s of ["Habits", "Training", "Sleep", "Body", "Food", "Reading", "Connections"]) {
    await page.click(`#pv-sections .pv-nav-item:has-text("${s}")`); await tick(600);
    await shot("progress-" + s.toLowerCase()); await tall("progress-" + s.toLowerCase() + "-full");
    if (s === "Training") for (const t of ["Strength", "Cardio", "Plan"]) { await page.click(`.pva-seg button:has-text("${t}")`); await tick(500); await tall("progress-training-" + t.toLowerCase() + "-full"); }
  }
  console.log("done");
} catch (e) { console.log("FAILED", e.message); }
await browser?.close(); app.kill(); fake.close?.(); process.exit(0);
