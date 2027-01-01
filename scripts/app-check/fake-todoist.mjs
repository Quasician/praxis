// A stand-in for Todoist's API, with a small made-up week of work, for the release checks (scripts/app-check/run.mjs).
// It answers the calls Praxis makes and remembers the changes it's sent, so the checks can see what Praxis did.
import http from "http";

const DAY = 864e5;
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Starts the stand-in on `port`; returns { server, sent, data }. Dates are relative to `now`. */
export function startFakeTodoist(port, now = new Date(), opts = {}) {
  const d0 = new Date(now); d0.setHours(0, 0, 0, 0);
  const at = (daysAgo, hour = 12) => new Date(+d0 - daysAgo * DAY + hour * 3600e3).toISOString();
  const projects = [{ id: "inbox", name: "Inbox", color: "grey", inbox_project: true }, { id: "home", name: "Home", color: "blue" }, { id: "music", name: "Music", color: "violet" }, { id: "work", name: "Work", color: "green" }];
  const T = (o) => ({ priority: 1, due: null, labels: [], project_id: "home", child_order: 1, ...o });
  let tasks = [];
  const completed = [];
  const project = (id, name, pid, steps, deadline) => {
    tasks.push(T({ id, content: name, project_id: pid, labels: ["milestone"], ...(deadline ? { deadline: { date: deadline } } : {}) }));
    steps.forEach(([title, doneAgo], i) => {
      const t = T({ id: `${id}-s${i}`, content: title, project_id: pid, parent_id: id, child_order: i + 1, duration: { amount: 30, unit: "minute" } });
      if (doneAgo != null) completed.push({ ...t, completed_at: at(doneAgo, 16) }); else tasks.push(t);
    });
  };
  project("m1", "Personal website", "home", [["Pick a template", 20], ["Write the about page", 9], ["Choose photos", 3], ["Export", 1], ["Publish", null]], ymd(new Date(+d0 + 25 * DAY)));
  project("m2", "Learn the piano piece", "music", [["Right hand", 40], ["Left hand", 31], ["Hands together", null], ["Record a take", null]]);
  project("m3", "Apartment move", "home", [["Must-haves", 14], ["Shortlist", 12], ["Viewings", null], ["Decide", null]], ymd(new Date(+d0 + 6 * DAY)));
  [["Draft the project update", 60, ["deep"]], ["Reply to the landlord", 20, ["light"]], ["Plan next week's meals", 45, []], ["Review the budget", 60, []]].forEach(([c, m, l], i) =>
    tasks.push(T({ id: `t${i}`, content: c, project_id: i % 2 ? "home" : "work", labels: l, due: { date: ymd(d0) }, duration: { amount: m, unit: "minute" }, child_order: i })));
  // Overlapping blocks: two on now (the checks run at 10:00), three around 2 PM, two of them starting together.
  const timed = (h, m) => `${ymd(d0)}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00`;
  [["Stand-up notes", 9, 45, 30], ["Inbox zero", 10, 0, 20], ["Write the report", 14, 0, 60], ["Call the bank", 14, 0, 30], ["Review the slides", 14, 15, 45]].forEach(([c, h, m, min], i) =>
    tasks.push(T({ id: `o${i}`, content: c, project_id: i % 2 ? "work" : "home", due: { date: timed(h, m) }, duration: { amount: min, unit: "minute" }, child_order: 10 + i })));
  // A block that ended at 9 (the check-in asks about it) and a repeating task that gets ticked off "on your phone".
  tasks.push(T({ id: "e0", content: "Morning pages", project_id: "home", due: { date: timed(8, 30) }, duration: { amount: 30, unit: "minute" }, child_order: 20 }));
  // An Arete habit (a repeating timed block at 7); Arete's file says a Concept2 row answered it.
  tasks.push(T({ id: "w0", content: "Morning row", project_id: "home", labels: ["habit"], due: { date: timed(7, 0), is_recurring: true, string: "every day at 7am" }, duration: { amount: 30, unit: "minute" }, child_order: 22 }));
  tasks.push(T({ id: "r0", content: "Order the groceries", project_id: "home", labels: ["groceries"], due: { date: ymd(d0), is_recurring: true, string: "every week" }, child_order: 21 }));
  for (let n = 1; n <= 10; n++) completed.push(T({ id: `h${n}-0`, content: "Morning block", completed_at: at(n, 10), duration: { amount: 60, unit: "minute" } }));

  // 6.4 the grocery autopilot's week (Arete's Food screen): a menu and a cook night. Kept apart from `tasks` so Praxis's
  // own views don't change; only Arete's engine asks for them, by label.
  const plus = (n) => ymd(new Date(+d0 + n * DAY));
  const kitchen = [
    T({ id: "menu0", content: "Menu – made-up week", labels: ["arete-menu"], description: [-1, 0, 1, 2].flatMap((n) => [`${plus(n)} | breakfast | Oat bowl | 400 | 20`, `${plus(n)} | dinner | ${n === 1 ? "Bean chili" : n === -1 ? "Pepper soup" : "Lemon trout"} | 600 | 40`]).join("\n") }),
    T({ id: "cook0", content: "Cook: Lemon trout", labels: ["cook-day"], description: "Trout, lemon, 400°F for 12 minutes. · Order 2026-01-01, Week 1", due: { date: plus(0) } }),
    T({ id: "book0", content: "Cookbook (made up)", labels: ["arete-cookbook"] }),
  ];
  // 6.12 the cookbook: one made-up recipe per comment on the @arete-cookbook task (Pepper soup has none).
  const cookbook = [
    "Recipe: Lemon trout\nMeal: dinner · Cuisine: Classic · 600 kcal · 40 g protein · 20 min · lean\nIngredients:\n- 6 oz trout\n- 1 lemon\nSteps:\n1. Heat the oven to 400°F.\n2. **Roast the trout** for 12 minutes.",
    "A note that isn't a recipe",
    "Recipe: Bean chili\nMeal: dinner · Cuisine: Tex-Mex · 600 kcal · 40 g protein\nIngredients:\n- 1 can black beans\n- 1 can tomatoes\nSteps:\n1. Simmer everything 25 minutes.",
    "Recipe: Oat bowl\nMeal: breakfast · 400 kcal · 20 g protein\nIngredients:\n- 1/2 cup oats\nSteps:\n1. Simmer the oats 5 minutes.",
  ];

  // 6.7 a reading plan (Arete's Reading, Progress's overview): a Reading project, its books round by round, some read.
  // Kept apart from `tasks` like the kitchen; only asked for by project.
  const reading = { open: [], done: [] };
  if (opts.reading) {
    projects.push({ id: "reading", name: "Reading List", color: "taupe" });
    const titles = ["The Hobbit", "Thinking, Fast and Slow", "Dune", "Atomic Habits", "Piranesi", "The Mythical Man-Month", "Middlemarch", "Deep Work", "Station Eleven", "Gödel, Escher, Bach", "Le Guin: Earthsea", "The Design of Everyday Things"];
    titles.forEach((title, i) => {
      const round = Math.floor(i / 3) + 1, start = plus((round - 2) * 21 - 10), by = plus((round - 1) * 21 + 11);
      const t = T({ id: `book${i}`, content: title, project_id: "reading", labels: [i % 2 ? "nonfiction" : "fiction"], description: `Round ${round} of 4`, due: { date: start }, deadline: { date: by } });
      if (i < 4) reading.done.push({ ...t, completed_at: at(40 - i * 9, 21) }); else reading.open.push(t);
    });
  }

  // 5.0 the desktop check: no made-up week, just the projects (it adds its own block).
  if (opts.bare) { tasks = []; completed.length = 0; }
  const sent = [];
  const activity = [];   // newest first, like Todoist's activity log
  const t0 = Date.now(), stamp = () => new Date(+now + (Date.now() - t0)).toISOString();   // the checks' clock, not the real one
  const logDone = (t) => activity.unshift({ id: `ev${activity.length + 1}`, object_type: "item", object_id: t.id, event_type: "completed", event_date: stamp(), parent_project_id: t.project_id, extra_data: { content: t.content } });
  /** Ticks a task off as if on another device: a repeating one moves to its next date, anything else is finished. */
  const completeOutside = (id) => {
    const t = tasks.find((x) => x.id === id);
    if (!t) return false;
    if (t.due?.is_recurring) tasks = tasks.map((x) => (x === t ? { ...x, due: { ...x.due, date: ymd(new Date(+d0 + 7 * DAY)) } } : x));
    else { tasks = tasks.filter((x) => x !== t); completed.push({ ...t, completed_at: stamp() }); }
    logDone(t);
    return true;
  };
  let added = 0, down = false;
  const claude = { asked: [], answer: null };
  const page = (xs) => JSON.stringify({ results: xs, next_cursor: null });
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, "http://x");
    let body = "";
    req.on("data", (c) => (body += c)).on("end", () => {
      res.setHeader("content-type", "application/json");
      const p = u.pathname;
      // Claude's side, for the one check that asks it something: a made-up answer to whichever tool was asked for.
      if (p === "/v1/models") return res.end(JSON.stringify({ data: [] }));
      if (p === "/v1/messages") {
        const asked = JSON.parse(body || "{}");
        claude.asked.push(asked);
        if (!claude.answer) { res.statusCode = 404; return res.end("{}"); }
        return res.end(JSON.stringify({ stop_reason: "tool_use", content: [{ type: "tool_use", name: asked.tools?.[0]?.name, input: claude.answer(asked) }] }));
      }
      if (down) { res.statusCode = 503; return res.end("{}"); }
      if (p === "/projects") return res.end(page(projects));
      // Arete's engine asks for its habits by label (the combined app); Praxis asks for what's due.
      if (p === "/tasks/filter" && ["@arete-menu", "@cook-day", "@arete-cookbook"].includes(u.searchParams.get("query"))) return res.end(page(kitchen.filter((t) => t.labels.includes(u.searchParams.get("query").slice(1)))));
      if (p === "/comments") return res.end(page(u.searchParams.get("task_id") === "book0" ? cookbook.map((content, i) => ({ id: `bc${i}`, content })) : []));
      if (p === "/tasks/filter" && u.searchParams.get("query") === "@habit") return res.end(page(tasks.filter((t) => t.labels.includes("habit"))));
      if (p === "/tasks/filter") return res.end(page(tasks.filter((t) => t.due)));
      if (p === "/tasks/completed/by_completion_date" && u.searchParams.get("project_id") === "reading") return res.end(JSON.stringify({ items: reading.done, next_cursor: null }));
      if (p === "/tasks" && u.searchParams.get("project_id") === "reading") return res.end(page(reading.open));
      if (p === "/tasks/completed/by_completion_date") return res.end(JSON.stringify({ items: completed, next_cursor: null }));
      if (p === "/tasks/quick") { const t = T({ id: `new${++added}`, content: JSON.parse(body).text, project_id: "inbox" }); tasks.push(t); sent.push({ type: "quick", id: t.id }); return res.end(JSON.stringify(t)); }
      if (p === "/tasks" && u.searchParams.get("parent_id")) return res.end(page(tasks.filter((t) => t.parent_id === u.searchParams.get("parent_id"))));
      if (p === "/tasks" && u.searchParams.get("ids")) { const ids = new Set(u.searchParams.get("ids").split(",")); return res.end(page([...tasks, ...reading.open].filter((t) => ids.has(t.id)))); }
      if (p === "/tasks") return res.end(page(u.searchParams.get("project_id") ? tasks.filter((t) => t.project_id === u.searchParams.get("project_id")) : tasks));
      if (p === "/activities") {
        const type = u.searchParams.get("event_type"), lim = Number(u.searchParams.get("limit")) || 100;
        return res.end(page(activity.filter((e) => !type || e.event_type === type).slice(0, lim)));
      }
      const close = p.match(/^\/tasks\/([^/]+)\/close$/);
      if (close) { const t = tasks.find((x) => x.id === close[1]); if (t) { tasks = tasks.filter((x) => x !== t); completed.push({ ...t, completed_at: stamp() }); logDone(t); } sent.push({ type: "close", id: close[1] }); res.statusCode = 204; return res.end(); }
      if (p === "/sync") {
        const { commands = [] } = JSON.parse(body || "{}");
        const st = {}, map = {};
        for (const c of commands) {
          st[c.uuid] = "ok"; sent.push(c);
          // Finishing is remembered as a "close", whichever way it was asked for.
          if (c.type === "item_close") { const book = reading.open.find((x) => x.id === c.args.id); if (book) { reading.open = reading.open.filter((x) => x !== book); reading.done.push({ ...book, completed_at: stamp() }); } const t = tasks.find((x) => x.id === c.args.id); if (t) { if (t.due?.is_recurring) completeOutside(t.id); else { tasks = tasks.filter((x) => x !== t); completed.push({ ...t, completed_at: stamp() }); logDone(t); } } sent.push({ type: "close", id: c.args.id }); }
          if (c.type === "item_uncomplete") { const i = completed.findLastIndex((x) => x.id === c.args.id); if (i >= 0) { const { completed_at: _at, ...t } = completed.splice(i, 1)[0]; tasks.push(t); } else st[c.uuid] = { error: "not finished" }; }
          if (c.type === "item_delete") tasks = tasks.filter((t) => t.id !== c.args.id && t.parent_id !== c.args.id);
          if (c.type === "item_move") { const { id, ...to } = c.args; tasks = tasks.map((t) => (t.id === id ? { ...t, ...to } : t)); }
          if (c.type === "item_update") tasks = tasks.map((t) => (t.id === c.args.id ? { ...t, ...c.args } : t));
          if (c.type === "item_add") { const id = `new${++added}`; map[c.temp_id] = id; tasks.push(T({ id, ...c.args, ...(map[c.args.parent_id] ? { parent_id: map[c.args.parent_id] } : {}) })); }
        }
        return res.end(JSON.stringify({ sync_status: st, temp_id_mapping: map }));
      }
      if (/^\/tasks\/[^/]+$/.test(p) && req.method === "POST") { sent.push({ type: "update", path: p, body }); return res.end("{}"); }
      res.statusCode = 404; res.end("{}");
    });
  });
  server.listen(port, "127.0.0.1");
  /** Moves a task as if on another device. */
  const moveOutside = (id, date) => { tasks = tasks.map((t) => (t.id === id ? { ...t, due: { ...t.due, date } } : t)); };
  return { server, sent, tasks: () => tasks, completeOutside, moveOutside, setDown: (on) => { down = on; }, addTask: (t) => { tasks.push(T(t)); }, claude };
}
