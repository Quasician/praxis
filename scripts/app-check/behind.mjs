// 6.13 Release checks for a bad week. run.mjs checks a tidy day; this opens Praxis on a Thursday morning after falling
// behind since Sunday (made-up tasks with the shape of a real one: missed lifts and rows, daily habits days late, weekly
// chores, a monthly check and a bill, one-off tasks left over, a cook day) and holds it to the rules for catching up:
//
//   - one ask at a time: never two cards, or a card and a ritual, on screen together
//   - a missed repeat waits for its next turn; nothing stays on a past day except what's tied to its day (@cook-day)
//   - nothing lands on a time that has already gone today (no "how did it go?" for it)
//   - training is never doubled up: no day holds two sessions
//   - no day over its limit
//   - one undo puts every task back where it was
//
//   npm run build && node scripts/app-check/behind.mjs     (part of npm run check:app)
process.env.TZ = "America/Los_Angeles";
import { chromium } from "playwright";
import { spawn } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { startFakeTodoist } from "./fake-todoist.mjs";

const PKG = JSON.parse(fs.readFileSync("package.json", "utf8"));
const FAKE_PORT = Number(process.env.PRAXIS_CHECK_FAKE_PORT || 4998) + 2;
const APP_PORT = Number(process.env.PRAXIS_CHECK_PORT || 4597) + 2;
const BASE = `http://localhost:${APP_PORT}`;
const SHOTS = process.env.PRAXIS_CHECK_SHOTS || "";
const LIMIT = 300;   // minutes a day holds
const DAY = 864e5;
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

// Thursday, 9:20 in the morning. Fixed, so the weekdays below mean what they say.
const now = new Date(2026, 11, 10, 9, 20, 0, 0);
const d0 = new Date(now); d0.setHours(0, 0, 0, 0);
const day = (n) => ymd(new Date(+d0 + n * DAY));   // n days from today (negative: ago)
const today = day(0);

const fake = startFakeTodoist(FAKE_PORT, now, { bare: true });
let n = 0;
const add = (content, on, hm, rule, labels, min, extra = {}) => fake.addTask({ id: `b${n++}`, content, project_id: extra.project || "home", labels,
  due: { date: hm ? `${day(on)}T${hm}:00` : day(on), ...(rule ? { is_recurring: true, string: rule } : {}) },
  ...(min ? { duration: { amount: min, unit: "minute" } } : {}), child_order: n, added_at: new Date(+d0 - 20 * DAY).toISOString(), ...(extra.priority ? { priority: extra.priority } : {}) });
// Training: two lifts and two rows missed, today's lift and tomorrow's still ahead.
add("Lifting: Upper A", -3, "16:30", "every monday at 4:30pm", ["habit"], 60);
add("Lifting: Lower A", -2, "16:30", "every tuesday at 4:30pm", ["habit"], 60);
add("Lifting: Upper B", 0, "16:30", "every thursday at 4:30pm", ["habit"], 60);
add("Lifting: Lower B", 1, "16:30", "every friday at 4:30pm", ["habit"], 60);
add("Rowing: Zone 2", -1, "06:30", "every wednesday at 6:30am", ["habit"], 30);
add("Rowing: Long 2", -4, "07:00", "every sunday at 7am", ["habit"], 60);
// Daily habits days late; one whose time today has already gone.
add("Daily walk", -4, null, "every day", ["habit", "light"], 30);
add("Meditation", -3, "22:15", "every day at 10:15pm", ["habit", "light"], 10);
add("Morning stretch", -2, "07:00", "every day at 7am", ["habit", "light"], 10);
// Weekly chores, a monthly check, a filter every three weeks and a bill.
add("Clean bathroom", -4, "10:00", "every sunday at 10am", [], 30);
add("Water plants", -5, null, "every week", ["light"], 10);
add("Monthly account check", -3, "15:30", "every month", [], 30, { project: "work" });
add("Vacuum the air filter", -2, "20:05", "every 3 weeks", ["light"], 10);
add("Pay the phone bill", -2, null, "every month", ["light"], 5, { project: "work" });
// One-off tasks left over, and a cook day (tied to its day: it stays).
add("Clean shoes", -2, "16:15", null, ["light"], 30);
add("Call a friend", -3, null, null, [], 30);
add("Sort the receipts", -1, null, null, ["deep"], 45, { project: "work" });
add("Book a dentist visit", -1, null, null, ["light"], 15);
add("Draft the packing list", -4, null, null, [], 30);
add("Fix the bike light", -4, null, null, [], 20);
add("Cook: dinner one", -1, null, null, ["cook-day"], 0);
// Today's own and the rest of the week.
add("Course module", 0, null, null, ["deep"], 60, { project: "music" });
add("Reply to the landlord", 0, null, null, ["light"], 15);
add("Night skincare", 0, "22:00", "every day at 10pm", ["habit", "light"], 5);
add("Weekly review", 3, "19:00", "every sunday at 7pm", ["light"], 45, { priority: 3 });
add("Practice scales", 2, null, null, [], 120, { project: "music" });
const before = JSON.parse(JSON.stringify(fake.tasks()));
const byId = new Map(before.map((t) => [t.id, t]));

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "praxis-behind-"));
const history = {};
for (let k = 5; k <= 14; k++) history[day(-k)] = { committedAt: "x", planned: [{ id: `h${k}`, content: "Block", wp: 2, project: "home", committed: true, min: 60, start: 600 }] };
fs.writeFileSync(path.join(dataDir, "praxis.config.json"), JSON.stringify({
  areas: [{ id: "a1", name: "Home", color: "blue", projects: ["home"] }, { id: "a2", name: "Music", color: "violet", projects: ["music"] }, { id: "a3", name: "Work", color: "green", projects: ["work"] }],
  // Last shut down on Sunday, opened yesterday (so not a fresh start), never asked about leftovers.
  planner: { lastShutdown: day(-4), morningCommit: true, sundayLetter: false, weeklyAuto: false, workDays: [], dayStart: "07:00", dayEnd: "21:30", dayLimit: LIMIT },
  history, lastOpen: day(-1), lastSeenVersion: PKG.version, ui: { theme: "light" },
}));
const app = spawn(process.execPath, ["dist/server/standalone.cjs"], {
  env: { ...process.env, PORT: String(APP_PORT), PRAXIS_DATA_DIR: dataDir, TODOIST_TOKEN: "check", TODOIST_BASE: `http://127.0.0.1:${FAKE_PORT}`, PRAXIS_COMBINED: "off" },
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
  if (SHOTS && page) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, `behind-${results.length}-${name.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.png`) }).catch(() => undefined); }
}
const tick = async (ms = 1500) => { await page.clock.runFor(ms); await page.waitForTimeout(250); };

// ---------- the rules ----------
const ASKS = "#catch-up, #overload, #stale, #whats-new, #check-in, #routine-note, .ritual-panel, dialog[open]";
/** Rule: one ask at a time. */
async function oneAsk(when) {
  const open = await page.$$eval(ASKS, (els) => els.filter((e) => e.offsetParent !== null || e.tagName === "DIALOG").map((e) => e.id || e.className));
  if (open.length > 1) throw new Error(`${when}: ${open.length} things asking at once (${open.join(", ")})`);
  return open;
}
const dateOf = (t) => t.due?.date?.slice(0, 10) || null;
const TRAINING = /^(lifting|rowing):/i;
/** Rules on what's in Todoist: nothing behind but cook days, nothing on a gone time, one session a day, no day over its limit. */
function stateRules(tasks) {
  const errs = [];
  for (const t of tasks) {
    const d = dateOf(t);
    if (d && d < today && !(t.labels || []).includes("cook-day")) errs.push(`"${t.content}" still on ${d}`);
    const was = byId.get(t.id);
    if (was && JSON.stringify(was.due) !== JSON.stringify(t.due) && d === today && t.due.date.length > 10 && new Date(t.due.date) < now) errs.push(`"${t.content}" moved onto ${t.due.date.slice(11, 16)}, a time already gone`);
  }
  for (let k = 0; k <= 7; k++) {
    const on = tasks.filter((t) => dateOf(t) === day(k));
    const sessions = on.filter((t) => TRAINING.test(t.content) && (t.labels || []).includes("habit"));
    if (sessions.length > 1) errs.push(`${day(k)} holds ${sessions.length} training sessions (${sessions.map((t) => t.content).join(", ")})`);
    const min = on.reduce((s, t) => s + (t.duration?.amount || 0), 0);
    if (min > LIMIT) errs.push(`${day(k)} holds ${min} min, over its ${LIMIT}`);
  }
  if (errs.length) throw new Error(errs.join("; "));
}

try {
  await waitFor(async () => (await fetch(`${BASE}/api/status`, { headers: { "X-Planner": "1" } })).ok, "the app's server");
  browser = await chromium.launch({ ...(process.env.PRAXIS_CHECK_CHANNEL ? { channel: process.env.PRAXIS_CHECK_CHANNEL } : {}), ...(process.env.PRAXIS_CHECK_CHROMIUM ? { executablePath: process.env.PRAXIS_CHECK_CHROMIUM } : {}), args: ["--no-sandbox"] });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, timezoneId: "America/Los_Angeles", colorScheme: "light" });
  page = await ctx.newPage();
  page.on("pageerror", (e) => pageErrors.push(e.message));
  await page.clock.install({ time: now });
  await page.goto(BASE);
  await page.waitForSelector("#canvas", { timeout: 20000 });
  await tick(4000); await tick(3000);

  await check("behind since Sunday: one Catch up card, and nothing else asking", async () => {
    await page.waitForSelector("#catch-up", { timeout: 15000 });
    await oneAsk("on opening");
    if (await page.locator("#check-in").count()) throw new Error("a check-in asks how a missed task went");
  });
  await check("missed repeats wait for their next turn; training is dropped, not doubled up", async () => {
    const c = await waitFor(async () => { const x = await config(); return x.history?.[today]?.catchUp ? x : null; }, "the catch-up note");
    const kinds = Object.fromEntries(c.history[today].catchUp.moved.map((m) => [byId.get(m.id)?.content, m.kind]));
    const want = { "Lifting: Upper A": "training", "Rowing: Long 2": "training", "Daily walk": "missed", "Clean bathroom": "missed", "Monthly account check": "today", "Pay the phone bill": "today" };
    for (const [name, kind] of Object.entries(want)) if (kinds[name] !== kind) throw new Error(`"${name}" was ${kinds[name] || "not moved"}, not ${kind}`);
    const after = fake.tasks(), find = (name) => after.find((t) => t.content === name);
    const expect = { "Lifting: Upper A": `${day(4)}T16:30:00`, "Lifting: Lower A": `${day(5)}T16:30:00`, "Rowing: Zone 2": `${day(6)}T06:30:00`,
      "Daily walk": today, "Morning stretch": `${day(1)}T07:00:00`, "Meditation": `${today}T22:15:00` };
    for (const [name, date] of Object.entries(expect)) if (find(name)?.due?.date !== date) throw new Error(`"${name}" is on ${find(name)?.due?.date}, not ${date}`);
    if (find("Cook: dinner one")?.due?.date !== day(-1)) throw new Error("the cook day moved");
    if (find("Clean shoes")?.due?.date !== byId.get(find("Clean shoes").id).due.date) throw new Error("a one-off moved before you were asked");
    for (const g of ["missed", "training", "today"]) if (!(await page.locator(`#catch-up [data-kind="${g}"]`).count())) throw new Error(`the card has no ${g} group`);
  });
  await check("the morning commit waits for the card", async () => {
    if (await page.locator('.ritual-panel[data-ritual="morning"]').count()) throw new Error("the morning commit opened over the card");
  });
  await check("asked once: the one-off tasks spread over days with room, and the week keeps to the rules", async () => {
    await page.click("#cu-yes"); await tick(2500);
    await waitFor(async () => (await config()).planner?.selfHeal === true, "the answer saved");
    await waitFor(() => !fake.tasks().some((t) => dateOf(t) && dateOf(t) < today && !(t.labels || []).includes("cook-day")), "nothing left behind", 10000).catch(() => undefined);
    stateRules(fake.tasks());
    await oneAsk("after answering");
  });
  await check("one undo puts every task back where it was", async () => {
    const was = JSON.stringify(fake.tasks().map((t) => [t.id, t.due?.date]));
    await page.click("#cu-undo"); await tick(2500);
    const back = await waitFor(() => fake.tasks().every((t) => t.due?.date === byId.get(t.id)?.due?.date) || null, "every task back", 10000)
      .catch(() => { throw new Error(fake.tasks().filter((t) => t.due?.date !== byId.get(t.id)?.due?.date).map((t) => `"${t.content}" on ${t.due?.date}, was ${byId.get(t.id)?.due?.date}`).join("; ")); });
    if (!back || was === JSON.stringify(before.map((t) => [t.id, t.due?.date]))) throw new Error("nothing had moved");
    await page.waitForSelector("#catch-up .cu-q:has-text('Put back')");
  });
  await check("after OK the morning commit opens, still one thing at a time", async () => {
    await page.click("#cu-ok"); await tick(2500);
    await page.waitForSelector('.ritual-panel[data-ritual="morning"]', { timeout: 10000 });
    await oneAsk("with the morning commit open");
    await page.keyboard.press("Escape"); await tick(2000);
    for (let i = 0; i < 4; i++) { await oneAsk(`afterwards (${i})`); await tick(1500); }
  });
  await check("no errors in the page", async () => { if (pageErrors.length) throw new Error(pageErrors.slice(0, 3).join(" | ")); });
} catch (e) {
  results.push([false, "setup", e.message]); console.log(`  ✗ setup: ${e.message}`);
} finally {
  await browser?.close().catch(() => undefined);
  app.kill(); fake.server.close();
  if (process.env.PRAXIS_CHECK_DEBUG) for (const c of fake.sent) console.log(JSON.stringify(c).slice(0, 200));
}
const failed = results.filter((r) => !r[0]);
console.log(failed.length ? `\n${failed.length} of ${results.length} bad-week checks failed.` : `\nAll ${results.length} bad-week checks passed.`);
if (failed.length && appLog) console.log("\nApp output:\n" + appLog.slice(-3000));
process.exit(failed.length ? 1 : 0);
