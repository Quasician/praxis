// The local Praxis server: serves the UI and relays requests to Todoist so your API
// token stays on disk and never sits in the UI. Used by the desktop app and by
// `npm run serve`. Only answers requests from this machine, from the Praxis UI itself.
import http from "http";
import fs from "fs";
import path from "path";
import { createStore } from "./store";
import { eventsForRange, testCalendar } from "./calendar";
import { ClaudeError, firstSteps, looksLikeKey, reviewBacklog, sortDump, tinyVersions, drawConstellation, nextMove, tagMottos, writeLegend, writeLetter, verifyKey, readCommand, type Auth, type SortContext } from "./claude";
import { cachedCliStatus, cliStatus } from "./claudecode";
import { mergeIncomingConfig } from "./configMerge";
import { applyConfigPatch } from "../src/lib/configPatch";
import { bridgePaths, readArete, writePraxis, type BridgePaths } from "./bridge";
import { capture, checkVault, findHubs, logSession, tickTry, tries } from "./vault";
import type { Session, VaultCfg } from "../src/domain/vault";
import { createBackups } from "./backup";
import { RESTORE_WORD } from "../src/domain/backup";
import { readReport } from "../src/domain/errorlog";
import { createErrorLog } from "./errorlog";
import { checkRelayBody, relayRoute } from "../src/domain/todoistRelay";
import * as v from "valibot";
import * as B from "../src/domain/requests";
import { check } from "../src/domain/validate";
import { combinedMode, opNameOf } from "../src/domain/combined";
import type { AreteEngine } from "./arete";
import { claimAfterRestore, claimFile, clearKeysAsk, moveInOffered, moveInStep, ownerNow, writeKeysAsk } from "./areteOwner";
import { HANDOVER_SECRETS, type HandoverSecret } from "../arete/src/shared/owner";
import crypto from "crypto";
import type { KeyVault } from "../arete/src/main/host";

export interface ServerOptions {
  dataDir: string;
  /** 5.19: the desktop app's version, written into each backup (a copy from a newer Praxis isn't restored). */
  appVersion?: string;
  staticDir: string;
  todoistBase?: string;
  /** Where your mottos live (the desktop app passes your Pictures/Mottos folder). */
  mottosDir?: string;
  /** 5.3: the bridge to Arete: Praxis's own bridge folder and where Arete writes its file. */
  bridge?: BridgePaths;
  /** Only in the desktop app: reminders that float above other windows. */
  desktop?: { nudge(action: string, key: string): void; test(): void; miniFit?(height: number): void; trayDial?(img16: string, img32: string, tip: string): void; taskbarDark?(): boolean;
    wallpaper?(action: string, arg?: string): Promise<unknown>;
    /** 4.7: the block gate's and the focus lock's buttons. */
    gate?(action: string, body: Record<string, unknown>): void; lock?(action: string): void;
    /** 5.14: Windows' folder picker (null if cancelled), and a restart after a backup is restored. */
    pickFolder?(title: string, current?: string): Promise<string | null>; relaunch?(): void };
  /** Where the server writes a line when it refuses something (the desktop app passes its praxis.log writer). */
  log?: (msg: string) => void;
  /**
   * What Arete's engine needs from the app around it, for when the combined switch is on (src/domain/combined.ts):
   * sql.js's wasm file, and in the desktop app a key vault (safeStorage) and Praxis's way of opening links. Without this
   * the engine never starts, whatever the switch says.
   */
  arete?: { wasmFile: string; packaged?: boolean; keys?: KeyVault; openLink?: (url: string) => Promise<void>;
    /** The installed Arete's data folder, copied fresh for look-only (PRAXIS_ARETE_DATA wins). */
    sourceDir?: string };
}

/**
 * 5.16: the Content Security Policy every page Praxis serves carries. Only Praxis's own scripts run (no inline scripts, no
 * eval), pages only talk to this server, and nothing can frame them. Inline styles stay allowed: React and the canvas set
 * them. data: and blob: are for the motto and the wallpaper's pictures.
 */
export const CSP = [
  "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "font-src 'self' data:",
  "connect-src 'self' data: blob:", "media-src 'self' data: blob:", "worker-src 'self' blob:", "object-src 'none'", "base-uri 'none'",
  "form-action 'self'", "frame-src 'none'", "frame-ancestors 'none'",
].join("; ");

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".json": "application/json",
  ".map": "application/json", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json",
};

function sendJSON(res: http.ServerResponse, status: number, data: unknown) {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(data));
}

/** Settings can grow past the 1 MB other requests are held to. */
export const CONFIG_LIMIT = 20e6;

function readBody(req: http.IncomingMessage, limit = 1e6): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > limit) { reject(new Error("Body too large")); req.destroy(); }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function readBinary(req: http.IncomingMessage, limit: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > limit) { reject(new Error("Body too large")); req.destroy(); return; }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

const IMAGE_TYPES: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp" };
/** A motto file's name, only if it's a plain image file name (no folders, no tricks). */
export function safeMottoName(name: string) {
  const n = String(name || "");
  if (!n || n.length > 200 || n !== path.basename(n) || n.startsWith(".") || /[\\/:*?"<>|\0]/.test(n)) return null;
  return IMAGE_TYPES[path.extname(n).toLowerCase()] ? n : null;
}

// Blocks other websites from poking at the local server through your browser.
function isTrusted(req: http.IncomingMessage) {
  const host = (req.headers.host || "").split(":")[0];
  return (host === "localhost" || host === "127.0.0.1") && req.headers["x-planner"] === "1";
}

export function createPraxisServer(opts: ServerOptions) {
  const store = createStore(opts.dataDir);
  const log = opts.log || ((m: string) => console.warn(m));
  const todoistBase = opts.todoistBase || process.env.TODOIST_BASE || "https://api.todoist.com/api/v1";
  const staticDir = path.resolve(opts.staticDir);
  const bridge = bridgePaths(opts.bridge);
  // 5.16: uncaught errors, kept on this computer (errors.log), counted in diagnostics.
  const errors = createErrorLog(opts.dataDir);
  // 5.14: the nightly copy of your data. Checked shortly after starting and then every half hour; it runs once it's past
  // 3 AM and there's no copy since (so a computer that was off at 3 makes it the next time Praxis runs).
  const backups = createBackups({ dataDir: opts.dataDir, configFile: store.configFile, historyFile: store.historyFile, hold: store.hold, ...(opts.appVersion ? { appVersion: opts.appVersion } : {}),
    // 5.21: one backup holds both: the Arete data Praxis keeps (never the look-only copy, which is the installed Arete's).
    arete: {
      dir: path.join(opts.dataDir, "arete"),
      save: () => { if (areteOpen && !areteOpen.info.lookOnly) areteOpen.save(); },
      drop: () => { if (areteOpen && !areteOpen.info.lookOnly) { areteBase += areteOpen.changes() + 1; areteOpen.drop(); areteOpen = null; arete = null; } },
    } });
  let restoring = false;
  const backupTick = () => { if (!restoring) { try { backups.tick(); } catch { /* recorded in the backup state; never stops Praxis */ } } };
  setTimeout(backupTick, 2 * 60_000).unref();
  setInterval(backupTick, 30 * 60_000).unref();

  async function todoist(method: string, apiPath: string, token: string, body?: string) {
    const r = await fetch(todoistBase + apiPath, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body || undefined,
    });
    return { status: r.status, text: await r.text(), type: r.headers.get("content-type") || "application/json" };
  }

  type Provider = "auto" | "cli" | "api";
  const provider = (): Provider => { const p = (store.readConfig().ai as { provider?: Provider } | undefined)?.provider; return p === "cli" || p === "api" ? p : "auto"; };
  /** Which way to reach Claude right now: your choice, else an API key if you added one, else Claude Code if it's signed in. */
  async function auth(): Promise<Auth | null> {
    const p = provider(), key = store.getClaudeKey();
    if (p === "api") return key ? { kind: "api", key } : null;
    if (p === "cli") return (await cliStatus()).loggedIn ? { kind: "cli" } : null;
    if (key) return { kind: "api", key };
    return (await cliStatus()).loggedIn ? { kind: "cli" } : null;
  }
  const NO_AUTH = "Connect Claude first: ⋯ → Claude… (use your Claude subscription through Claude Code, or an API key).";
  // Find out about Claude Code in the background so the first status check is instant.
  cliStatus().catch(() => undefined);

  // Arete's engine (server/arete.ts), loaded and opened on its first call, and only while the combined switch is on.
  // "on" from the setting counts only while Praxis owns Arete's outside writes: moved in, and the installed Arete has
  // stepped aside (server/areteOwner.ts reads two small files each time it's asked).
  const areteSource = () => process.env.PRAXIS_ARETE_DATA || opts.arete?.sourceDir;
  const areteOwner = () => ownerNow(opts.dataDir, areteSource());
  // Restored from your other computer's backup with Arete moved in: claim again on this one (server/areteOwner.ts).
  if (opts.arete && !process.env.PRAXIS_COMBINED && store.readConfig().combined === "on") {
    try {
      const did = claimAfterRestore(opts.dataDir, areteSource(), opts.appVersion || "0.0.0");
      if (did === "look") store.writeConfig({ ...store.readConfig(), combined: "look" });
      if (did) log(`Arete: ${did === "claimed" ? "claimed again on this computer" : "only looking until Arete here hands over"}`);
    } catch { log("Arete: couldn't claim again on this computer"); }
  }
  const areteMode = () => {
    if (!opts.arete) return "off" as const;
    const setting = store.readConfig().combined;
    // 6.0: with no setting yet, Praxis looks at Arete's side wherever there is one.
    const source = areteSource();
    const here = setting === undefined && ((!!source && fs.existsSync(path.join(source, "arete.sqlite"))) || fs.existsSync(path.join(opts.dataDir, "arete", "arete.sqlite")));
    return combinedMode(process.env.PRAXIS_COMBINED, setting, setting === "on" && areteOwner().owner === "praxis", here);
  };
  /** Whether this Praxis makes Arete's outside writes: moved in, or "on" from PRAXIS_COMBINED (development, the checks). */
  const areteOwns = () => process.env.PRAXIS_COMBINED === "on" || areteOwner().owner === "praxis";
  let arete: Promise<AreteEngine> | null = null, areteOpen: AreteEngine | null = null, areteLooked = 0, areteBase = 0;
  // The mode the engine starts in decides its data: look-only opens a fresh copy of the installed Arete's, "on" the data
  // Praxis owns. Switching between them starts it again; so does a newer save by the installed Arete (looked for at most
  // once a minute), so look-only shows what Arete shows.
  const areteEngine = async (host: NonNullable<ServerOptions["arete"]>, mode: "look" | "on") => {
    const sourceDir = areteSource();
    if (areteOpen && arete) {
      const was = areteOpen.info;
      let stale = was.lookOnly !== (mode === "look");
      if (!stale && was.lookOnly && Date.now() - areteLooked > 60_000) {
        areteLooked = Date.now();
        const { areteSavedAt } = await import("./arete");
        stale = areteSavedAt(sourceDir) !== was.savedAt;
      }
      // The change counter carries on from the closed engine's, so the window reads the new data.
      if (stale) { areteBase += areteOpen.changes() + 1; areteOpen.close(); areteOpen = null; arete = null; }
    }
    if (!arete) areteLooked = Date.now();
    arete ??= import("./arete").then((m) => m.startArete({
      lookOnly: mode === "look", ...(sourceDir ? { sourceDir } : {}),
      dataDir: opts.dataDir, appVersion: opts.appVersion || "0.0.0", packaged: !!host.packaged, wasmFile: host.wasmFile,
      ...(host.keys ? { keys: host.keys } : {}), ...(host.openLink ? { openLink: host.openLink } : {}),
      todoistToken: () => store.getToken() || null,
      vaultPath: () => (store.readConfig() as { vault?: VaultCfg }).vault?.path || null,
      owns: areteOwns,
      // Syncing on its own is for the Praxis you moved Arete into, not development or the checks.
      timers: mode === "on" && process.env.PRAXIS_COMBINED !== "on",
    })).then((engine) => (areteOpen = engine)).catch((e: unknown) => { arete = null; throw e; });
    return arete;
  };

  // 6.1: once moved in, Praxis asks the Arete that stepped aside for the keys it lacks (server/areteOwner.ts), once per
  // run, with a one-time token only this server and the file know; Arete answers at POST /api/arete/keys.
  let keysAsk: { token: string; want: HandoverSecret[] } | null = null, keysAsked = false;
  const askForKeys = async (engine: AreteEngine) => {
    if (keysAsked || !opts.arete?.keys?.available()) return;
    keysAsked = true;
    const st = await engine.call("getSettings", [], false) as { secrets: Record<string, boolean> };
    const want = HANDOVER_SECRETS.filter((n) => !st.secrets[n]);
    const port = (server.address() as { port?: number } | null)?.port;
    if (!want.length || !port) { clearKeysAsk(opts.dataDir); return; }
    keysAsk = { token: crypto.randomBytes(24).toString("base64url"), want };
    writeKeysAsk(opts.dataDir, port, keysAsk.token, want);
    log(`Arete: asked the Arete on this computer for ${want.length} key${want.length === 1 ? "" : "s"}`);
  };

  async function handleApi(req: http.IncomingMessage, res: http.ServerResponse, url: URL) {
    if (!isTrusted(req)) return sendJSON(res, 403, { error: "Forbidden" });
    const route = `${req.method} ${url.pathname}`;
    /**
     * Reads the request's JSON body and checks it against its schema (src/domain/requests.ts). On a bad body it answers
     * 400 (413 if too large), writes one line to the log naming the field, never its value, and returns null.
     */
    const bodyOf = async <S extends v.GenericSchema>(schema: S, limit?: number): Promise<v.InferOutput<S> | null> => {
      let text: string;
      try { text = await readBody(req, limit); } catch { sendJSON(res, 413, { error: "That request is too large." }); return null; }
      let json: unknown;
      try { json = text ? JSON.parse(text) : {}; } catch { sendJSON(res, 400, { error: "Invalid JSON" }); return null; }
      const c = check(schema, json);
      if (c.ok) return c.value;
      log(`Refused ${route}: ${c.error}`);
      sendJSON(res, 400, { error: `Praxis couldn't read that request (${c.error}).` });
      return null;
    };

    if (route === "GET /api/status") {
      const p = provider(), key = Boolean(store.getClaudeKey()), cli = Boolean(cachedCliStatus()?.loggedIn);
      const claude = p === "api" ? key : p === "cli" ? cli : key || cli;
      return sendJSON(res, 200, { connected: Boolean(store.getToken()), claude, via: !claude ? null : (p === "api" || (p === "auto" && key)) ? "api" : "cli" });
    }
    if (route === "GET /api/ai") {
      const cli = await cliStatus(url.searchParams.get("fresh") === "1");
      return sendJSON(res, 200, { provider: provider(), apiKey: Boolean(store.getClaudeKey()), cli });
    }
    if (route === "POST /api/ai") {
      const body = await bodyOf(B.AiBody); if (!body) return;
      const p = body.provider || "auto";
      store.writeConfig({ ...store.readConfig(), ai: { provider: p } });
      return sendJSON(res, 200, { provider: p });
    }

    if (route === "POST /api/desktop/nudge" || route === "POST /api/desktop/test-nudge") {
      if (!opts.desktop) return sendJSON(res, 404, { error: "Only in the desktop app." });
      if (route.endsWith("test-nudge")) { opts.desktop.test(); return sendJSON(res, 200, { ok: true }); }
      const body = await bodyOf(B.NudgeBody); if (!body) return;
      opts.desktop.nudge(body.action || "", body.key || "");
      return sendJSON(res, 200, { ok: true });
    }

    if (route === "POST /api/desktop/gate" || route === "POST /api/desktop/lock") {
      const fn = route.endsWith("gate") ? opts.desktop?.gate : opts.desktop?.lock;
      if (!fn) return sendJSON(res, 404, { error: "Only in the desktop app." });
      const body = await bodyOf(B.GateBody); if (!body) return;
      const action = body.action || "";
      if (route.endsWith("gate")) opts.desktop!.gate!(action, { at: body.at || 0, reason: body.reason || "" });
      else opts.desktop!.lock!(action);
      return sendJSON(res, 200, { ok: true });
    }

    // ---------- the wallpaper (3.4; the living sky since 5.1) ----------
    const mottoDir = () => {
      const w = (store.readConfig() as { wallpaper?: { folder?: string } }).wallpaper;
      return path.resolve(w?.folder || opts.mottosDir || path.join(opts.dataDir, "Mottos"));
    };
    if (route === "GET /api/wallpaper/mottos") {
      const dir = mottoDir();
      try {
        const names = fs.readdirSync(dir).filter((n) => safeMottoName(n)).sort();
        return sendJSON(res, 200, { folder: dir, names });
      } catch { return sendJSON(res, 200, { folder: dir, names: [], missing: true }); }
    }
    if (route === "GET /api/wallpaper/motto") {
      const name = safeMottoName(url.searchParams.get("name") || "");
      if (!name) return sendJSON(res, 400, { error: "Not a motto file name." });
      const dir = mottoDir(), file = path.join(dir, name);
      if (path.dirname(file) !== dir || !fs.existsSync(file)) return sendJSON(res, 404, { error: "No such motto." });
      res.writeHead(200, { "Content-Type": IMAGE_TYPES[path.extname(name).toLowerCase()], "Cache-Control": "no-store" });
      return void fs.createReadStream(file).pipe(res);
    }
    if (route === "POST /api/wallpaper/frame") {
      let buf: Buffer;
      try { buf = await readBinary(req, 80e6); } catch { return sendJSON(res, 413, { error: "Picture too large." }); }
      if (buf.length < 8 || buf.readUInt32BE(0) !== 0x89504e47) return sendJSON(res, 400, { error: "Expected a PNG picture." });
      const dir = path.join(opts.dataDir, "wallpaper");
      fs.mkdirSync(dir, { recursive: true });
      // Windows only notices a new wallpaper if the file name changes, so alternate between two names (and keep no others).
      const prev = fs.readdirSync(dir).filter((n) => /^sky-[ab]\.png$/.test(n)).map((n) => ({ n, t: fs.statSync(path.join(dir, n)).mtimeMs })).sort((a, b) => b.t - a.t);
      const name = prev[0]?.n === "sky-a.png" ? "sky-b.png" : "sky-a.png";
      // 5.1: the city's and valley's old pictures go (the new name has already taken over as the wallpaper by the time this runs again).
      for (const old of fs.readdirSync(dir).filter((n) => /^valley-[ab]\.png$/.test(n))) { try { fs.unlinkSync(path.join(dir, old)); } catch { /* still in use: next time */ } }
      const file = path.join(dir, name);
      fs.writeFileSync(file, buf);
      return sendJSON(res, 200, { file });
    }

    if (route === "GET /api/desktop/wallpaper" || route === "POST /api/desktop/wallpaper") {
      if (!opts.desktop?.wallpaper) return sendJSON(res, 404, { error: "The wallpaper works in the Praxis desktop app." });
      let body: v.InferOutput<typeof B.WallpaperBody> | null = { action: "state" };
      if (req.method === "POST") { body = await bodyOf(B.WallpaperBody); if (!body) return; }
      try { return sendJSON(res, 200, await opts.desktop.wallpaper(body.action, body.folder)); }
      catch (e) { return sendJSON(res, 500, { error: (e as Error).message }); }
    }
    if (route === "GET /api/desktop/taskbar") {
      if (!opts.desktop?.taskbarDark) return sendJSON(res, 404, { error: "Only in the desktop app." });
      return sendJSON(res, 200, { dark: !!opts.desktop.taskbarDark() });
    }
    if (route === "POST /api/desktop/tray") {
      if (!opts.desktop?.trayDial) return sendJSON(res, 404, { error: "Only in the desktop app." });
      const body = await bodyOf(B.TrayBody); if (!body) return;
      opts.desktop.trayDial(body.img16, body.img32, body.tip || "Praxis");
      return sendJSON(res, 200, { ok: true });
    }

    if (route === "POST /api/desktop/mini-fit") {
      if (!opts.desktop?.miniFit) return sendJSON(res, 404, { error: "Only in the desktop app." });
      const body = await bodyOf(B.MiniFitBody); if (!body) return;
      if (body.height !== undefined) opts.desktop.miniFit(Math.round(body.height));
      return sendJSON(res, 200, { ok: true });
    }

    if (route === "POST /api/token") {
      const body = await bodyOf(B.TokenBody); if (!body) return;
      const clean = (body.token || "").trim();
      if (!/^[A-Za-z0-9]{20,80}$/.test(clean)) return sendJSON(res, 400, { error: "That doesn't look like a Todoist API token." });
      const check = await todoist("GET", "/user", clean);
      if (check.status !== 200) return sendJSON(res, 401, { error: "Todoist didn't accept that token. Double-check you copied all of it." });
      store.setToken(clean);
      return sendJSON(res, 200, { connected: true });
    }
    if (route === "DELETE /api/token") { store.setToken(null); return sendJSON(res, 200, { connected: false }); }

    if (route === "POST /api/claude/key") {
      const body = await bodyOf(B.KeyBody); if (!body) return;
      const key = (body.key || "").trim();
      if (!looksLikeKey(key)) return sendJSON(res, 400, { error: "That doesn't look like an Anthropic API key (it starts with sk-ant-)." });
      try { await verifyKey(key); } catch (e) { return sendJSON(res, (e as ClaudeError).status || 400, { error: (e as Error).message }); }
      store.setClaudeKey(key);
      return sendJSON(res, 200, { claude: true });
    }
    if (route === "DELETE /api/claude/key") { store.setClaudeKey(null); return sendJSON(res, 200, { claude: false }); }
    if (route === "POST /api/claude/steps" || route === "POST /api/claude/backlog" || route === "POST /api/claude/tiny") {
      const a = await auth();
      if (!a) return sendJSON(res, 401, { error: NO_AUTH });
      const body = await bodyOf(B.ClaudeTasksBody); if (!body) return;
      const today = body.today || new Date().toDateString();
      try {
        if (route.endsWith("tiny")) return sendJSON(res, 200, await tinyVersions(a, body.tasks, today));
        return sendJSON(res, 200, route.endsWith("steps") ? await firstSteps(a, body.tasks, today) : await reviewBacklog(a, body.tasks, today));
      } catch (e) { return sendJSON(res, e instanceof ClaudeError ? e.status : 500, { error: (e as Error).message }); }
    }
    if (route === "POST /api/claude/motto-tags") {
      const a = await auth();
      if (!a) return sendJSON(res, 401, { error: NO_AUTH });
      const body = await bodyOf(B.MottoTagsBody); if (!body) return;
      const names = body.names.filter((n) => safeMottoName(n));
      if (!names.length) return sendJSON(res, 200, { tags: {} });
      try { return sendJSON(res, 200, { tags: await tagMottos(a, names) }); }
      catch (e) { const err = e as ClaudeError; return sendJSON(res, err.status || 502, { error: err.message }); }
    }
    if (route === "POST /api/claude/legend" || route === "POST /api/claude/letter") {
      const a = await auth();
      if (!a) return sendJSON(res, 401, { error: NO_AUTH });
      const num = (n: number | undefined) => (n === undefined ? 0 : Math.max(0, Math.min(10000, Math.round(n))));
      try {
        if (route === "POST /api/claude/legend") {
          const body = await bodyOf(B.LegendBody); if (!body) return;
          if (!body.name) return sendJSON(res, 400, { error: "Missing name" });
          return sendJSON(res, 200, { legend: await writeLegend(a, { name: body.name, steps: body.steps.filter(Boolean), days: num(body.days) }) });
        }
        const body = await bodyOf(B.LetterBody); if (!body) return;
        const projects = body.projects.map((p) => ({ name: p.name || "", lit: num(p.lit), finished: !!p.finished })).filter((p) => p.name);
        return sendJSON(res, 200, await writeLetter(a, { week: body.week || "", done: body.done.filter(Boolean), kept: num(body.kept), committedDays: num(body.committedDays), projects, busiest: body.busiest || undefined, total: num(body.total) }));
      } catch (e) { const err = e as ClaudeError; return sendJSON(res, err.status || 502, { error: err.message }); }
    }
    if (route === "POST /api/claude/constellation" || route === "POST /api/claude/unstick") {
      const a = await auth();
      if (!a) return sendJSON(res, 401, { error: NO_AUTH });
      try {
        if (route.endsWith("constellation")) {
          const body = await bodyOf(B.ConstellationBody); if (!body) return;
          const goal = body.goal?.trim();
          if (!goal) return sendJSON(res, 400, { error: "Describe the goal first." });
          return sendJSON(res, 200, await drawConstellation(a, { goal, notes: body.notes, deadline: body.deadline, area: body.area, today: body.today || new Date().toDateString() }));
        }
        const body = await bodyOf(B.UnstickBody); if (!body) return;
        const task = body.task?.trim();
        if (!task) return sendJSON(res, 400, { error: "Which task?" });
        return sendJSON(res, 200, await nextMove(a, { task, notes: body.notes, project: body.project, tried: body.tried, minutesIn: body.minutesIn || 0, today: body.today || new Date().toDateString() }));
      } catch (e) { return sendJSON(res, e instanceof ClaudeError ? e.status : 500, { error: (e as Error).message }); }
    }
    if (route === "POST /api/claude/command") {
      const a = await auth();
      if (!a) return sendJSON(res, 401, { error: NO_AUTH });
      const body = await bodyOf(B.CommandBody); if (!body) return;
      const text = (body.text || "").trim();
      if (!text) return sendJSON(res, 400, { error: "Type what you'd like to do." });
      try { return sendJSON(res, 200, await readCommand(a, { text, tasks: body.tasks, now: body.now || "", today: body.today || new Date().toDateString() })); }
      catch (e) { return sendJSON(res, e instanceof ClaudeError ? e.status : 500, { error: (e as Error).message }); }
    }
    if (route === "POST /api/claude/sort") {
      const a = await auth();
      if (!a) return sendJSON(res, 401, { error: NO_AUTH });
      // Big enough for 20,000 characters of brain dump plus 80 Inbox tasks and every project.
      const body = await bodyOf(B.SortBody, 2e6); if (!body) return;
      const c: SortContext = { ...body, inbox: body.inbox?.map((t) => ({ ...t, description: t.description ?? undefined, project: t.project ?? undefined })),
        projects: body.projects.map((p) => ({ ...p, area: p.area ?? undefined })) };
      try { return sendJSON(res, 200, await sortDump(a, c)); }
      catch (e) { return sendJSON(res, e instanceof ClaudeError ? e.status : 500, { error: (e as Error).message }); }
    }

    // The combined app: one route for every operation of Arete's engine (arete/src/main/ops.ts), named in the path,
    // with { args } as the body. Answers 404 while the switch is off; look-only refuses every change with 403.
    // Calls go one way: Praxis asks and tells the engine, which reads nothing of Praxis's but what it is handed here.
    // The engine's change counter comes with its mode: the window reads Arete's side again when it moves.
    if (route === "GET /api/arete/engine") {
      const mode = areteMode();
      // An open look-only engine copies Arete's data again here when the installed Arete has saved since; a moved-in
      // one taken back in Arete ("Use Arete again") goes back to look-only here too.
      if (mode !== "off" && opts.arete && areteOpen) await areteEngine(opts.arete, mode).catch(() => undefined);
      const setting = store.readConfig().combined, own = setting === "on" && !process.env.PRAXIS_COMBINED ? areteOwner() : null;
      const movedIn = own ? (own.owner === "praxis" ? "in" : own.owner === "arete" && own.why === "taken-back" ? "taken-back" : "waiting") : null;
      if (mode === "on" && setting === "on" && !process.env.PRAXIS_COMBINED && opts.arete?.keys?.available() && !keysAsked) {
        await areteEngine(opts.arete, "on").then(askForKeys).catch(() => log("Arete: couldn't ask for the keys"));
      }
      const fromEnv = !!process.env.PRAXIS_COMBINED;
      const offer = mode === "look" && !fromEnv && setting !== "on" && moveInOffered(opts.dataDir, areteSource());
      return sendJSON(res, 200, { mode, changes: areteBase + (areteOpen?.changes() ?? 0), engine: areteOpen?.info ?? null,
        ...(movedIn ? { movedIn } : {}), ...(fromEnv ? { fromEnv } : {}), ...(offer ? { offer } : {}) });
    }
    // 6.1: the keys, from the Arete that stepped aside (Arete 0.35, in its main process): only with the token Praxis
    // asked with, only the keys it asked for, never over a key already here. Kept in Praxis's own key vault.
    if (route === "POST /api/arete/keys") {
      const body = await bodyOf(B.AreteKeysBody, 50_000); if (!body) return;
      const ask = keysAsk;
      const same = !!ask && ask.token.length === body.token.length && crypto.timingSafeEqual(Buffer.from(ask.token), Buffer.from(body.token));
      if (!ask || !same || !opts.arete || areteMode() !== "on") return sendJSON(res, 403, { error: "Praxis didn't ask for these." });
      keysAsk = null;
      clearKeysAsk(opts.dataDir);
      try {
        const engine = await areteEngine(opts.arete, "on");
        // Each key on its own (one that won't save never stops the rest), the Withings sign-in token included.
        const { saved, failed } = engine.keepKeys(body.keys, ask.want);
        log(`Arete: ${saved.length} key${saved.length === 1 ? "" : "s"} handed over by the Arete on this computer${failed.length ? `; couldn't keep ${failed.join(", ")}` : ""}`);
        // Some didn't keep: ask again on the next look, with a new one-time token.
        if (failed.length) keysAsked = false;
        return sendJSON(res, failed.length && !saved.length ? 422 : 200, { saved: saved.length, failed: failed.length });
      } catch {
        keysAsked = false;
        log("Arete: keys handed over couldn't be kept");
        return sendJSON(res, 422, { error: "Praxis couldn't keep those keys." });
      }
    }
    // Moving in (Settings > Arete in Praxis): each call is one step, safe to repeat. It asks the installed Arete to step
    // aside (Praxis's claim) and, once it has, copies Arete's data in (keys stay behind) and turns the switch on. "back"
    // hands Arete its writes back from here: the claim goes, and Praxis only looks.
    if (route === "POST /api/arete/move-in") {
      if (!opts.arete) return sendJSON(res, 404, { error: "Arete's engine is off in this Praxis." });
      if (process.env.PRAXIS_COMBINED) return sendJSON(res, 409, { error: "This Praxis's switch is set where it starts (PRAXIS_COMBINED)." });
      const body = await bodyOf(B.MoveInBody); if (!body) return;
      if (body.action === "back") {
        fs.rmSync(claimFile(opts.dataDir), { force: true });
        store.writeConfig({ ...store.readConfig(), combined: "look" });
        log("Arete: handed back to Arete");
        return sendJSON(res, 200, { state: "back" });
      }
      // Moving in again after "Use Arete again": Arete's data has moved on since, so it is copied in anew once Arete
      // steps aside; until then Praxis only looks.
      if (ownerNow(opts.dataDir, areteSource()).owner === "arete" && store.readConfig().combined === "on") {
        store.writeConfig({ ...store.readConfig(), combined: "look" });
      }
      const step = moveInStep(opts.dataDir, areteSource(), opts.appVersion || "0.0.0");
      if (step.state !== "ready" || store.readConfig().combined === "on") return sendJSON(res, 200, step);
      try {
        // Whatever engine is open (look-only, most likely) closes first, so nothing holds the folder being replaced.
        if (areteOpen) { areteBase += areteOpen.changes() + 1; areteOpen.close(); areteOpen = null; arete = null; }
        const { moveAreteData } = await import("./arete");
        const copied = moveAreteData(areteSource(), opts.dataDir);
        store.writeConfig({ ...store.readConfig(), combined: "on" });
        log(`Arete: moved in (${copied ? "Arete's data copied" : "nothing to copy, starting fresh"})`);
        return sendJSON(res, 200, { state: "done", copied });
      } catch (e) {
        log(`Arete: moving in failed (${(e as NodeJS.ErrnoException)?.code || (e as Error)?.name || "error"})`);
        return sendJSON(res, 500, { error: "Arete's data couldn't be copied into Praxis. Nothing changed in Arete; try again." });
      }
    }
    const opName = req.method === "POST" ? opNameOf(url.pathname) : null;
    if (opName) {
      const mode = areteMode();
      if (mode === "off" || !opts.arete) return sendJSON(res, 404, { error: "Arete's engine is off in this Praxis." });
      const body = await bodyOf(B.AreteOpBody); if (!body) return;
      let engine: AreteEngine;
      try { engine = await areteEngine(opts.arete, mode); }
      catch (e) {
        // Only the kind of failure: the message can hold a path with your name in it.
        log(`Arete's engine didn't start (${(e as NodeJS.ErrnoException)?.code || (e as Error)?.name || "error"})`);
        return sendJSON(res, 503, { error: "Arete's data couldn't be opened." });
      }
      try { return sendJSON(res, 200, { value: await engine.call(opName, body.args, mode === "look") }); }
      catch (e) {
        const refused = engine.refused(e);
        // Arete's operations explain a failure in plain words, for the page; the log gets only which one failed.
        log(`Arete's ${opName} ${refused ? `refused (${refused})` : "failed"}`);
        return sendJSON(res, refused ?? 422, { error: (e as Error)?.message || "That didn't work." });
      }
    }

    // 5.3: the bridge to Arete. GET reads Arete's file (the window checks it); POST writes Praxis's.
    if (route === "GET /api/arete") return sendJSON(res, 200, { bridge: !!bridge, arete: bridge ? readArete(bridge) : null });
    if (route === "POST /api/arete") {
      if (!bridge) return sendJSON(res, 200, { written: false });
      let body: unknown;
      try { body = JSON.parse(await readBody(req, 200_000)); } catch { return sendJSON(res, 400, { error: "Invalid JSON" }); }
      if (!body || typeof body !== "object" || Array.isArray(body) || (body as { app?: unknown }).app !== "praxis") return sendJSON(res, 400, { error: "Not Praxis's bridge file" });
      try { return sendJSON(res, 200, { written: writePraxis(bridge, body as Record<string, unknown>) }); }
      catch (e) { return sendJSON(res, 500, { error: (e as Error).message }); }
    }

    // 5.14: backups. GET is the folder, the last copy and the copies there are; POST chooses the folder or makes a copy now.
    if (route === "GET /api/backup") return sendJSON(res, 200, { ...backups.state(), desktop: !!opts.desktop?.relaunch, canPick: !!opts.desktop?.pickFolder });
    if (route === "POST /api/backup") {
      const body = await bodyOf(B.BackupBody); if (!body) return;
      try {
        if (body.action === "pick-folder") {
          if (!opts.desktop?.pickFolder) return sendJSON(res, 404, { error: "Only in the desktop app." });
          const picked = await opts.desktop.pickFolder("Where to keep Praxis's backups", backups.state().folder || undefined);
          // 5.19: a folder holding a newer copy from your other computer: offer it before copying this one's data over it.
          if (picked) { backups.setFolder(picked); if (!backups.pending()) backups.run(); }
        } else if (body.action === "folder") {
          const f = (body.folder || "").trim();
          backups.setFolder(f || null);
          if (f && !backups.pending()) backups.run();
        } else if (body.action === "keep") {
          backups.keepThisData();
          backups.run();
        } else if (body.action === "now") {
          const r = backups.run();
          if (!r.ok) return sendJSON(res, 400, { error: r.error });
        }
        return sendJSON(res, 200, backups.state());
      } catch (e) { return sendJSON(res, 400, { error: (e as Error).message }); }
    }
    // Restoring replaces your settings and history with a copy's, so it needs the word typed, not just a click.
    if (route === "POST /api/backup/restore") {
      const body = await bodyOf(B.RestoreBody); if (!body) return;
      if ((body.confirm || "").trim().toLowerCase() !== RESTORE_WORD) return sendJSON(res, 400, { error: `Type ${RESTORE_WORD} to confirm.` });
      if (restoring) return sendJSON(res, 409, { error: "Already restoring." });
      restoring = true;
      try {
        const r = backups.restore(body.name || "");
        const relaunch = opts.desktop?.relaunch;
        if (relaunch) setTimeout(relaunch, 300);   // the store stays held until Praxis restarts
        else { store.hold(false); restoring = false; }
        return sendJSON(res, 200, { restored: true, restarting: !!relaunch, safetyCopy: r.safetyCopy });
      } catch (e) { restoring = false; return sendJSON(res, 400, { error: (e as Error).message }); }
    }

    // 5.10: your Obsidian vault. GET finds the hobby notes (in the vault you're typing in Settings, or the saved one);
    // POST puts an answered session in a note's Practice log. Only the saved vault is ever written to.
    if (route === "GET /api/vault/hubs") {
      const saved = (store.readConfig() as { vault?: VaultCfg }).vault;
      const p = String(url.searchParams.get("path") || saved?.path || "").trim().slice(0, 500);
      const bad = checkVault(p);
      if (bad) return sendJSON(res, 200, { ok: false, error: bad });
      try { return sendJSON(res, 200, { ok: true, hubs: findHubs(p, saved?.path === p ? saved.notes : []) }); }
      catch (e) { return sendJSON(res, 200, { ok: false, error: (e as Error).message }); }
    }
    // 5.11: what to try next, per hobby note; ticking one off; and a captured thought or link into the vault's Inbox.
    if (route === "GET /api/vault/tries") {
      const v = (store.readConfig() as { vault?: VaultCfg }).vault;
      if (!v?.path || checkVault(v.path)) return sendJSON(res, 200, { tries: {} });
      const out: Record<string, { file: string; text: string }[]> = {};
      for (const n of v.notes || []) { try { const t = tries(v.path, n.note); if (t.length) out[n.note] = t; } catch { /* a note that's gone: nothing to try */ } }
      return sendJSON(res, 200, { tries: out });
    }
    if (route === "POST /api/vault/tick" || route === "POST /api/vault/capture") {
      const v = (store.readConfig() as { vault?: VaultCfg }).vault;
      const bad = !v?.path ? "Set your Obsidian vault in Planner settings first (Notes in Obsidian)." : checkVault(v.path);
      if (bad || !v) return sendJSON(res, 400, { error: bad });
      const body = await bodyOf(B.VaultTextBody, 50_000); if (!body) return;
      const text = body.text;
      if (!text.trim()) return sendJSON(res, 400, { error: "Nothing to save." });
      try {
        if (route === "POST /api/vault/capture") return sendJSON(res, 200, { note: capture(v.path, text) });
        const file = body.file || "";
        // Only notes in a hobby's own folder.
        if (!(v.notes || []).some((n) => n.note.split("/")[0] === file.split("/")[0])) return sendJSON(res, 400, { error: "Not one of your hobby notes." });
        return sendJSON(res, 200, { ticked: tickTry(v.path, file, text) });
      } catch (e) { return sendJSON(res, 400, { error: (e as Error).message }); }
    }
    if (route === "POST /api/vault/log") {
      const vc = (store.readConfig() as { vault?: VaultCfg }).vault;
      if (!vc?.path || checkVault(vc.path)) return sendJSON(res, 200, { written: false });
      const body = await bodyOf(B.VaultLogBody, 20_000); if (!body) return;
      const s = body.session, note = body.note, minutes = s.minutes;
      if (!vc.notes?.some((n) => n.note === note)) return sendJSON(res, 400, { error: "Not one of your hobby notes." });
      try {
        const session: Session = { date: s.date, title: s.title, outcome: s.outcome,
          minutes: minutes !== undefined && minutes > 0 && minutes < 1440 ? Math.round(minutes) : null, ...(s.note?.trim() ? { note: s.note } : {}) };
        return sendJSON(res, 200, { written: logSession(vc.path, note, session) });
      } catch (e) { return sendJSON(res, 400, { error: (e as Error).message }); }
    }

    // 5.16: a window reporting an error it didn't catch (or a blocked load). Scrubbed before it's written.
    if (route === "POST /api/errors") {
      let body: unknown;
      try { body = JSON.parse(await readBody(req, 64e3)); } catch { return sendJSON(res, 400, { error: "Invalid JSON" }); }
      const r = readReport(body);
      if (!r || r.kind === "main" || r.kind === "server") return sendJSON(res, 400, { error: "Not an error report." });
      return sendJSON(res, 200, { written: errors.record(r) });
    }
    if (route === "GET /api/config") return sendJSON(res, 200, store.readConfig());
    // 4.3: what someone helping you needs to see, and nothing private: no tokens or keys (they're in .env, never read here),
    // no calendar links, no task titles, no letters. Settings that are about how Praxis behaves, counts for the rest, and the log's tail.
    if (route === "GET /api/diagnostics") {
      const c = store.readConfig() as Record<string, unknown>;
      const count = (k: string) => { const v = c[k]; return Array.isArray(v) ? v.length : v && typeof v === "object" ? Object.keys(v).length : 0; };
      const { healNote: _h, ...planner } = (c.planner || {}) as Record<string, unknown>;
      const { bag: _b, tags: _t, ...wallpaper } = (c.wallpaper || {}) as Record<string, unknown>;
      const sky = c.sky as { cons?: Record<string, { finished?: string; rest?: string }> } | undefined;
      let log: string[] = [];
      try { log = fs.readFileSync(path.join(opts.dataDir, "praxis.log"), "utf8").split(/\r?\n/).filter(Boolean).slice(-200); } catch { /* no log outside the desktop app */ }
      return sendJSON(res, 200, {
        platform: `${process.platform} ${process.arch}`, node: process.version, desktop: !!opts.desktop,
        connected: Boolean(store.getToken()), claude: provider(),
        settings: { configVersion: c.configVersion ?? null, planner, ui: c.ui ?? null, reminders: c.reminders ?? null, wallpaper, lastOpen: c.lastOpen ?? null, lastSeenVersion: c.lastSeenVersion ?? null },
        settingsBytes: JSON.stringify(c).length,
        backup: (() => { const b = backups.state(); return { folderSet: !!b.folder, lastAt: b.lastAt ? new Date(b.lastAt).toISOString() : null, failing: !!b.lastError, copies: b.backups.length }; })(),
        counts: { areas: count("areas"), calendars: count("calendars"), historyDays: count("history"), samples: count("samples"), letters: count("letters"), reviews: count("reviews"), ideas: count("ideas"), tiny: count("tiny"),
          projects: Object.values(sky?.cons || {}).filter((x) => !x.finished).length, resting: Object.values(sky?.cons || {}).filter((x) => x.rest && !x.finished).length },
        errors: errors.summary(),
        log,
      });
    }
    if (route === "POST /api/config/patch") {
      // 5.6: a window sends only the parts it changed; everything else stays as it is on disk.
      let body: unknown, text: string;
      try { text = await readBody(req, CONFIG_LIMIT); } catch { return sendJSON(res, 413, { error: "Settings too large to save" }); }
      try { body = JSON.parse(text); } catch { return sendJSON(res, 400, { error: "Invalid JSON" }); }
      const p = check(B.ConfigPatchBody, body);
      if (!p.ok) { log(`Refused ${route}: ${p.error}`); return sendJSON(res, 400, { error: "A settings patch needs set (an object) and unset (a list)" }); }
      const next = applyConfigPatch(store.readConfig() as Record<string, unknown>, { set: p.value.set ?? undefined, unset: p.value.unset ?? undefined });
      store.writeConfig(next as Parameters<typeof store.writeConfig>[0]);
      return sendJSON(res, 200, next);
    }
    if (route === "POST /api/config") {
      // 5.1.1: the settings grow with your history (records, traces, stardust, the sky). They used to be capped at 1 MB here,
      // and past that every save failed quietly: a reminder's Done recorded nothing and never ticked the task off.
      let cfg: unknown, text: string;
      try { text = await readBody(req, CONFIG_LIMIT); } catch { return sendJSON(res, 413, { error: "Settings too large to save" }); }
      try { cfg = JSON.parse(text); } catch { return sendJSON(res, 400, { error: "Invalid JSON" }); }
      if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) return sendJSON(res, 400, { error: "Settings must be an object" });
      const next = mergeIncomingConfig(store.readConfig() as Record<string, unknown>, cfg as Record<string, unknown>);
      store.writeConfig(next as Parameters<typeof store.writeConfig>[0]);
      return sendJSON(res, 200, next);
    }

    if (route === "GET /api/calendar") {
      const from = Date.parse(url.searchParams.get("from") || ""), to = Date.parse(url.searchParams.get("to") || "");
      if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from || to - from > 62 * 86400000) {
        return sendJSON(res, 400, { error: "from/to must be a valid range of at most 62 days" });
      }
      const cals = store.readConfig().calendars || [];
      const result = await eventsForRange(cals, from, to, url.searchParams.get("refresh") === "1");
      return sendJSON(res, 200, { ...result, calendars: cals.filter((c) => c.enabled !== false).length });
    }
    if (route === "POST /api/calendar/test") {
      const body = await bodyOf(B.CalendarTestBody); if (!body) return;
      try { return sendJSON(res, 200, await testCalendar(body.url)); } catch (e) { return sendJSON(res, 400, { error: (e as Error).message }); }
    }

    if (url.pathname.startsWith("/api/todoist/")) {
      const token = store.getToken();
      if (!token) return sendJSON(res, 401, { error: "Not connected to Todoist yet." });
      // Only the Todoist endpoints and sync commands Praxis uses (src/domain/todoistRelay.ts); the rest never leaves this machine.
      const sub = url.pathname.slice("/api/todoist".length);
      const route = relayRoute(req.method || "", sub, url.search);
      if (!route.ok) { log(`Todoist relay refused ${req.method} ${sub}: ${route.error}`); return sendJSON(res, route.status, { error: route.error }); }
      const body = req.method === "POST" ? await readBody(req) : undefined;
      const checked = checkRelayBody(sub, body || "");
      if (!checked.ok) { log(`Todoist relay refused ${req.method} ${sub}: ${checked.error}`); return sendJSON(res, 400, { error: checked.error }); }
      const r = await todoist(req.method!, route.path, token, body || undefined);
      res.writeHead(r.status, { "Content-Type": r.type, "Cache-Control": "no-store" });
      return res.end(r.text);
    }
    return sendJSON(res, 404, { error: "Not found" });
  }

  function serveStatic(res: http.ServerResponse, url: URL) {
    const rel = url.pathname === "/" ? "index.html" : decodeURIComponent(url.pathname);
    const filePath = path.normalize(path.join(staticDir, rel));
    if (!filePath.startsWith(staticDir + path.sep) && filePath !== staticDir) return sendJSON(res, 403, { error: "Forbidden" });
    fs.readFile(filePath, (err, data) => {
      if (err) { res.writeHead(404, { "Content-Type": "text/plain" }); return res.end("Not found"); }
      res.writeHead(200, { "Content-Type": MIME[path.extname(filePath)] || "application/octet-stream", "Cache-Control": "no-cache",
        "Content-Security-Policy": CSP, "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" });
      res.end(data);
    });
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
    try {
      if (url.pathname.startsWith("/api/")) return await handleApi(req, res, url);
      serveStatic(res, url);
    } catch (e) {
      console.error(e);
      // Being offline isn't a bug; anything else that got this far is.
      if (!(e instanceof TypeError && /fetch failed/i.test(e.message))) errors.recordError("server", e, `${req.method} ${url.pathname.startsWith("/api/todoist/") ? "/api/todoist/…" : url.pathname}`);
      if (!res.headersSent) sendJSON(res, 502, { error: "Couldn't reach Todoist. Are you online?" });
    }
  });

  /** Listen on 127.0.0.1, trying `port` first and the next few ports if it's taken. Resolves to the port used. */
  function listen(port: number, attempts = 10): Promise<number> {
    return new Promise((resolve, reject) => {
      const tryPort = (p: number, left: number) => {
        server.once("error", (e: NodeJS.ErrnoException) => {
          if (e.code === "EADDRINUSE" && left > 0) tryPort(p + 1, left - 1);
          else reject(e);
        });
        server.listen(p, "127.0.0.1", () => resolve((server.address() as { port: number }).port));
      };
      tryPort(port, attempts);
    });
  }

  /** Stops the server and saves Arete's engine now, if it ran (the desktop app calls this on quit). */
  function close(): void {
    server.close();
    areteOpen?.close();
  }

  return { server, listen, store, errors, close };
}
