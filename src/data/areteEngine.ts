// The combined app: calls to Arete's engine inside Praxis's server (server/arete.ts, POST /api/arete/op/<name>), typed
// from the API Arete's own window uses (arete/src/shared/types.ts AreteApi), so a call here and the operation it reaches
// can't drift apart. Only while the combined switch is on (src/domain/combined.ts); off, every call fails with a 404.
import type { AreteApi } from "../../arete/src/shared/types";
import type { OpName } from "../../arete/src/shared/ipcArgs";
import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import type { CombinedMode } from "../domain/combined";
import { queryClient } from "./queries";

/** Runs one of Arete's operations with its arguments; resolves to what the operation answers. */
export async function areteOp<K extends OpName>(name: K, ...args: Parameters<AreteApi[K]>): Promise<Awaited<ReturnType<AreteApi[K]>>> {
  const r = await api<{ value?: Awaited<ReturnType<AreteApi[K]>> }>(`/api/arete/op/${name}`, { method: "POST", body: { args } });
  return r.value as Awaited<ReturnType<AreteApi[K]>>;
}

/** The engine's state: off, look-only or on in this Praxis, and its change counter (read Arete's side again when it moves). */
export interface AreteEngineState {
  mode: CombinedMode;
  changes: number;
  /** Once the engine has started: look-only (on a copy of the installed Arete's data), and whether that copy found any. */
  engine?: { lookOnly: boolean; found: boolean } | null;
}
export const areteEngineState = (): Promise<AreteEngineState> => api<AreteEngineState>("/api/arete/engine");

/** Where the window keeps the engine's state (src/data/arete.ts reads it with Arete's side, and watches the counter). */
export const ENGINE_KEY = ["areteEngine"] as const;
/**
 * Whether Arete's engine answers here directly (the combined switch "on"), as last read: then there are no bridge files,
 * and Praxis asks and tells the engine instead. Off and look-only, the files work as before.
 */
export const engineOn = (): boolean => queryClient.getQueryData<AreteEngineState>(ENGINE_KEY)?.mode === "on";

/** Whether the engine is off, look-only or on in this Praxis. */
export const areteEngineMode = async (): Promise<CombinedMode> => (await areteEngineState()).mode;


/**
 * The combined switch as the window last read it, kept fresh: off, look-only or on. Progress becomes Arete's sections
 * when it isn't off. Also the engine's change counter, which moves whenever Arete's side should be read again.
 */
export function useAreteEngine(enabled = true): AreteEngineState {
  const q = useQuery({ queryKey: ENGINE_KEY, queryFn: areteEngineState, enabled, staleTime: 10_000, retry: false,
    // Off, the setting changes only from Settings (which reads it again); the counter matters only while the engine runs.
    refetchInterval: (query) => (query.state.data?.mode ?? "off") === "off" ? 5 * 60_000 : 15_000 });
  return q.data ?? { mode: "off", changes: 0 };
}
