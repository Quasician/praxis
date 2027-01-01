// Release checks for Arete in Praxis (docs/adr/0004): the built app with Arete's engine on (PRAXIS_COMBINED=on: no syncs
// of its own), against the stand-in Todoist. The window asks Arete's engine for its side of the day and tells it of a
// habit's tick, and the engine logs the habit and closes its task in Todoist. Run by `npm run check:app` after the main
// checks (run.mjs), which cover Praxis on its own (PRAXIS_COMBINED=off).
process.env.TZ = "America/Los_Angeles";
import { chromium } from "playwright";
import { spawn } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { startFakeTodoist } from "./fake-todoist.mjs";

const PKG = JSON.parse(fs.readFileSync("package.json", "utf8"));
const FAKE_PORT = Number(process.env.PRAXIS_CHECK_FAKE_PORT || 4998) - 2;
const APP_PORT = Number(process.env.PRAXIS_CHECK_PORT || 4597) - 2;
const BASE = `http://localhost:${APP_PORT}`;
const SHOTS = process.env.PRAXIS_CHECK_SHOTS || "";
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const now = new Date(); now.setHours(10, 0, 0, 0);
const today = ymd(now);

// A data folder already set up (no morning commit or week draft taking over the screen).
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "praxis-combined-"));
fs.writeFileSync(path.join(dataDir, "praxis.config.json"), JSON.stringify({
  configVersion: 2,
  planner: { lastAuto: today, morningCommit: false, selfHeal: false, sundayLetter: false, weeklyAuto: false, workDays: [], dayStart: "07:00", dayEnd: "21:30" },
  history: {}, lastOpen: today, lastSeenVersion: PKG.version, ui: { theme: "light" },
}));
const bridgeDir = path.join(dataDir, "bridge");

const fake = startFakeTodoist(FAKE_PORT, now, { reading: true });
const todoist = `http://127.0.0.1:${FAKE_PORT}`;
const app = spawn(process.execPath, ["dist/server/standalone.cjs"], {
  env: { ...process.env, PORT: String(APP_PORT), PRAXIS_DATA_DIR: dataDir, TODOIST_TOKEN: "check", TODOIST_BASE: todoist, ARETE_TODOIST_BASE: todoist,
    PRAXIS_COMBINED: "on" },
  stdio: ["ignore", "pipe", "pipe"],
});
let appLog = "";
app.stdout.on("data", (b) => (appLog += b)); app.stderr.on("data", (b) => (appLog += b));

const H = { "X-Planner": "1", "content-type": "application/json" };
const config = async () => (await fetch(`${BASE}/api/config`, { headers: H })).json();
const op = async (name, args = []) => {
  const r = await fetch(`${BASE}/api/arete/op/${name}`, { method: "POST", headers: H, body: JSON.stringify({ args }) });
  const body = await r.json();
  if (!r.ok) throw new Error(`${name}: ${r.status} ${body.error}`);
  return body.value;
};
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
  if (SHOTS && page) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, `combined-${results.length}-${name.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.png`) }).catch(() => undefined); }
}
const tick = async (ms = 1500) => { await page.clock.runFor(ms); await page.waitForTimeout(250); };

try {
  await waitFor(async () => (await fetch(`${BASE}/api/status`, { headers: H })).ok, "the app's server");
  console.log(`Praxis ${PKG.version}: release checks with the combined switch on`);

  await check("the engine is on, and its habits come from Todoist's @habit tasks through Praxis's connection", async () => {
    const s = await (await fetch(`${BASE}/api/arete/engine`, { headers: H })).json();
    if (s.mode !== "on") throw new Error(`the engine is ${s.mode}`);
    await op("syncNow");
    const day = await op("dayView");
    const row = day.habits.find((h) => h.taskIds.includes("w0"));
    if (!row || row.name !== "Morning row") throw new Error(`habits: ${JSON.stringify(day.habits.map((h) => h.name))}`);
    if (row.doneToday !== "none") throw new Error(`the row is already ${row.doneToday}`);
  });

  browser = await chromium.launch({ ...(process.env.PRAXIS_CHECK_CHANNEL ? { channel: process.env.PRAXIS_CHECK_CHANNEL } : {}), args: ["--no-sandbox"] });
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1000 }, timezoneId: "America/Los_Angeles", colorScheme: "light" });
  page = await ctx.newPage();
  page.on("pageerror", (e) => pageErrors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && /Content Security Policy/i.test(m.text())) pageErrors.push(`CSP: ${m.text().slice(0, 200)}`); });
  await page.clock.install({ time: now });
  page.setDefaultTimeout(10000);

  await check("time away: set from the menu for the coming days, the engine rests the habit, and calling it off takes the rest back", async () => {
    const plus = (n) => { const d = new Date(now); d.setDate(d.getDate() + n); return ymd(d); };
    await page.goto(BASE); await page.waitForSelector("#canvas"); await tick(3000);
    await page.click("#menu-btn"); await page.click("#away-btn"); await tick(1500);
    await waitFor(async () => (await page.locator("#away-dialog #away-habits").count()) > 0, "the habits to rest, from the engine");
    if (!(await page.locator("#away-habits").innerText()).includes("Morning row")) throw new Error("the habit isn't offered");
    await page.fill("#away-from", plus(1)); await page.fill("#away-to", plus(3));
    await page.click("#away-save"); await tick(1500);
    await waitFor(async () => (await page.locator("#away-chip").count()) > 0, "the Away chip");
    const set = await waitFor(async () => (await op("getSettings")).away, "the engine told of the time away");
    const rowId = (await op("getSettings")).habits.find((h) => h.name === "Morning row")?.id;
    if (set.from !== plus(1) || set.to !== plus(3) || !set.habits.includes(rowId)) throw new Error(`the engine has ${JSON.stringify(set)}`);
    if ((await config()).planner?.away?.to !== plus(3)) throw new Error("Praxis didn't keep the stay");
    const pauses = (await op("getSettings")).habits.find((h) => h.id === rowId)?.pauses ?? [];
    if (!pauses.some((p) => p.from === plus(1) && p.to === plus(4))) throw new Error(`the habit's pauses: ${JSON.stringify(pauses)}`);
    await page.click("#away-chip"); await tick(500); await page.waitForSelector("#away-end");
    await page.click("#away-end"); await tick(1500);
    await waitFor(async () => (await page.locator("#away-chip").count()) === 0, "the chip gone after calling it off");
    await waitFor(async () => (await op("getSettings")).away === null, "the engine told the stay is over");
    const after = (await op("getSettings")).habits.find((h) => h.id === rowId)?.pauses ?? [];
    if (after.some((p) => p.from === plus(1))) throw new Error("the rest is still there after calling it off");
  });
  await check("a habit's tick can be undone: its log goes and its task is back on its date", async () => {
    await page.goto(BASE); await page.waitForSelector("#canvas"); await tick(3000);
    const due = () => fake.tasks().find((t) => t.id === "w0").due.date, was = due();
    const row = page.locator("#list li.task", { hasText: "Morning row" });
    await waitFor(async () => (await row.count()) === 1, "the habit's task in today's list");
    await row.locator("button.check").click(); await tick(500);
    await waitFor(() => due() !== was, "the task finished in Todoist");
    await page.getByRole("button", { name: "Undo" }).click(); await tick(1500);
    await waitFor(() => due() === was, "the task back on its date in Todoist");
    await waitFor(async () => { await tick(1000); return (await row.count()) === 1; }, "the task back in the list", 20000);
    const done = (await op("dayView")).habits.find((h) => h.taskIds.includes("w0"))?.doneToday;
    if (done !== "none") throw new Error(`the row still counts as ${done}`);
    fake.sent.length = 0;
  });
  await check("ticking a habit's task tells the engine, which logs it and closes the task in Todoist; no bridge file", async () => {
    await page.goto(BASE); await page.waitForSelector("#canvas"); await tick(3000);
    const row = page.locator("#list li.task", { hasText: "Morning row" });
    await waitFor(async () => (await row.count()) === 1, "the habit's task in today's list");
    await row.locator("button.check").click(); await tick(1500);
    await waitFor(() => fake.sent.some((c) => c.type === "close" && c.id === "w0"), "the engine closing the task in Todoist");
    const day = await waitFor(async () => { const d = await op("dayView"); return d.ticks.length === 0 ? d : null; }, "the tick no longer waiting");
    const habit = day.habits.find((h) => h.taskIds.includes("w0"));
    if (habit?.doneToday !== "full") throw new Error(`the row is ${habit?.doneToday} in Arete`);
    if (fake.sent.filter((c) => c.type === "close" && c.id === "w0").length !== 1) throw new Error("the task was closed more than once");
    const c = await config();
    if (c.history?.[today]?.habitTicks?.length) throw new Error("the tick was handed over in Praxis's file instead");
    await waitFor(async () => { await tick(5000); return (await row.count()) === 0; }, "the task gone from the list", 20000);
    if (fs.existsSync(path.join(bridgeDir, "praxis-today.json"))) throw new Error("Praxis wrote a bridge file");
  });
  await check("a sick day is Praxis's, and the engine is told: taken and taken back", async () => {
    await page.click("#menu-btn"); await page.click("#away-btn"); await page.click("#sick-btn"); await tick(3000);
    await page.waitForSelector("#sick-chip");
    await waitFor(async () => (await op("dayView")).sick?.on === true, "the engine told of the sick day");
    await page.click("#sick-undo"); await tick(2000);
    await waitFor(async () => (await page.locator("#sick-chip").count()) === 0, "the chip gone after Not sick after all");
    await waitFor(async () => (await op("dayView")).sick?.on === false, "the engine told it was taken back");
    // A tell that didn't arrive is told again: the engine says sick, Praxis's record says not.
    await op("setSickDay", [true]);
    await waitFor(async () => { await tick(61_000); return (await op("dayView")).sick?.on === false; }, "the window telling the engine again", 130_000);
    if ((await config()).history?.[today]?.sick?.on !== false) throw new Error("Praxis followed the engine instead of leading it");
  });
  await check("Progress is its own zoom: it opens on the overview, Planning is Praxis's numbers, each other section is Arete's own screen", async () => {
    // Made-up readings, so the screens have something to draw.
    for (let i = 0; i < 14; i++) {
      const d = new Date(now); d.setDate(d.getDate() - i);
      await op("addWeight", [{ date: ymd(d), kg: 82 - i * 0.05 }]);
      if (i % 2 === 0) await op("addActivity", [{ kind: "lift", date: ymd(d), title: "Strength", durationSec: 3000 }]);
    }
    await page.click('[data-view="progress"]'); await tick(1500);
    await page.waitForSelector('#canvas[data-zoom="progress"] #pv-sections');
    if (await page.locator("#cv-drawer").count()) throw new Error("the numbers drawer opened instead");
    const label = (await page.locator('[data-view="progress"]').textContent())?.trim();
    if (label !== "Progress") throw new Error(`the tab says ${label}`);
    // 6.7 it opens on the overview: a tile per section, weight and training drawn from the engine; a tile opens its section.
    await page.waitForSelector("#pv-main #pv-overview");
    await waitFor(async () => (await page.locator('[data-tile="body"] .pvo-line').count()) === 1, "the weight trend on the overview");
    await waitFor(async () => (await page.locator('[data-tile="training"] .pvo-bar i').count()) >= 7, "the training bars on the overview");
    for (const t of ["habits", "training", "sleep", "body", "food", "reading", "planning"]) if (!(await page.locator(`[data-tile="${t}"]`).count())) throw new Error(`no ${t} tile`);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "combined-progress-overview.png") });
    await page.click('[data-tile="body"] .pvo-open'); await page.waitForSelector("#pv-arete-body");
    await page.click('[data-section="planning"]'); await page.waitForSelector("#pv-main #progress-view #pv-record");
    for (const s of ["habits", "training", "sleep", "body", "food", "reading", "connections"]) {
      await page.click(`[data-section="${s}"]`);
      await waitFor(async () => (await page.locator(`#pv-arete-${s} .page, #pv-arete-${s} .pvs`).count()) > 0, `the ${s} screen`);
      await tick(1200);
      const text = await page.locator(`#pv-arete-${s}`).innerText();
      if (/Arete's engine is off|couldn't read that request|no operation called/i.test(text)) throw new Error(`${s}: ${text.slice(0, 160)}`);
      // Status only when it is news: a section names a service only when its last sync failed, never one that
      // just isn't connected, and Connections in the side list has no row of dots.
      const chips = await page.locator("#pv-main .pva-src").allInnerTexts();
      if (chips.some((c) => !/last sync failed/.test(c))) throw new Error(`${s} shows a chip for a service that isn't failing: ${chips.join(", ")}`);
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `combined-progress-${s}.png`) });
    }
    if (await page.locator("#pv-connections i").count()) throw new Error("Connections in the side list still has a dot per service");
    // Sleep, Body and Reading in Praxis's look: charts first, the goals in their own panel at the foot.
    await page.click('[data-section="body"]'); await page.waitForSelector("#pvs-body #pvs-weight-chart canvas");
    await page.waitForSelector("#pvs-body-goals #pvs-weight-goal");
    await page.click('[data-section="sleep"]'); await page.waitForSelector("#pvs-sleep #pvs-sleep-goals #sleep-goal-minutes select");
    await page.click('[data-section="reading"]'); await page.waitForSelector("#pvs-reading #pvs-reading-plan");
    if (await page.locator("#pv-main .arete-scope .page").count()) throw new Error("Reading still shows Arete's page");
    // Any unread book can be finished from the list: in its round (Deep Work, round 3) or from the search (Earthsea, round 4).
    await page.click('#pvs-reading-plan .round-head:has-text("Deep Work")');
    const deepWork = page.locator("#pvs-reading-plan .round-books li", { hasText: "Deep Work" });
    if (SHOTS) { await deepWork.scrollIntoViewIfNeeded(); await page.screenshot({ path: path.join(SHOTS, "combined-reading-round-open.png") }); }
    await deepWork.getByRole("button", { name: "Finished" }).click();
    await waitFor(async () => /Deep Work[^]*finished/.test(await deepWork.innerText().catch(() => "")), "Deep Work to show as finished in its round");
    await page.fill("#pvs-reading-plan .reading-search", "Earthsea");
    const found = page.locator("#pvs-reading-plan .search-results li", { hasText: "Earthsea" });
    if (SHOTS) { await found.waitFor(); await page.screenshot({ path: path.join(SHOTS, "combined-reading-search.png") }); }
    await found.getByRole("button", { name: "Finished" }).click();
    await waitFor(async () => /Finished [^]*round 4/.test(await found.innerText().catch(() => "")), "Earthsea to show as finished in the search");
    if (/Up next:.*Deep Work/.test(await page.locator("#pvs-reading-plan").innerText())) throw new Error("Up next still names a finished book");
    if (fake.sent.filter((c) => c.type === "close" && ["book7", "book10"].includes(c.id)).length !== 2) throw new Error("the two books weren't each ticked once in Todoist");
    await page.fill("#pvs-reading-plan .reading-search", "");
    await waitFor(async () => (await page.locator("#pvs-reading-stats").innerText()).includes("6 of 12"), "the count of books read to go up by two");
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "combined-reading-finished.png") });
    // 6.4 Food shows the week's meal plan; a meal opens its cooking instructions on focus.
    await page.click('[data-section="food"]');
    await waitFor(async () => (await page.locator("#meal-plan > .plan-days > .plan-day").count()) === 3, "the meal plan's three days ahead");
    // 6.8 Yesterday, from the same grocery week, waits in a fold.
    await page.click("#plan-earlier > summary");
    if (!/Yesterday/.test(await page.locator("#plan-earlier").innerText()) || !/Pepper soup/.test(await page.locator("#plan-earlier").innerText())) throw new Error("yesterday's meals aren't in the fold");
    await page.locator('#meal-plan > .plan-days > .plan-day').first().locator('[data-slot="dinner"] .plan-meal-head').focus();
    await waitFor(async () => /12 minutes/.test(await page.locator("#meal-plan .plan-how").innerText().catch(() => "")), "the trout's cooking instructions");
    // 6.12 It shows the recipe itself, from the cookbook in Todoist: ingredients and steps, bold kept as bold.
    await waitFor(async () => (await page.locator("#meal-plan .plan-how .recipe-steps li").count()) === 2, "the trout's recipe steps in the plan");
    if ((await page.locator("#meal-plan .plan-how .recipe-steps strong").innerText()) !== "Roast the trout") throw new Error("the recipe's bold isn't bold");
    // A dish with no recipe in Praxis yet still links to the cookbook on claude.ai.
    await page.locator('#plan-earlier [data-slot="dinner"] .plan-meal-head').click();
    const recipe = await page.locator("#plan-earlier .plan-how .plan-recipe").getAttribute("href");
    if (!/^https:\/\/claude\.ai\/artifact\/[\w-]+#recipe-pepper-soup$/.test(recipe ?? "")) throw new Error(`the fallback recipe link is ${recipe}`);
    // 6.12 The cookbook is in Food: search it, open a recipe.
    await waitFor(async () => (await page.locator("#cookbook .cookbook-list > li").count()) === 3, "the cookbook's three recipes (the note left out)");
    await page.fill("#cookbook-search", "black beans");
    await waitFor(async () => (await page.locator("#cookbook .cookbook-list > li").count()) === 1, "the search to find only the chili");
    await page.click("#cookbook .cookbook-head");
    await waitFor(async () => /Simmer everything 25 minutes/.test(await page.locator("#cookbook").innerText()), "the chili's steps");
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "combined-food-cookbook.png") });
    if (/Order 2026/.test(await page.locator("#meal-plan").innerText())) throw new Error("the autopilot's order tag shows in the plan");
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "combined-food-plan.png") });
    await page.click('[data-section="connections"]'); await page.waitForSelector("#pv-arete-connections .page");
    if (!(await page.locator("#pv-arete-connections").innerText()).includes("Hevy")) throw new Error("Connections lacks Hevy's key");
    // Sync now runs Arete's syncs from Connections (here Todoist's habits, the one with a key) and says how each went.
    await page.click('[data-section="connections"]'); await page.waitForSelector("#pv-sync-now");
    await page.click("#pv-sync-now");
    await waitFor(async () => (await page.locator("#pv-sync-now").innerText()) === "Sync now" && /Todoist/i.test(await page.locator("#pv-sync").innerText()), "Sync now to finish and show Todoist's sync");
    // One look: Arete's screens are drawn in Praxis's colours, so its button is the colour of Praxis's own.
    const bg = (sel) => page.locator(sel).evaluate((e) => getComputedStyle(e).backgroundColor);
    if ((await bg("#pv-sync-now")) !== (await bg("#add-btn"))) throw new Error(`Sync now is ${await bg("#pv-sync-now")}, + Add is ${await bg("#add-btn")}`);
    // Back to Day: the canvas is as it was.
    await page.click('[data-view="day"]'); await tick(500);
    await page.waitForSelector('#canvas[data-zoom="day"] #list');
  });
  await check("the atlas: a synced row proves its place on the water, with nothing typed, and a closed gate holds the rest", async () => {
    await op("addActivity", [{ kind: "row", date: today, title: "Steady", distanceM: 8000, durationSec: 2400 }]);
    await op("addActivity", [{ kind: "row", date: today, title: "2,000 m", distanceM: 2000, durationSec: 500 }]);
    await page.click('[data-view="atlas"]'); await tick();
    await page.waitForSelector(".atl-art svg .isl-reg");
    const c = await waitFor(async () => { await tick(500); const x = await config(); return x.atlas?.proofs?.some((p) => p.place === "rowing-2-0" && p.from === "rowing") ? x : null; }, "the steady row on the map", 20000);
    // The 2,000 m in 8:20 is a level further on, past a gate that only a finished piece opens.
    if (c.atlas.proofs.some((p) => p.place === "rowing-0-1")) throw new Error("a row cleared a place behind a closed gate");
    if (c.atlas.proofs.some((p) => p.note && !p.from)) throw new Error("a synced workout was kept as a typed note");
    await page.click('[data-view="day"]'); await tick(300);
  });
  await check("one sick day: Arete's Sick today button in Progress takes Praxis's, and Not sick after all takes it back", async () => {
    await page.click('[data-view="progress"]'); await tick(800);
    await page.click('[data-section="habits"]');
    await page.waitForSelector("#pv-arete-habits #sick-day");
    // A form opens over the whole window, and Escape closes it.
    await page.locator("#pv-arete-habits button", { hasText: "+ New habit" }).click(); await tick(300);
    if (!(await page.locator("dialog.modal[open]").evaluate((d) => d.matches(":modal") && getComputedStyle(d).backgroundColor !== "rgba(0, 0, 0, 0)"))) throw new Error("the new habit form isn't a solid dialog over the window");
    await page.keyboard.press("Escape"); await tick(300);
    if (await page.locator("dialog.modal").count()) throw new Error("Escape doesn't close the new habit form");
    await page.click("#pv-arete-habits #sick-day"); await tick(2000);
    await page.waitForSelector("#sick-chip");
    if ((await config()).history?.[today]?.sick?.on !== true) throw new Error("Praxis's day record wasn't marked sick");
    await waitFor(async () => (await op("dayView")).sick?.on === true, "the engine told of the sick day");
    await page.waitForSelector("#pv-arete-habits #sick-day-banner");
    await page.click("#pv-arete-habits #sick-day-undo"); await tick(2000);
    await waitFor(async () => (await page.locator("#sick-chip").count()) === 0, "Praxis's chip gone");
    await waitFor(async () => (await op("dayView")).sick?.on === false, "the engine told it was taken back");
    await page.click('[data-view="day"]'); await tick(300);
  });
  await check("the + box takes a weigh-in, a session and a meal to Arete in plain words; This morning and the week recap show Arete's side", async () => {
    await page.click('[data-view="day"]'); await tick(500);
    const add = async (text, kind) => {
      await page.click("#add-btn"); await page.waitForSelector("#add-panel");
      await page.fill("#add-text", text);
      const reads = await page.getAttribute("#add-reads", "data-kind");
      if (reads !== kind) throw new Error(`“${text}” reads as ${reads}, not ${kind}`);
      if (SHOTS && kind === "meal") await page.screenshot({ path: path.join(SHOTS, "combined-add-box.png") });
      await page.press("#add-text", "Enter"); await tick(800);
    };
    await add("weighed 181.4", "weight");
    await waitFor(async () => (await op("listWeights", [today, today])).some((w) => Math.abs(w.kg - 181.4 * 0.45359237) < 0.01), "the weigh-in in Arete");
    await add("rowed 1h 5m", "session");
    await waitFor(async () => (await op("listActivities", [today, today])).some((a) => a.kind === "row" && a.durationSec === 3900), "the session in Arete");
    await add("breakfast oatmeal with berries", "meal"); await tick(700);
    await waitFor(async () => (await op("listMeals", [today])).some((m) => m.slot === "breakfast" && m.description === "oatmeal with berries"), "the meal in Arete");
    // A weigh-in counts toward the morning trend only before noon, and the typed meal has no calories without Claude, so
    // a meal with its calories makes This morning say something whatever the hour the checks run.
    await op("addMeal", [{ date: today, slot: "lunch", description: "made-up lunch", portion: "normal", kcal: 600 }]);
    await waitFor(async () => { await tick(16_000); return (await page.locator("#cv-morning .rec-stats").count()) > 0; }, "This morning on Day", 40000);
    if (!/trend|kcal|slept/.test(await page.locator("#cv-morning").innerText())) throw new Error("This morning says nothing");
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "combined-this-morning.png") });
    // 6.7 Your day shows the rest of the day: meals eaten and planned, the session logged without a time, the bedtime.
    await waitFor(async () => /oatmeal with berries/.test(await page.locator("#hz-life").innerText().catch(() => "")), "the breakfast on Your day", 40000);
    const life = await page.locator("#hz-life").innerText();
    if (!/made-up lunch/.test(life)) throw new Error("the lunch isn't on Your day");
    if ((await page.locator('#hz-life .life-chip.meal.planned', { hasText: "Lemon trout" }).count()) !== 1) throw new Error("the menu's dinner isn't on Your day as planned");
    if (!/Bed 10:30 PM/.test(life)) throw new Error("tonight's bedtime isn't on Your day");
    if (!/Row · 1h 5m/.test(await page.locator("#tl-allday").innerText())) throw new Error("the row logged without a time isn't beside Your day");
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "combined-your-day.png") });
    await page.click('[data-view="week"]'); await tick(1500);
    // The recap looks back on the week from Friday to Sunday, when Week plans the next one; before that there is none.
    if ([5, 6, 0].includes(now.getDay())) await waitFor(async () => (await page.locator('#lookback [data-recap="sessions"]').count()) > 0, "sessions in the week recap");
    else {
      await page.waitForSelector("#week-view .week-board");
      if (await page.locator("#lookback").count()) throw new Error("the week recap shows before Friday");
    }
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "combined-week-recap.png") });
    await page.click('[data-view="day"]'); await tick(300);
  });
  await check("6.9: the Sky draws your goals beside your projects; a goal's card opens where it is kept in Progress", async () => {
    const by = new Date(now); by.setDate(by.getDate() + 60);
    await op("updateSettings", [{ weightGoal: { targetKg: 78, by: ymd(by) } }]);
    await page.click('[data-view="areas"]'); await tick(1500);
    await page.waitForSelector('#canvas[data-zoom="sky"]');
    await waitFor(async () => { await tick(1000); return (await page.locator('[id="cvc-weight"]').count()) > 0; }, "the weight goal in the Sky", 30000);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "combined-sky-goals.png") });
    if (!(await page.locator(".cvs-region", { hasText: "Body and mind" }).count())) throw new Error("no region for the goals");
    await page.locator('[id="cvc-weight"] .cvs-hit').click({ force: true }); await tick(400);
    await page.waitForSelector('#sky-card[data-goal="weight"]');
    if (!/Goal: \d+ lb/.test(await page.locator("#sky-card").innerText())) throw new Error("the card lacks the goal's steps");
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "combined-sky-goal-card.png") });
    await page.click("#sky-goal-open"); await tick(1500);
    await page.waitForSelector('#canvas[data-zoom="progress"] #pv-main[data-section="body"]');
    await page.click('[data-view="day"]'); await tick(300);
  });
  await check("6.14: with a weight goal, Food shows today against a calorie and protein target, and says where they come from", async () => {
    await page.click('[data-view="progress"]'); await tick(1000);
    await waitFor(async () => / of [\d,]+ kcal today/.test(await page.locator('[data-tile="food"]').innerText().catch(() => "")), "the target on the Food tile");
    await page.click('[data-section="food"]');
    await waitFor(async () => / of [\d,]+ g/.test(await page.locator("#pvs-food-stats").innerText().catch(() => "")), "the protein target in Food");
    const why = await page.locator("#pvs-food-targets").innerText();
    if (!/^Losing [\d.]+ lb a week to [\d.]+ lb: /.test(why)) throw new Error(`the targets line says: ${why}`);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "combined-food-targets.png") });
    await page.click('[data-view="day"]'); await tick(300);
  });
  await check("6.15: in the evening a quiet note covers the body: food against its target, when to be asleep, tomorrow's training", async () => {
    const c = await config();
    await fetch(`${BASE}/api/config`, { method: "POST", headers: H, body: JSON.stringify({ ...c, planner: { ...(c.planner || {}), shutdownAt: "00:00" } }) });
    await page.reload(); await tick(3000);
    await page.click('[data-view="day"]'); await tick(500);
    await page.waitForSelector(".cv-left #sd-tonight #sd-bed", { timeout: 15000 });
    if (await page.locator(".ritual-panel").count()) throw new Error("the evening opened a routine");
    const text = await page.locator("#sd-tonight").innerText();
    if (!/Asleep by \d+(:\d\d)? (AM|PM)|past \d+(:\d\d)? (AM|PM)/.test(text)) throw new Error(`no bedtime line: ${text}`);
    if (!/target/.test(await page.locator("#sd-food").innerText())) throw new Error("the food line doesn't use the target");
    if (SHOTS) await page.locator("#sd-tonight").screenshot({ path: path.join(SHOTS, "combined-tonight.png") });
    await fetch(`${BASE}/api/config`, { method: "POST", headers: H, body: JSON.stringify(c) });
  });
    await check("no errors in the page", async () => { if (pageErrors.length) throw new Error(pageErrors.slice(0, 3).join(" | ")); });
  await check("no errors were recorded in errors.log", async () => {
    const d = await (await fetch(`${BASE}/api/diagnostics`, { headers: H })).json();
    if (d.errors?.count) throw new Error(d.errors.last.slice(-3).join(" | "));
  });
} catch (e) {
  results.push([false, "setup", e.message]); console.log(`  ✗ setup: ${e.message}`);
} finally {
  await browser?.close().catch(() => undefined);
  app.kill(); fake.server.close();
}
const failed = results.filter((r) => !r[0]);
console.log(failed.length ? `\n${failed.length} of ${results.length} checks failed.` : `\nAll ${results.length} combined checks passed.`);
if (failed.length && appLog) console.log("\nApp output:\n" + appLog.slice(-3000));
process.exit(failed.length ? 1 : 0);
