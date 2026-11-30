// 5.10 Answered sessions go into the hobby's note in your Obsidian vault (domain/vault.ts; the server writes the file).
import { api } from "../lib/api";
import { ymd } from "../lib/dates";
import { plain } from "../lib/text";
import type { Config, Project } from "../lib/types";
import type { EndedBlock, Outcome } from "../domain/actuals";
import { noteFor, type TryItem } from "../domain/vault";
import { useQuery } from "@tanstack/react-query";
import { useConfig, useStatus } from "./queries";
import type { Task } from "../lib/types";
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

// ---------- 5.11: what to try next ----------
const TRIES = ["vault-tries"] as const;
type Tries = { tries: Record<string, TryItem[]> };

/** Keeps each hobby's "What to try" list fresh (every two minutes, and when the window comes back). */
export function useVaultTries() {
  const connected = !!useStatus().data?.connected;
  const vault = useConfig(connected).data?.vault;
  return useQuery({ queryKey: TRIES, enabled: !!vault?.path && !!vault.notes?.length, staleTime: 60_000, refetchInterval: 120_000, refetchOnWindowFocus: true,
    queryFn: () => api<Tries>("/api/vault/tries") });
}

/** The next thing to try for a task's hobby (the top unchecked item in its notes), or null. */
export function nextTry(t: Task): TryItem | null {
  const config = queryClient.getQueryData<Config>(qk.config);
  const projects = new Map((queryClient.getQueryData<Project[]>(qk.projects) || []).map((p) => [p.id, p.name]));
  const note = noteFor(t, config?.vault, projects.get(t.project_id) || "");
  return (note && queryClient.getQueryData<Tries>(TRIES)?.tries?.[note]?.[0]) || null;
}

/** Tick it off in the note. False when it had changed there meanwhile. */
export async function tickTry(item: TryItem): Promise<boolean> {
  const r = await api<{ ticked: boolean }>("/api/vault/tick", { method: "POST", body: item });
  void queryClient.invalidateQueries({ queryKey: TRIES });
  return r.ticked;
}

/** A thought or link into the vault's Inbox folder. Returns the new note's path in the vault. */
export const captureToVault = async (text: string) => (await api<{ note: string }>("/api/vault/capture", { method: "POST", body: { text } })).note;
