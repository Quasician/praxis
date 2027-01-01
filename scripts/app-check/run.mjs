// Release checks: starts the built app against a stand-in Todoist, opens it in a real browser, and clicks through the
// main screens and rituals the way you would. Every release waits for these to pass (.github/workflows).
//
//   npm run build && npm run check:app
//
// Set PRAXIS_CHECK_CHANNEL=chrome to use an installed Chrome instead of Playwright's own Chromium,
// PRAXIS_CHECK_SHOTS=folder to keep a screenshot of each step, and PRAXIS_CHECK_SIZE=1440x900 to run the steps after the laptop check at another window size.
process.env.TZ = "America/Los_Angeles";
import { chromium } from "playwright";
import { spawn } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { startFakeTodoist } from "./fake-todoist.mjs";

const PKG = JSON.parse(fs.readFileSync("package.json", "utf8"));
const FAKE_PORT = Number(process.env.PRAXIS_CHECK_FAKE_PORT) || 4998;
const APP_PORT = Number(process.env.PRAXIS_CHECK_PORT) || 4597;
const BASE = `http://localhost:${APP_PORT}`;
const SHOTS = process.env.PRAXIS_CHECK_SHOTS || "";
const [sizeW, sizeH] = (process.env.PRAXIS_CHECK_SIZE || "").split("x").map(Number);
const SIZE = sizeW >= 800 && sizeH >= 600 ? { width: sizeW, height: sizeH } : { width: 1920, height: 1000 };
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

const fake = startFakeTodoist(FAKE_PORT, now);
const app = spawn(process.execPath, ["dist/server/standalone.cjs"], {
  env: { ...process.env, PORT: String(APP_PORT), PRAXIS_DATA_DIR: dataDir, TODOIST_TOKEN: "check", TODOIST_BASE: `http://127.0.0.1:${FAKE_PORT}`, ANTHROPIC_BASE: `http://127.0.0.1:${FAKE_PORT}`,
    // Praxis on its own: Arete's engine is checked in combined.mjs.
    PRAXIS_COMBINED: "off" },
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
const tick = async (ms = 1500) => { await page.clock.runFor(ms); await page.waitForTimeout(250); };

try {
  await waitFor(async () => (await fetch(`${BASE}/api/status`, { headers: { "X-Planner": "1" } })).ok, "the app's server");
  browser = await chromium.launch({ ...(process.env.PRAXIS_CHECK_CHANNEL ? { channel: process.env.PRAXIS_CHECK_CHANNEL } : {}), args: ["--no-sandbox"] });
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1000 }, timezoneId: "America/Los_Angeles", colorScheme: "light" });
  page = await ctx.newPage();
  page.on("pageerror", (e) => pageErrors.push(e.message));
  // Anything the Content Security Policy blocks shows up in the console, not as a page error.
  page.on("console", (m) => { if (m.type() === "error" && /Content Security Policy/i.test(m.text())) pageErrors.push(`CSP: ${m.text().slice(0, 200)}`); });
  await page.clock.install({ time: now });
  page.setDefaultTimeout(10000);
  console.log(`Praxis ${PKG.version}: release checks`);

  await check("settings from before 4.3 are upgraded (versioned, the old layout switches gone)", async () => {
    const c = await config();
    if (!(c.configVersion >= 3)) throw new Error(`configVersion is ${c.configVersion}`);
    if (c.ui && ("canvas" in c.ui || "dayLayout" in c.ui)) throw new Error("the old layout switches are still in the settings");
    if (Object.keys(c.history || {}).length !== 10) throw new Error("history was not kept");
  });
  await check("the day opens on the canvas with today's tasks", async () => {
    await page.goto(BASE); await page.waitForSelector("#canvas"); await tick(3000);
    await waitFor(async () => (await page.locator("#list li.task").count()) >= 4, "four tasks in the list");
    // Status only when it is news: no version pill beside the day, and nothing about syncing while it works
    // (the version is in the ⋯ menu).
    if (await page.locator("#version-tag").count()) throw new Error("the version pill is back beside the day's name");
    if (await page.locator("#sync-status").count()) throw new Error(`the top bar says "${await page.locator("#sync-status").innerText()}" while syncing works`);
    await page.click("#menu-btn");
    if (!/Praxis\s+\d+\.\d+\.\d+/.test(await page.locator("#menu-version").innerText())) throw new Error("the ⋯ menu doesn't say the version");
    await page.keyboard.press("Escape"); await page.mouse.click(700, 500); await tick(300);
  });
  await check("on a 13-inch laptop (1440 by 900) today's tasks show and the record folds to a chip", async () => {
    await page.setViewportSize({ width: 1440, height: 900 }); await tick(800);
    try {
      const seen = await page.evaluate(() => {
        const list = document.querySelector("#list")?.getBoundingClientRect();
        return list ? [...document.querySelectorAll("#list li.task")].filter((e) => { const r = e.getBoundingClientRect(); return r.top >= list.top - 1 && r.bottom <= Math.min(innerHeight, list.bottom) + 1; }).length : 0;
      });
      if (seen < 4) throw new Error(`only ${seen} of today's tasks are in view`);
      if (await page.locator("#cv-record").count()) throw new Error("the record panel is still open beside the sky");
      await page.click("#cv-record-chip"); await page.locator("#cv-record-pop #cv-record").waitFor();
      await page.keyboard.press("Escape"); await tick(300);
      if (await page.locator("#cv-record-pop").count()) throw new Error("Escape didn't fold the record again");
    } finally { await page.setViewportSize({ width: 1920, height: 1000 }); await tick(800); }
    await page.locator("#cv-record").waitFor();
  });
  // The rest runs at the size asked for (PRAXIS_CHECK_SIZE), for screenshots at a second size.
  if (SIZE.width !== 1920 || SIZE.height !== 1000) { await page.setViewportSize(SIZE); await tick(800); }
  await check("a block that ended asks how it went; Done ticks it off and keeps the real length", async () => {
    const card = page.locator('#check-in [data-block="e0"]', { hasText: "Morning pages" });
    await card.waitFor();
    await card.locator(".ci-done").click(); await tick(1500);
    await card.locator('[data-min="45"]').click(); await tick(1500);
    await waitFor(() => fake.sent.some((c) => c.type === "close" && c.id === "e0"), "the block ticked off in Todoist");
    const c = await waitFor(async () => { const x = await config(); return x.history?.[today]?.actual?.e0?.min === 45 ? x : null; }, "the answer saved");
    if (c.history[today].actual.e0.o !== "done") throw new Error(`saved as ${c.history[today].actual.e0.o}`);
    const s = (c.samples || []).at(-1);
    if (!s || s.est !== 30 || s.actual !== 45) throw new Error(`no sample for the real length: ${JSON.stringify(s)}`);
    if (await page.locator('#check-in [data-block="e0"]').count()) throw new Error("the check-in still asks about the answered block");
  });
  await check("a task ticked off in Todoist (on your phone) shows as done within a minute", async () => {
    await waitFor(async () => (await page.locator("#list li.task", { hasText: "Order the groceries" }).count()) === 1, "the repeating task in today's list");
    fake.completeOutside("r0");
    await tick(31_000);   // one look at Todoist's activity log
    await waitFor(async () => (await page.locator("#list li.task", { hasText: "Order the groceries" }).count()) === 0, "the task gone from the open list");
    await waitFor(async () => (await page.locator("#done-today li", { hasText: "Order the groceries" }).count()) === 1, "the task under Done today");
  });
  await check("the command bar moves, skips and undoes; the day shows done blocks, ghosts and skips", async () => {
    await page.click('[data-view="day"]'); await tick(800);
    // The block that ended at 9 was answered "done" above: it stays on the day, ticked.
    await waitFor(async () => (await page.locator('#timeline .done-block[data-id="e0"]').count()) === 1, "the finished block kept on the day");
    const cmd = async (text) => {
      await page.keyboard.press("Control+k"); await page.waitForSelector("#cmd-input");
      await page.fill("#cmd-input", text); await page.press("#cmd-input", "Enter"); await tick(1500);
      return page.locator("#cmd-result").textContent();
    };
    // Stand-up notes started at 9:45; pushing it now (after its start) leaves a ghost where it was.
    const said = await cmd("push stand-up 30 min");
    if (!/Moved .*Stand-up notes.* 10:15/.test(said)) throw new Error(`the command bar said: ${said}`);
    const id = (await fake.tasks()).find((t) => t.content === "Stand-up notes").id;
    await waitFor(() => fake.sent.some((c) => c.type === "item_update" && c.args?.id === id && c.args?.due?.date?.includes("T10:15")), "the move sent to Todoist");
    await page.click("#cmd-undo"); await tick(1500);
    await waitFor(() => fake.sent.filter((c) => c.type === "item_update" && c.args?.id === id && c.args?.due).at(-1)?.args?.due?.date?.includes("T09:45"), "the undo sent to Todoist");
    await page.keyboard.press("Escape"); await tick(300);
    await cmd("push stand-up 30 min"); await page.keyboard.press("Escape");
    await waitFor(async () => { await tick(1000); return (await page.locator(`#timeline .ghost-block[data-id="${id}"]`).count()) === 1; }, "a ghost where the moved block was", 20000);
    if (!(await page.locator(`#timeline .ghost-block[data-id="${id}"]`).textContent()).includes("Moved to 10:15")) throw new Error("the ghost doesn't say where the block went");
    // Skipping with a reason: kept in the record, and the block says so.
    const said2 = await cmd("skip call the bank, no time today");
    if (!said2.includes("Skipped")) throw new Error(`the command bar said: ${said2}`);
    await page.keyboard.press("Escape");
    const bank = (await fake.tasks()).find((t) => t.content === "Call the bank").id;
    const c = await waitFor(async () => { const x = await config(); return x.history?.[today]?.actual?.[bank]?.o === "skipped" ? x : null; }, "the skip saved");
    if (c.history[today].actual[bank].why !== "no time today") throw new Error(`the reason wasn't kept: ${c.history[today].actual[bank].why}`);
    await waitFor(async () => (await page.locator(`#timeline .tl-block.mark-skipped[data-id="${bank}"]`).count()) === 1, "the skipped block marked on the day");
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "day-as-it-happened.png") });
  });
  await check("a click on a task edits it where it is; a right-click moves it; Praxis's own labels stay out of the list", async () => {
    await page.click('[data-view="day"]'); await tick(500);
    const id = (await fake.tasks()).find((t) => t.content === "Write the report").id;
    if (/@ctx-|@habit/.test(await page.locator(".cv-left .list").innerText())) throw new Error("the list shows Praxis's own labels");
    await page.click(`.cv-left .task[data-id="${id}"] .content`);
    await page.waitForSelector("#task-editor #te-name");
    if (await page.locator("#te-save").isEnabled()) throw new Error("Save is on before anything changed");
    await page.fill("#te-notes", "outline first");
    await page.click('#task-editor .te-chip.prio.p4');
    await page.click('#task-editor .te-chip:text-is("1½h")');
    if (SHOTS) { await tick(300); await page.screenshot({ path: path.join(SHOTS, "task-editor.png") }); }
    await page.click("#te-save");
    const sent = await waitFor(() => fake.sent.find((c) => c.type === "item_update" && c.args?.id === id && c.args?.priority === 4), "the edit sent to Todoist");
    if (sent.args.description !== "outline first" || sent.args.duration?.amount !== 90 || "content" in sent.args || "due" in sent.args) throw new Error(`the edit sent more or less than changed: ${JSON.stringify(sent.args)}`);
    await page.click("#toast button"); // Undo
    await waitFor(() => fake.sent.some((c) => c.type === "item_update" && c.args?.id === id && c.args?.priority === 1 && c.args?.description === ""), "the undo sent to Todoist");
    await tick(1500);
    // Right-click: the quick menu moves it to tomorrow (and Undo brings it back).
    await page.click(`.cv-left .task[data-id="${id}"] .content`, { button: "right" });
    await page.waitForSelector("#task-menu #tm-tomorrow");
    if (SHOTS) { await tick(300); await page.screenshot({ path: path.join(SHOTS, "task-menu.png") }); }
    await page.click("#tm-tomorrow");
    const tomorrow = ymd(new Date(now.getTime() + 86_400_000));
    await waitFor(() => fake.sent.some((c) => c.type === "item_update" && c.args?.id === id && c.args?.due?.date?.startsWith(tomorrow)), "the move to tomorrow sent");
    await page.click("#toast button");
    await waitFor(() => fake.sent.filter((c) => c.type === "item_update" && c.args?.id === id && c.args?.due).at(-1)?.args?.due?.date?.startsWith(today), "the move undone");
    await tick(1500);
    // Moved again, and then moved somewhere else on the phone: Undo leaves it where you put it and says so.
    const was = fake.tasks().find((t) => t.id === id).due.date, phone = ymd(new Date(now.getTime() + 5 * 86_400_000));
    await page.click(`.cv-left .task[data-id="${id}"] .content`, { button: "right" });
    await page.click("#task-menu #tm-tomorrow");
    await waitFor(() => fake.tasks().find((t) => t.id === id).due.date.startsWith(tomorrow), "the second move sent");
    await page.waitForSelector("#toast button"); await tick(500);
    fake.moveOutside(id, phone);
    await page.click("#toast button");
    await page.waitForSelector("#toast:has-text('has changed since')");
    if (fake.tasks().find((t) => t.id === id).due.date !== phone) throw new Error("the undo overwrote a change made on the phone");
    fake.moveOutside(id, was); await tick(500);
  });
  await check("finishing a task has Undo; what's done while Todoist is away waits, survives a reload, and is sent once it's back", async () => {
    const id = "u0";
    fake.addTask({ id, content: "Water the plants", due: { date: `${today}T19:00:00` }, duration: { amount: 15, unit: "minute" }, child_order: 30 });
    await page.click("#refresh-btn");
    const row = page.locator(`.cv-left .task[data-id="${id}"]`), open = () => fake.tasks().some((t) => t.id === id);
    const done = async () => { await row.locator(".content").click({ button: "right" }); await page.click("#task-menu #tm-done"); };
    await row.waitFor();
    await done();
    await waitFor(() => !open(), "the task finished in Todoist");
    await page.locator("#toast button", { hasText: "Undo" }).click();
    await waitFor(open, "the task open again in Todoist");
    await row.waitFor();
    await tick(5000);   // the re-read after an undo
    fake.setDown(true);
    try {
      await done();
      await page.locator("#pending-chip", { hasText: "1 change waiting" }).waitFor({ timeout: 15_000 });
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "waiting-for-todoist.png") });
    } finally { fake.setDown(false); }
    if (!open()) throw new Error("the stand-in took a change while it was down");
    await page.reload();
    await page.click("#pending-chip");
    await waitFor(() => !open(), "the waiting change sent");
    await page.locator("#pending-chip").waitFor({ state: "detached" });
    if (!(await page.locator("#toast").innerText()).includes("Todoist is back")) throw new Error("nothing said the waiting change was sent");
  });
  await check("recent changes lists what was done, and takes one back long after its note is gone", async () => {
    const id = "u1";
    fake.addTask({ id, content: "Book the dentist", due: { date: today }, child_order: 31 });
    await page.click("#refresh-btn");
    const row = page.locator(`.cv-left .task[data-id="${id}"]`), due = () => fake.tasks().find((t) => t.id === id)?.due?.date;
    await row.waitFor();
    await row.locator(".content").click({ button: "right" }); await page.click("#task-menu #tm-tomorrow");
    await waitFor(() => due() !== today, "the task moved in Todoist");
    await tick(15_000);
    await page.click("#menu-btn"); await page.click("#recent-btn");
    const line = page.locator("#recent-dialog li", { hasText: "Book the dentist" });
    await line.waitFor();
    if (!/Moved to tomorrow/.test(await line.innerText())) throw new Error(`the list says: ${await line.innerText()}`);
    if (!(await page.locator("#recent-dialog li", { hasText: "Water the plants" }).count())) throw new Error("the finished task isn't listed");
    if (SHOTS) for (const [w, h] of [[1440, 900], [1920, 1000]]) { await page.setViewportSize({ width: w, height: h }); await page.screenshot({ path: path.join(SHOTS, `recent-changes-${w}.png`) }); }
    await line.getByRole("button", { name: "Undo" }).click();
    await waitFor(() => due() === today, "the task back on today in Todoist");
    await line.getByText("Undone").waitFor();
    await page.click("#recent-dialog .dialog-actions .primary"); await tick(1000);
    await row.waitFor();
  });
  await check("one thing asks at a time; after an update, a short what's-new card", async () => {
    const cfg = await config();
    await fetch(`${BASE}/api/config`, { method: "POST", headers: { "Content-Type": "application/json", "X-Planner": "1" }, body: JSON.stringify({ ...cfg, lastSeenVersion: "4.6.0" }) });
    await page.reload(); await tick(3000);
    await page.click('[data-view="day"]'); await tick(800);
    const asks = async () => ({ ci: await page.locator(".cv-left #check-in").count(), wn: await page.locator(".cv-left #whats-new").count(),
      ol: await page.locator(".cv-left #overload").count(), st: await page.locator(".cv-left #stale").count(), dc: await page.locator(".cv-left #decide-card").count() });
    const any = (x) => x.ci + x.wn + x.ol + x.st + x.dc;
    let a = await waitFor(async () => { const x = await asks(); return any(x) ? x : null; }, "an ask in the Today pane");
    if (any(a) > 1) throw new Error("two asks at once");
    let noted = false, sawOverload = false;
    while (a.ci || a.ol || a.st || a.dc) {   // answer what's waiting, and the next one takes its turn
      // Tasks to decide on wait in the list (they're answered in their own panel): skip ahead to what's new.
      if (a.dc) { await page.click('.cv-left #ny-list [data-ask="whats-new"]'); await tick(500); a = await asks(); continue; }
      // The day over its limit, and stale tasks, take their turns in the same spot.
      // Praxis spread it by itself: OK the note; leftovers with no room this week stay on today.
      if (a.ol) {
        sawOverload = true;
        if (SHOTS) await page.locator(".cv-left #overload").screenshot({ path: path.join(SHOTS, "spread-card.png") });
        if (await page.locator(".cv-left #ol-ok").count()) await page.click(".cv-left #ol-ok");
        else if (await page.locator(".cv-left #ol-all-today").count()) await page.click(".cv-left #ol-all-today");
        else await page.locator(".cv-left #ol-left .ol-today").first().click();
        await tick(1000); a = await waitFor(async () => { const x = await asks(); return any(x) ? x : null; }, "the next ask"); continue;
      }
      if (a.st) { await page.click(".cv-left #stale-today"); await tick(1000); a = await waitFor(async () => { const x = await asks(); return any(x) ? x : null; }, "the next ask"); continue; }
      // 6.15 one list for what needs you: the rest wait in a row above, in plain words, and any of them opens on a click.
      const items = await page.$$eval(".cv-left #needs-you #ny-list .ny-item", (els) => els.map((e) => ({ ask: e.dataset.ask, text: e.textContent })));
      if (items.length < 2) throw new Error("the list doesn't show what else is waiting");
      if (items.some((i) => /block|commit|ritual|triage|stale|overload/i.test(i.text))) throw new Error(`jargon in the list: ${items.map((i) => i.text).join(" · ")}`);
      if (SHOTS) await page.locator(".cv-left #needs-you").screenshot({ path: path.join(SHOTS, "needs-you.png") });
      // It keeps clear of the panel's edges, as the tabs under it do.
      const room = await page.evaluate(() => { const [p, n] = [".cv-left .tasks-pane", ".cv-left #needs-you"].map((s) => document.querySelector(s).getBoundingClientRect()); return Math.min(n.left - p.left, p.right - n.right); });
      if (room < 10) throw new Error(`what needs you sits ${room}px from the panel's edge`);
      const other = items.find((i) => i.ask !== "check-in");
      await page.click(`.cv-left #ny-list [data-ask="${other.ask}"]`); await tick(500);
      if ((await page.locator(".cv-left #needs-you").getAttribute("data-open")) !== other.ask) throw new Error("clicking another item doesn't open it");
      await page.click('.cv-left #ny-list [data-ask="check-in"]'); await tick(500);
      // "Didn't happen" asks for the first step for next time; the first one gets a note, the rest go without.
      while (await page.locator(".cv-left #check-in .ci-skipped").count()) {
        await page.locator(".cv-left #check-in .ci-skipped").first().click(); await tick(800);
        if (!noted) { await page.locator(".cv-left #check-in .ci-note-input").first().fill("Start with the bank's phone number"); noted = true; }
        await page.locator(".cv-left #check-in .ci-note-save").first().click(); await tick(800);
      }
      a = await waitFor(async () => { const x = await asks(); return any(x) ? x : null; }, "the next ask");
    }
    if (sawOverload && (await config()).history?.[today]?.overload !== "auto") throw new Error("the overloaded day wasn't spread by itself");
    if (noted && !Object.values((await config()).resume || {}).some((n) => n.text === "Start with the bank's phone number")) throw new Error("the where-I-left-off note wasn't kept");
    const text = await page.locator(".cv-left #whats-new").textContent();
    // The card shows the newest notes (at most three versions' worth): it must lead with the newest one in src/data/news.ts.
    const newest = /title: "([^"]+)"/.exec(fs.readFileSync(path.join(process.cwd(), "src", "data", "news.ts"), "utf8"))?.[1];
    if (!newest || !text.includes(newest)) throw new Error(`what's new doesn't show "${newest}": ${text.slice(0, 200)}`);
    if (await page.locator("#whats-new a[href*='github']").count()) throw new Error("what's new should be a card, not a link out");
    await page.click(".cv-left #wn-ok"); await tick(1000);
    if ((await config()).lastSeenVersion !== PKG.version) throw new Error("what's new didn't remember it was seen");
  });
  await check("one settings page with search", async () => {
    await page.click("#menu-btn"); await page.click("#settings-btn"); await tick(500);
    for (const k of ["status", "look", "planner", "reminders", "app"]) if (!(await page.locator(`.settings-nav [data-section="${k}"]`).count())) throw new Error(`no ${k} section`);
    // The connections panel says Todoist is working.
    await page.click('.settings-nav [data-section="status"]'); await tick(300);
    if ((await page.locator('#connections [data-conn="todoist"]').getAttribute("data-state")) !== "ok") throw new Error("the connections panel doesn't show Todoist as working");
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "connections.png") });
    await page.fill("#settings-search", "lock"); await tick(300);
    const shown = await page.$$eval(".settings-nav [data-section]", (els) => els.map((e) => e.dataset.section));
    if (shown.join() !== "reminders") throw new Error(`searching "lock" shows: ${shown.join()}`);
    await page.waitForSelector(".settings-body #fl-lock");
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "settings.png") });
    // A page shows its essentials; the rest is folded away until searched for or opened.
    await page.fill("#settings-search", ""); await tick(200);
    await page.click('.settings-nav [data-section="planner"]'); await tick(300);
    if (await page.locator("#ps-more-contexts[open]").count()) throw new Error("the planner's contexts aren't folded away");
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "settings-planner.png") });
    if (await page.locator('#ps-more-contexts input[name="seam"]').isVisible()) throw new Error("a folded option shows");
    await page.fill("#settings-search", "spotify"); await tick(300);
    if (!(await page.locator('#ps-more-contexts input[name="seam"]').isVisible())) throw new Error("searching doesn't open the folds");
    // Time windows, drafted from the stand-in's tasks ("Call the bank" lands under Money & admin).
    await page.fill("#settings-search", ""); await tick(200);
    await page.click('.settings-nav [data-section="planner"]'); await tick(500);
    await page.click("#ps-more-windows > summary"); await page.waitForSelector("#ps-windows #ps-drafts li");
    const drafted = await page.$$eval("#ps-drafts li", (els) => els.map((e) => e.dataset.id));
    if (!drafted.length || drafted.some((id) => !/^[a-z-]+$/.test(id))) throw new Error(`time window drafts: ${drafted.join()}`);
    await page.locator("#ps-windows").scrollIntoViewIfNeeded();
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "time-windows.png") });
    await page.click("#ps-windows-use"); await tick(300);
    if ((await page.locator("#ps-window-rows .ps-window-row[data-id]").count()) !== drafted.length) throw new Error("using the drafts didn't make a row each");
    // Notes in Obsidian finds the hobby notes in a vault.
    const vaultDir = fs.mkdtempSync(path.join(os.tmpdir(), "praxis-vault-"));
    fs.mkdirSync(path.join(vaultDir, ".obsidian")); fs.mkdirSync(path.join(vaultDir, "Piano")); fs.mkdirSync(path.join(vaultDir, "Inbox"));
    fs.writeFileSync(path.join(vaultDir, "Piano", "Piano.md"), "# Piano\n\n## Practice log\n");
    fs.writeFileSync(path.join(vaultDir, "Inbox", "Inbox.md"), "# Inbox\n");
    await page.click("#ps-more-vault > summary"); await page.fill("#ps-vault-path", vaultDir); await page.click("#ps-vault-find");
    await page.waitForSelector('#ps-vault-notes [data-note="Piano/Piano.md"]');
    if (await page.locator('#ps-vault-notes [data-note="Inbox/Inbox.md"]').count()) throw new Error("the inbox counted as a hobby note");
    if (SHOTS) { await page.locator("#ps-vault").scrollIntoViewIfNeeded(); await page.screenshot({ path: path.join(SHOTS, "vault.png") }); }
    await page.click("#settings-close"); await tick(300);
    // The old dialogs open their section of the settings.
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("praxis:wallpaper"))); await tick(500);
    await page.waitForSelector('.settings-body[data-section="look"] #set-wallpaper[open] #wallpaper-form');
    await page.click("#settings-close"); await tick(300);
  });
  await check("notes: \"note: …\" lands in the vault's Inbox; a hobby's next thing to try is found and shown at the gate (5.11)", async () => {
    const v = fs.mkdtempSync(path.join(os.tmpdir(), "praxis-vault-"));
    fs.mkdirSync(path.join(v, ".obsidian")); fs.mkdirSync(path.join(v, "Piano"));
    fs.writeFileSync(path.join(v, "Piano", "Piano.md"), "# Piano\n\n## What to try\n- [ ] Hands separately at 60 bpm\n\n## Practice log\n");
    const H = { "Content-Type": "application/json", "X-Planner": "1" };
    await fetch(`${BASE}/api/config`, { method: "POST", headers: H, body: JSON.stringify({ ...(await config()), vault: { path: v, notes: [{ note: "Piano/Piano.md", match: "piano" }] } }) });
    await page.reload(); await tick(3000);
    await page.keyboard.press("Control+k"); await page.waitForSelector("#cmd-input");
    await page.fill("#cmd-input", "note: Try the slow metronome trick"); await page.press("#cmd-input", "Enter"); await tick(1500);
    const said = await page.locator("#cmd-result").textContent();
    await page.keyboard.press("Escape");
    if (!said.includes("Saved to your notes")) throw new Error(`the command bar said: ${said}`);
    if (!fs.readFileSync(path.join(v, "Inbox", "Try the slow metronome trick.md"), "utf8").includes("# Try the slow metronome trick")) throw new Error("the note isn't in the vault's Inbox");
    const t = await (await fetch(`${BASE}/api/vault/tries`, { headers: H })).json();
    if (t.tries?.["Piano/Piano.md"]?.[0]?.text !== "Hands separately at 60 bpm") throw new Error(`what to try: ${JSON.stringify(t)}`);
    const r = await (await fetch(`${BASE}/api/vault/tick`, { method: "POST", headers: H, body: JSON.stringify(t.tries["Piano/Piano.md"][0]) })).json();
    if (!r.ticked || !fs.readFileSync(path.join(v, "Piano", "Piano.md"), "utf8").includes("- [x] Hands separately at 60 bpm")) throw new Error("ticking it off didn't reach the note");
    // The gate shows it under where you left off.
    const g = await ctx.newPage();
    await g.clock.install({ time: new Date(+now + 3 * 3600e3) });
    const start = +now + 3 * 3600e3, job = { key: "start:p", taskId: "t0", title: "Piano practice", start, end: start + 1800e3, main: true, note: "Left hand, bars 9-16", tryItem: "Hands separately at 60 bpm", opens: "your Piano note", notes: true };
    await g.goto(`${BASE}/?gate=${encodeURIComponent(JSON.stringify(job))}&theme=dark`); await g.clock.runFor(500);
    if (!(await g.locator("#gate-try").textContent()).includes("Hands separately at 60 bpm")) throw new Error("the gate doesn't show what to try");
    if (SHOTS) await g.screenshot({ path: path.join(SHOTS, "gate-try.png") });
    await g.close();
    // Back to no vault, so the later checks run as before.
    const { vault: _v, ...rest } = await config();
    await fetch(`${BASE}/api/config`, { method: "POST", headers: H, body: JSON.stringify(rest) });
    await page.reload(); await tick(3000);
  });
  await check("the block gate asks start, move or skip; the lock card makes unlocking slow", async () => {
    const g = await ctx.newPage();
    await g.clock.install({ time: new Date(+now + 3 * 3600e3) });   // 1 PM
    g.on("pageerror", (e) => pageErrors.push(`gate: ${e.message}`));
    await g.setViewportSize({ width: 1600, height: 900 });
    const posts = [];
    await g.route("**/api/desktop/**", async (r) => { posts.push({ url: new URL(r.request().url()).pathname, body: JSON.parse(r.request().postData() || "{}") }); await r.fulfill({ status: 200, contentType: "application/json", body: "{\"ok\":true}" }); });
    const start = +now + 3 * 3600e3, job = { key: "start:x", taskId: "t0", title: "Write the report", start, end: start + 3600e3, main: true };
    await g.goto(`${BASE}/?gate=${encodeURIComponent(JSON.stringify(job))}&theme=dark`); await g.clock.runFor(500);
    if (!(await g.locator("#gate-title").textContent()).includes("Write the report")) throw new Error("the gate doesn't name the block");
    for (const id of ["#gate-start", "#gate-move", "#gate-skip"]) await g.locator(id).waitFor();
    if (SHOTS) await g.screenshot({ path: path.join(SHOTS, "gate.png") });
    await g.click("#gate-skip");
    if (!(await g.locator("#gate-skip-go").isDisabled())) throw new Error("skipping needs a reason");
    await g.fill("#gate-why", "the call ran over"); await g.click("#gate-skip-go"); await g.clock.runFor(300);
    await waitFor(() => posts.some((p) => p.url === "/api/desktop/gate" && p.body.action === "skip" && p.body.reason === "the call ran over"), "the skip sent with its reason");
    await g.goto(`${BASE}/?gate=${encodeURIComponent(JSON.stringify(job))}&theme=dark`); await g.clock.runFor(500);
    await g.click("#gate-move"); await g.click("[data-at]");
    await waitFor(() => posts.some((p) => p.body.action === "move" && p.body.at === 13 * 60 + 15), "the move sent with a new time");
    // A light block says nothing gets locked and has no switch; a deep one has "Needs the browser", sent with Start.
    await g.goto(`${BASE}/?gate=${encodeURIComponent(JSON.stringify(job))}&theme=dark`); await g.clock.runFor(500);
    if (await g.locator("#gate-free").count()) throw new Error("a light block shouldn't offer the browser switch");
    if (!(await g.locator("#gate-note").textContent()).includes("nothing gets locked")) throw new Error("a light block should say nothing gets locked");
    await g.goto(`${BASE}/?gate=${encodeURIComponent(JSON.stringify({ ...job, deep: true }))}&theme=dark`); await g.clock.runFor(500);
    await g.check("#gate-free"); await g.click("#gate-start");
    await waitFor(() => posts.some((p) => p.url === "/api/desktop/gate" && p.body.action === "start" && p.body.free === true), "the start sent without the lock");
    // The on-ramp: where you left off, the first step, and what opens on Start (a block with a link starts unlocked).
    const ramp = { ...job, deep: true, ctx: "Money", note: "Row 14 of the sheet", tiny: "Open the sheet", opens: "docs.google.com", music: true };
    await g.goto(`${BASE}/?gate=${encodeURIComponent(JSON.stringify(ramp))}&theme=dark`); await g.clock.runFor(500);
    if (!(await g.locator("#gate-resume").textContent()).includes("Row 14")) throw new Error("the start card doesn't show where you left off");
    if (!(await g.locator("#gate-tiny").textContent()).includes("Open the sheet")) throw new Error("the start card doesn't show the first step");
    if (!(await g.locator("#gate-free").isChecked())) throw new Error("a block that opens a link should start unlocked");
    if (!(await g.locator("#gate-open-label").textContent()).includes("docs.google.com and your playlist")) throw new Error("the start card doesn't say what opens");
    if (SHOTS) await g.screenshot({ path: path.join(SHOTS, "gate-onramp.png") });
    const n0 = posts.length; await g.click("#gate-start");
    await waitFor(() => posts.slice(n0).some((p) => p.body.action === "start" && p.body.open === true && p.body.music === true && p.body.free === true), "the start sent with open and music");
    await g.goto(`${BASE}/?gate=${encodeURIComponent(JSON.stringify({ ...job, main: false }))}&theme=dark`); await g.clock.runFor(300);
    if (await g.locator("#gate-start").count()) throw new Error("the other screens shouldn't have the buttons");
    const lock = { what: "Firefox", title: "Write the report", until: start + 3600e3 };
    await g.goto(`${BASE}/?lock=${encodeURIComponent(JSON.stringify(lock))}&theme=dark`); await g.clock.runFor(500);
    if (!(await g.locator("#lock").textContent()).includes("Firefox is locked")) throw new Error("the lock card doesn't say what's locked");
    if (SHOTS) await g.screenshot({ path: path.join(SHOTS, "lock.png") });
    await g.click("#lock-ask");
    if (!(await g.locator("#lock-phrase").isDisabled())) throw new Error("unlocking should make you wait first");
    await g.clock.runFor(61_000);
    await g.fill("#lock-phrase", "I'm choosing to stop");
    await g.click("#lock-unlock");
    await waitFor(() => posts.some((p) => p.url === "/api/desktop/lock" && p.body.action === "unlock"), "the unlock sent");
    await g.close();
  });
  await check("an Arete habit's start card shows where it stands, today's Hevy targets and the minimum", async () => {
    const g = await ctx.newPage();
    await g.clock.install({ time: new Date(+now + 6.5 * 3600e3) });   // 4:30 PM
    g.on("pageerror", (e) => pageErrors.push(`gate: ${e.message}`));
    await g.setViewportSize({ width: 1600, height: 900 });
    await g.route("**/api/desktop/**", (r) => r.fulfill({ status: 200, contentType: "application/json", body: "{\"ok\":true}" }));
    const start = +now + 6.5 * 3600e3;
    const arete = { chips: ["Habit · Sticking · strength 72%", "Goal: DB bench +10% by Jan 17 · on pace"], syncs: "Hevy", minimum: "Just 10 minutes: Lifting",
      today: { label: "Today's targets in Hevy", more: 2, rows: [{ name: "Bench Press (Dumbbell)", target: "3 × 9 · 70 lb", last: "9, 8, 8 · 70 lb" }, { name: "Pull Up", target: "3 × 7", last: "7, 6, 6" },
        { name: "Dumbbell Row", target: "3 × 10 · 60 lb", last: null }, { name: "Dead Hang", target: "45 s", last: "40 s" }] } };
    const job = { key: "start:lift", taskId: "t-upper-a", title: "Lifting: Upper A", start, end: start + 3600e3, main: true, ctx: "Body", tiny: "a Claude-written step", arete };
    await g.goto(`${BASE}/?gate=${encodeURIComponent(JSON.stringify(job))}&theme=light`); await g.clock.runFor(500);
    if ((await g.locator("#gate-chips .gate-chip").count()) !== 2) throw new Error("the chips aren't there");
    if ((await g.locator("#gate-today .gate-targets tbody tr").count()) !== 4) throw new Error("the targets table should have four rows");
    if (!(await g.locator("#gate-today").textContent()).includes("and 2 more in the routine")) throw new Error("the rest of the routine isn't mentioned");
    if (!(await g.locator("#gate-minimum").textContent()).includes("Just 10 minutes: Lifting")) throw new Error("the minimum isn't shown");
    if (await g.locator("#gate-tiny").count()) throw new Error("the minimum should replace the first-2-minutes step");
    if (!(await g.locator("#gate-note").textContent()).includes("When Hevy syncs")) throw new Error("the note doesn't say Hevy answers the check-in");
    if (SHOTS) await g.screenshot({ path: path.join(SHOTS, "gate-arete-lift.png") });
    const row = { ...job, key: "start:row", title: "Morning row", arete: { chips: ["Habit · Building · strength 41%", "Rowing program · week 5 of 12"], syncs: "Concept2", minimum: "Just 5 minutes: Morning row",
      today: { label: "Today", head: "Row · 25 minutes", sub: "Last row yesterday: 31 min at 2:28 /500 m" } } };
    await g.goto(`${BASE}/?gate=${encodeURIComponent(JSON.stringify(row))}&theme=dark`); await g.clock.runFor(500);
    if (!(await g.locator("#gate-today").textContent()).includes("Last row yesterday")) throw new Error("the row's last session isn't shown");
    if (SHOTS) await g.screenshot({ path: path.join(SHOTS, "gate-arete-row.png") });
    await g.close();
  });
  await check("the week view drafts the week", async () => {
    await page.click('[data-view="week"]'); await tick();
    await page.waitForSelector("#week-view .week-board");
    // Accept shows only when the draft changes something; otherwise a note says the week is already set.
    const accept = await page.locator("#week-accept").count(), set = await page.locator("#week-set").count();
    if (accept + set !== 1) throw new Error(`expected Accept or the already-set note, got ${accept} and ${set}`);
    if (accept && !/\(\d+ change/.test(await page.locator("#week-accept").innerText())) throw new Error("Accept without a change count");
    // Accepting the week moves tasks, and one Undo puts every one back.
    if (accept) {
      const dues = () => JSON.stringify(fake.tasks().map((t) => [t.id, t.due?.date ?? null, (t.labels || []).includes("someday")])), was = dues();
      await page.click("#week-accept");
      await waitFor(() => dues() !== was, "the week's moves sent");
      await page.click("#toast button");
      await waitFor(() => dues() === was, "every task back after undoing the week");
      await tick(1000);
    }
  });
  await check("the sky shows the projects as constellations", async () => {
    await page.click('[data-view="areas"]'); await tick();
    await waitFor(async () => (await page.locator(".cvs-con, .sky-con").count()) >= 2, "two constellations");
  });
  await check("progress leads with what the record says", async () => {
    await page.click('[data-view="progress"]'); await tick();
    await waitFor(async () => (await page.locator("#pv-says li").count()) >= 1, "a finding");
  });
  await check("the atlas: proof lifts the mist off a place, and a finished piece opens the gate", async () => {
    await page.click('[data-view="atlas"]'); await tick();
    await page.waitForSelector(".atl-art svg .isl-reg");
    const seed = (await waitFor(async () => { const x = await config(); return typeof x.atlas?.seed === "number" ? x : null; }, "an island grown")).atlas.seed;
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "atlas-island.png") });
    await page.click('.isl-name[data-go="cooking"]'); await tick(300);
    await page.waitForSelector('.atl-art .isl-st[data-go="cooking-0-0"]');
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "atlas-hobby.png") });
    await page.locator('.atl-art [data-go="cooking-0-0"]').first().click({ force: true }); await tick(300);
    await page.fill("#atl-note", "Check onion, diced evenly"); await page.click("#atl-hang"); await tick(500);
    await page.waitForSelector("#atl-card");
    const c = await waitFor(async () => { const x = await config(); return x.atlas?.proofs?.length === 1 ? x : null; }, "the proof in the settings");
    if (c.atlas.proofs[0].place !== "cooking-0-0" || c.atlas.seed !== seed) throw new Error(`kept ${JSON.stringify(c.atlas).slice(0, 200)}`);
    if (!(await page.locator("#atl-card li b").allTextContents()).some((t) => t === "New land: Knife work")) throw new Error("the card doesn't say what the proof uncovered");
    if (SHOTS) { await page.waitForTimeout(1600); await page.screenshot({ path: path.join(SHOTS, "atlas-uncovered.png") }); }   // the card's lines come in one after another
    await page.click("#atl-see"); await tick(2500);
    await page.waitForSelector(".atl-art svg .isl-reg");
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "atlas-island-after.png") });
    // The place after is behind a gate: it opens for a finished piece that is named.
    await page.click('.isl-name[data-go="cooking"]'); await tick(300);
    await page.click("#atl-to-gate"); await tick(300);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "atlas-gate.png") });
    await page.fill("#atl-piece", "Check dinner for four"); await page.click("#atl-open-gate"); await tick(500);
    await waitFor(async () => (await config()).atlas?.gates?.length === 1, "the gate opened in the settings");
    if (!(await page.locator("#atl-card li b").allTextContents()).some((t) => t === "Next up: Heat control")) throw new Error("the open gate didn't line up the next place");
    await page.click("#atl-card-close"); await tick(300);
    await page.click('[data-view="day"]'); await tick(500);
  });
  await check("the atlas: Claude redraws a hobby's places, shown first and kept only when you say, and a proven place keeps its name", async () => {
    const H = { "Content-Type": "application/json", "X-Planner": "1" };
    const key = await fetch(`${BASE}/api/claude/key`, { method: "POST", headers: H, body: JSON.stringify({ key: `sk-ant-${"check".repeat(5)}` }) });
    if (!key.ok) throw new Error(`the made-up key wasn't taken: ${key.status}`);
    try {
      // Claude answers with a name for every place, the proven one included: that one must not change.
      fake.claude.answer = () => ({ gate_piece: "Check supper for six", lines: [0, 1, 2].map((l) => ({ name: `Check line ${l}`, places: [0, 1, 2, 3, 4].map((n) => `Check skill ${l}.${n}`) })) });
      await page.click('[data-view="atlas"]'); await tick();
      await page.click('.isl-name[data-go="cooking"]'); await tick(300);
      await page.click("#atl-chart"); await tick(300);
      await page.fill("#atl-about", "Check words: I can dice, I want to bake bread"); await page.click("#atl-chart-ask");
      await waitFor(async () => { await tick(300); return (await page.locator("#atl-draft").count()) === 1; }, "Claude's places to look over");
      const said = fake.claude.asked.at(-1)?.messages?.[0]?.content ?? "";
      if (!said.includes("Knife work [keep]") || !said.includes("I want to bake bread")) throw new Error(`Claude was told: ${said.slice(0, 300)}`);
      if (Object.keys((await config()).atlas?.charts ?? {}).length) throw new Error("the places were kept before you said so");
      if ((await page.locator("#atl-draft li.new").count()) !== 14) throw new Error(`${await page.locator("#atl-draft li.new").count()} places are marked new, not 14`);
      if (!(await page.locator(".atl-art").innerText()).includes("Check skill 2.4")) throw new Error("the hill doesn't show the places to look over");
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "atlas-chart-look-over.png") });
      await page.click("#atl-chart-keep"); await tick(500);
      const c = await waitFor(async () => { const x = await config(); return x.atlas?.charts?.cooking ? x : null; }, "the places in the settings");
      const line = c.atlas.charts.cooking.lines[0];
      if (line.places[0] !== "Knife work" || line.name !== "Technique" || line.places[1] !== "Check skill 0.1") throw new Error(`kept ${JSON.stringify(line)}`);
      if (c.atlas.proofs.length !== 1 || c.atlas.gates.length !== 1) throw new Error("the proof or the gate moved");
      await waitFor(async () => (await page.locator(".atl-art").innerText()).includes("Check skill 0.1"), "the hill under its new names");
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "atlas-chart-kept.png") });
      // Back to the starting places: the proven one stays, the rest get their first names.
      await page.click("#atl-chart"); await tick(300); await page.click("#atl-chart-reset"); await tick(500);
      await waitFor(async () => !(await config()).atlas?.charts?.cooking, "the starting places back");
    } finally {
      fake.claude.answer = null;
      await fetch(`${BASE}/api/claude/key`, { method: "DELETE", headers: H });
      await page.click('[data-view="day"]'); await tick(500);
    }
  });
  await check("the atlas: today's place goes on today's list with half an hour, and finishing it there opens its wall for the proof", async () => {
    const sentBefore = fake.sent.length;
    await page.click('[data-view="atlas"]'); await tick();
    await page.click('.isl-name[data-go="drawing"]'); await tick(300);
    await page.locator('.atl-art [data-go="drawing-0-0"]').first().click({ force: true }); await tick(300);
    await page.click("#atl-today"); await tick(1500);
    const add = await waitFor(() => fake.sent.slice(sentBefore).find((x) => x.type === "item_add" && x.args?.content === "Drawing: Confident lines"), "the task sent to Todoist");
    if (add.args.due?.date !== today || add.args.duration?.amount !== 30) throw new Error(`the task is ${JSON.stringify(add.args)}`);
    const c = await waitFor(async () => { const x = await config(); return x.atlas?.tonight?.task ? x : null; }, "today's place with its task");
    if (c.atlas.tonight.place !== "drawing-0-0" || c.atlas.tonight.day !== today) throw new Error(`kept ${JSON.stringify(c.atlas.tonight)}`);
    await waitFor(async () => { await tick(1000); return (await page.locator("#atl-on-list").count()) === 1; }, "the place saying it is on today's list", 20000);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "atlas-on-todays-list.png") });
    // In Day it is a task like any other; finishing it asks for the proof at its place.
    await page.click('[data-view="day"]'); await tick(800);
    const row = page.locator("#list li.task", { hasText: "Drawing: Confident lines" });
    await waitFor(async () => { await tick(1000); return (await row.count()) === 1; }, "the place in today's list", 20000);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "atlas-task-in-day.png") });
    await row.locator("button.check").click(); await tick(800);
    await page.waitForSelector("#atl-note");
    if ((await page.locator("#atl-panel .atl-title").innerText()) !== "Confident lines") throw new Error("the atlas didn't open at the place");
    await page.click('[data-view="day"]'); await tick(500);
  });
  await check("the morning commit opens in the ritual panel and commits", async () => {
    await page.click('[data-view="day"]'); await tick(500);
    await page.keyboard.press("m"); await tick(3000);
    await page.waitForSelector('.ritual-panel[data-ritual="morning"] #mc-commit:not([disabled])');
    await page.click('#mc-energy [data-energy="full"]'); await tick(3000);
    await waitFor(async () => (await config()).history?.[today]?.energy === "full", "your pick kept");
    await page.waitForSelector('.ritual-panel[data-ritual="morning"] #mc-commit:not([disabled])');
    // One of the planned tasks gets ticked off "on your phone" while the plan is open: the commit must leave it alone.
    const ids = await page.$$eval('.ritual-panel[data-ritual="morning"] .mc-row', (els) => els.map((e) => e.dataset.id));
    if (ids.length < 2) throw new Error(`only ${ids.length} block in the plan`);
    if (SHOTS) await page.locator('.ritual-panel[data-ritual="morning"]').screenshot({ path: path.join(SHOTS, "morning.png") });
    const gone = ids[ids.length - 1];
    fake.completeOutside(gone);
    await page.click("#mc-commit"); await tick(3000);
    await waitFor(async () => (await config()).history?.[today]?.committedAt, "today's commitment in the settings");
    if (!fake.sent.some((c) => c.type === "item_update" && c.args?.due?.date?.startsWith(today))) throw new Error("no block was sent to Todoist");
    if (fake.sent.some((c) => c.type === "item_update" && c.args?.id === gone && c.args?.due)) throw new Error("the commit rescheduled a task finished meanwhile");
  });
  await check("Sunday is one routine: look back (a stalled project set down), the letter, plan the week, tidy up (6.15)", async () => {
    await page.click("#menu-btn"); await page.click("#sunday-btn"); await tick(2000);
    await page.waitForSelector('.ritual-panel[data-ritual="sunday"] #sunday[data-step="look"]');
    const steps = await page.$$eval("#routine-steps .rs-step", (els) => els.map((e) => e.dataset.step));
    if (steps.join() !== "look,letter,plan,tidy") throw new Error(`the steps are ${steps.join()}`);
    const card = page.locator(".rv-stalled", { hasText: "Learn the piano piece" });
    await card.locator('[data-do="rest"]').click(); await tick(2000);
    await card.locator(".rv-answer").waitFor();
    await page.click("#review-done"); await tick(1000);
    const c = await waitFor(async () => { const x = await config(); return x.sky?.cons?.m2?.rest && Object.keys(x.reviews || {}).length ? x : null; }, "the review saved");
    if (!c.sky.cons.m2.rest) throw new Error("project not set down");
    // Done with the review moves on to the letter, then planning the week puts next week's board beside the panel.
    await page.waitForSelector('#sunday[data-step="letter"]');
    await page.click("#routine-skip"); await tick(1500);
    await page.waitForSelector('#sunday[data-step="plan"]');
    await page.waitForSelector("#week-view .week-board");
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "sunday-plan.png") });
    await page.click("#sunday-plan-done"); await tick(1000);
    await page.waitForSelector('#sunday[data-step="tidy"]');
    await page.click("#routine-skip"); await tick(1000);
    if (await page.locator(".ritual-panel").count()) throw new Error("finishing Sunday didn't close the panel");
    // One way in: the review, the letter and the backlog are steps now, not menu items.
    await page.click("#menu-btn");
    for (const gone of ["#review-btn", "#letter-btn", "#backlog-btn"]) if (await page.locator(gone).count()) throw new Error(`${gone} is still in the menu`);
    await page.click("#menu-btn"); await tick(300);
  });
  await check("no evening routine: S opens nothing and the menu has no shutdown (6.15)", async () => {
    await page.keyboard.press("s"); await tick(800);
    if (await page.locator(".ritual-panel").count()) throw new Error("S opened a panel");
    await page.click("#menu-btn"); await tick(300);
    if (await page.locator("#shutdown-btn").count()) throw new Error("the menu still offers the shutdown");
    await page.click("#menu-btn"); await tick(300);
  });
  await check("the canvas zooms, and areas can be edited from the sky", async () => {
    await page.click('[data-view="week"]'); await tick(); await page.waitForSelector(".cv-bottom.week #week-view");
    await page.click('[data-view="areas"]'); await tick(); await page.waitForSelector('#canvas[data-zoom="sky"]');
    await page.click('[data-view="progress"]'); await tick(); await page.waitForSelector("#cv-drawer #pv-says");
    await page.keyboard.press("Escape"); await tick(500);
    if (await page.locator("#cv-drawer").count()) throw new Error("the numbers didn't close");
    // The panel's ✕ isn't hidden under the top bar, and a click outside the panel closes it.
    await page.click('[data-view="areas"]'); await tick(); await page.click("#cv-areas"); await page.waitForSelector("#cv-drawer");
    await page.click("#cv-drawer-close"); await tick(500);   // a real click: fails if something sits over the ✕
    if (await page.locator("#cv-drawer").count()) throw new Error("the ✕ didn't close the areas panel");
    await page.click("#cv-areas"); await page.waitForSelector("#cv-drawer");
    await page.mouse.click(60, 400); await tick(500);          // the sky, left of the panel
    if (await page.locator("#cv-drawer").count()) throw new Error("a click outside didn't close the areas panel");
    // Editing areas lives in the areas panel now that the Sky tab is gone.
    await page.click("#cv-areas"); await page.waitForSelector("#cv-drawer #edit-areas-btn"); await page.click("#edit-areas-btn");
    await page.waitForSelector("#areas-dialog[open] #areas-form .area-edit");
    await page.click("#areas-dialog [value=cancel]"); await tick(500);
    if (await page.locator("#areas-dialog[open]").count()) throw new Error("the area editor didn't close");
    await page.click("#cv-drawer-close"); await tick(500);
    await page.click('[data-view="day"]'); await tick(500);
    // A setting written outside the window (here straight to the server) survives the window's next save.
    await fetch(`${BASE}/api/config/patch`, { method: "POST", headers: { "Content-Type": "application/json", "X-Planner": "1" }, body: JSON.stringify({ set: { contextMusic: { body: "spotify:playlist:0BDbaNoELziaHCH2UpK54o" } }, unset: [] }) });
    await page.click("#menu-btn"); await page.click("#settings-btn"); await page.click('[data-section="look"]'); await page.click("#warm-evenings");
    if (await page.locator("#canvas-layout, #horizon-layout").count()) throw new Error("the old layout switches are still in Settings");
    await page.click("#settings-close"); await tick(1500);   // off
    if ((await config()).contextMusic?.body !== "spotify:playlist:0BDbaNoELziaHCH2UpK54o") throw new Error("a save from the window rolled back a setting written elsewhere");
    await page.click("#menu-btn"); await page.click("#settings-btn"); await page.click('[data-section="look"]'); await page.click("#warm-evenings"); await page.click("#settings-close"); await tick(1500);   // and back on
    await page.waitForSelector("#canvas");
  });
  await check("overlapping blocks: separate rows on the day, lanes on the edge strip, all of them named", async () => {
    await page.click('[data-view="day"]'); await tick(1000);
    const tops = await page.$$eval("#timeline .tl-block:not(.proposed)", (els) => Object.fromEntries(els.map((e) => [e.textContent.replace(/\s+/g, " ").trim().slice(0, 18), Math.round(e.getBoundingClientRect().top)])));
    const rows = ["Write the report", "Call the bank", "Review the slides"].map((t) => Object.entries(tops).find(([k]) => k.includes(t.slice(0, 12)))?.[1]);
    if (rows.some((r) => r === undefined)) throw new Error(`blocks missing on the day: ${JSON.stringify(tops)}`);
    if (new Set(rows).size !== 3) throw new Error(`overlapping blocks share a row: ${JSON.stringify(rows)}`);
    const strip = await ctx.newPage();
    await strip.clock.install({ time: now });
    strip.on("pageerror", (e) => pageErrors.push(`strip: ${e.message}`));
    await strip.setViewportSize({ width: 1920, height: 168 });   // the strip window's open height (electron/main.ts STRIP_OPEN_H)
    await strip.goto(`${BASE}/?strip=1`); await strip.clock.runFor(3000); await strip.waitForTimeout(300);
    const lanes = await strip.$$eval(".es-block", (els) => els.map((e) => e.dataset.lane));
    if (!lanes.includes("3/3")) throw new Error(`no three-lane blocks on the strip: ${lanes.join(" ")}`);
    const x = Math.round(((14 * 60 + 20 - 6 * 60) / (18 * 60)) * 1920);
    await strip.evaluate((x) => window.dispatchEvent(new CustomEvent("praxis:strip", { detail: { open: true, x } })), x); await strip.clock.runFor(300); await strip.waitForTimeout(200);
    const card = await strip.locator("#es-card").textContent();
    // Two titles per line, then "+N more": the three at 2 PM show as two names and "+1 more".
    for (const t of ["Stand-up notes", "Inbox zero", "Write the report", "Call the bank", "+1 more"]) if (!card.includes(t)) throw new Error(`the strip's card doesn't name "${t}": ${card}`);
    const fits = await strip.$eval("#es-card", (e) => e.getBoundingClientRect().bottom <= window.innerHeight);
    if (!fits) throw new Error("the strip's card is cut off at the bottom");
    if (SHOTS) await strip.screenshot({ path: path.join(SHOTS, "strip-card.png") });
    await strip.close();
  });
  await check("today's tasks carry their context to Todoist as a label, for the phone (5.6)", async () => {
    await waitFor(() => fake.sent.some((c) => c.type === "item_update" && (c.args?.labels || []).some((l) => /^ctx-[a-z]+$/.test(l))), "a @ctx- label sent to Todoist");
    if (fake.sent.some((c) => c.type === "item_update" && c.args?.labels && c.args?.due)) throw new Error("a label change also moved a task");
  });
  let backupFolder = "";
  await check("backups: a folder, a copy made at once, and a restore that needs the word typed (5.14)", async () => {
    const folder = backupFolder = fs.mkdtempSync(path.join(os.tmpdir(), "praxis-onedrive-"));
    await page.click("#menu-btn"); await page.click("#settings-btn"); await tick(500);
    await page.click('.settings-nav [data-section="app"]'); await tick(300);
    if ((await page.locator("#backup-status").getAttribute("data-state")) !== "off") throw new Error("backups should start off");
    await page.fill("#backup-folder", folder); await page.click("#backup-set");
    await page.waitForSelector('#backup-status[data-state="ok"]');
    const copies = fs.readdirSync(path.join(folder, "Praxis backups"));
    if (copies.length !== 1) throw new Error(`copies in the folder: ${copies.join(", ")}`);
    const files = fs.readdirSync(path.join(folder, "Praxis backups", copies[0])).sort().join();
    if (files !== "backup.json,praxis.config.json,praxis.history.sqlite") throw new Error(`a copy holds: ${files}`);
    await page.click("#backup-list li button");
    if (!(await page.locator("#backup-restore").isDisabled())) throw new Error("restore works without the word typed");
    await page.fill("#backup-word", "restor");
    if (!(await page.locator("#backup-restore").isDisabled())) throw new Error("restore works with the word half typed");
    if (SHOTS) { await page.locator("#backup-settings").scrollIntoViewIfNeeded(); await page.screenshot({ path: path.join(SHOTS, "backups.png") }); }
    await page.fill("#backup-word", "restore"); await page.click("#backup-restore");
    await page.waitForEvent("load", { timeout: 10000 }).catch(() => undefined);
    await tick(1500);
    if (!fs.readdirSync(path.join(dataDir, "before-restore")).length) throw new Error("no safety copy before the restore");
    await page.waitForSelector("#menu-btn");
  });
  // Home from a trip. A copy your other computer made later is offered, and this one stops copying over it.
  await check("backups: a newer copy from your other computer is offered, and can be set aside (5.19)", async () => {
    const dir = path.join(backupFolder, "Praxis backups");
    const newest = fs.readdirSync(dir).filter((n) => /^\d{4}-/.test(n)).sort().at(-1);
    if (!newest) throw new Error("no copy to start from");
    const later = new Date(Date.now() + 60_000), p2 = (n) => String(n).padStart(2, "0");
    const name = `${later.getFullYear()}-${p2(later.getMonth() + 1)}-${p2(later.getDate())} ${p2(later.getHours())}.${p2(later.getMinutes())}.${p2(later.getSeconds())}`;
    fs.cpSync(path.join(dir, newest), path.join(dir, name), { recursive: true });
    const mf = path.join(dir, name, "backup.json");
    fs.writeFileSync(mf, JSON.stringify({ ...JSON.parse(fs.readFileSync(mf, "utf8")), made: later.toISOString(), machine: "feedfacefeedface", kind: "mac" }));
    await tick(10 * 60e3);
    await page.waitForSelector("#newer-copy-chip", { timeout: 5000 });
    const text = (await page.locator("#newer-copy-chip").innerText()).trim();
    if (text !== "Your Mac has newer data") throw new Error(`the chip says "${text}"`);
    await page.click("#newer-copy-chip button"); await tick(500);
    await page.waitForSelector("#backup-newer");
    if (!/your Mac.*made a newer copy/.test(await page.locator("#backup-newer").innerText())) throw new Error("the offer doesn't say where the copy came from");
    if (await page.locator("#backup-now").count()) throw new Error("“Back up now” is offered over the newer copy");
    if (SHOTS) { await page.locator("#backup-settings").scrollIntoViewIfNeeded(); await page.screenshot({ path: path.join(SHOTS, "backup-newer.png") }); }
    await page.click("#backup-keep"); await tick(500);
    await page.waitForSelector("#backup-newer", { state: "detached" });
    await page.waitForSelector("#newer-copy-chip", { state: "detached" });
    await page.keyboard.press("Escape"); await tick(300);
  });
  await check("one + box: a task goes to Todoist, a project opens New project with the goal, several lines open the brain dump (6.15)", async () => {
    await page.click('[data-view="day"]'); await tick(500);
    const box = async (text) => {
      await page.click("#add-btn"); await page.waitForSelector("#add-panel");
      await page.fill("#add-text", text);
      return page.getAttribute("#add-reads", "data-kind");
    };
    // Without Arete's engine a meal is just a task.
    if (await box("lunch salad 600") !== "task") throw new Error("a meal was read as a log with the engine off");
    await page.fill("#add-text", "call bank 3pm"); await page.press("#add-text", "Enter");
    await waitFor(async () => (await page.locator("#add-panel").count()) === 0 && (await page.locator("#toast").innerText()).includes("Added"), "the task added");
    if (await box("project: learn guitar") !== "project") throw new Error("a project wasn't read as one");
    await page.press("#add-text", "Enter"); await page.waitForSelector("#constellation-dialog[open]");
    if (await page.inputValue("#cons-goal") !== "learn guitar") throw new Error("New project didn't open with the goal");
    await page.keyboard.press("Escape"); await tick(300);
    await page.click("#add-btn"); await page.fill("#add-text", "buy milk\ncall mom");
    if (await page.getAttribute("#add-reads", "data-kind") !== "dump") throw new Error("two lines weren't a brain dump");
    await page.press("#add-text", "Enter"); await page.waitForSelector("#dump-dialog[open]");
    await page.keyboard.press("Escape"); await tick(300);
    if ((await page.locator("#menu > button, #menu > a").count()) > 8) throw new Error("the ⋯ menu grew again");
  });
  await check("a sick day clears the day and moves today's tasks on, and Not sick after all brings the plan back (5.18)", async () => {
    await page.click('[data-view="day"]'); await tick(500);
    const before = fake.sent.length;
    await page.click("#menu-btn"); await page.click("#away-btn"); await page.click("#sick-btn"); await tick(3000);
    await page.waitForSelector("#sick-chip");
    const c = await waitFor(async () => { const x = await config(); return x.history?.[today]?.sick?.on ? x : null; }, "the sick day in the settings");
    if (c.history[today].planned.length) throw new Error("the plan is still there on a sick day");
    // The moves go to Todoist after the day is cleared: wait for them (a slow machine can take more than the pause above).
    await waitFor(() => fake.sent.slice(before).some((x) => x.type === "item_update" && x.args?.due?.date && x.args.due.date.slice(0, 10) > today), "a task moved off today");
    if (await page.locator("#ritual-marker").count()) throw new Error("a ritual asks something on a sick day");
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "sick-day.png") });
    await page.click("#sick-undo"); await tick(2000);
    await waitFor(async () => (await page.locator("#sick-chip").count()) === 0, "the chip gone after Not sick after all");
    if ((await config()).history?.[today]?.sick?.on !== false) throw new Error("the take-back wasn't saved");
  });
  await check("diagnostics gather nothing private", async () => {
    const d = await (await fetch(`${BASE}/api/diagnostics`, { headers: { "X-Planner": "1" } })).json();
    if (!d.settings || !(d.settings.configVersion >= 2)) throw new Error("no settings in the diagnostics");
    const text = JSON.stringify(d);
    for (const secret of ["check", "Learn the piano piece", "Morning block", "Check onion", "Check dinner", "I can dice", "Check skill"]) if (text.includes(`"${secret}"`) || text.includes(secret + "\"")) throw new Error(`diagnostics include "${secret}"`);
  });
  await check("no errors in the page", async () => { if (pageErrors.length) throw new Error(pageErrors.slice(0, 3).join(" | ")); });
  // And nothing landed in errors.log (the windows' own reports, the server's uncaught errors, blocked loads).
  await check("no errors were recorded in errors.log", async () => {
    const d = await (await fetch(`${BASE}/api/diagnostics`, { headers: { "X-Planner": "1" } })).json();
    if (d.errors?.count) throw new Error(d.errors.last.slice(-3).join(" | "));
  });
  await check("an error a window didn't catch is recorded, scrubbed", async () => {
    await page.evaluate(() => { queueMicrotask(() => { throw new Error("check boom at https://calendar.example.com/private-feed-123/basic.ics"); }); });
    await tick(500);
    const d = await waitFor(async () => { const r = await (await fetch(`${BASE}/api/diagnostics`, { headers: { "X-Planner": "1" } })).json(); return r.errors?.count ? r : null; }, "the error report");
    const line = d.errors.last.at(-1);
    if (!/ window \[main\] Error: check boom at https:\/\/calendar\.example\.com\/…/.test(line)) throw new Error(`recorded as: ${line}`);
    if (line.includes("private-feed")) throw new Error("the calendar's secret address was written");
  });
} catch (e) {
  results.push([false, "setup", e.message]); console.log(`  ✗ setup: ${e.message}`);
} finally {
  await browser?.close().catch(() => undefined);
  app.kill(); fake.server.close();
}
const failed = results.filter((r) => !r[0]);
console.log(failed.length ? `\n${failed.length} of ${results.length} checks failed.` : `\nAll ${results.length} checks passed.`);
if (failed.length && appLog) console.log("\nApp output:\n" + appLog.slice(-3000));
process.exit(failed.length ? 1 : 0);
