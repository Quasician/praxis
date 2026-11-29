// 5.10 Answered sessions go into the hobby's note in your Obsidian vault (domain/vault.ts; the server writes the file).
import { api } from "../lib/api";
import { ymd } from "../lib/dates";
import { plain } from "../lib/text";
import type { Config, Project } from "../lib/types";
import type { EndedBlock, Outcome } from "../domain/actuals";
import { noteFor } from "../domain/vault";
import { queryClient, qk } from "./queries";

// One line per block a day: later answers (the real minutes, where you left off) update it.
const seen = new Map<string, { minutes: number | null; note?: string }>();

/** Done or partly: put the session in its hobby note's Practice log. Quiet when there's no vault or no matching note. */
export function logToVault(b: EndedBlock, o: Outcome, minutes?: number, note?: string) {
  if (o !== "done" && o !== "partly") return;
  const config = queryClient.getQueryData<Config>(qk.config);
  const projects = new Map((queryClient.getQueryData<Project[]>(qk.projects) || []).map((p) => [p.id, p.name]));
  const target = noteFor(b.task, config?.vault, projects.get(b.task.project_id) || "");
  if (!target) return;
  const date = ymd(new Date(b.start)), key = `${date}|${b.id}`;
  const prev = seen.get(key) || { minutes: b.min };
  const cur = { minutes: minutes ?? prev.minutes, note: note ?? prev.note };
  seen.set(key, cur);
  void api("/api/vault/log", { method: "POST", body: { note: target, session: { date, title: plain(b.title), outcome: o, minutes: cur.minutes, ...(cur.note ? { note: cur.note } : {}) } } }).catch(() => undefined);
}
