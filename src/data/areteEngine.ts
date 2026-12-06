// Calls to Arete's engine inside Praxis's server (server/arete.ts, POST /api/arete/op/<name>), typed from the API Arete's
// pages use (arete/src/shared/types.ts AreteApi), so a call here and the operation it reaches can't drift apart. With the
// engine off (PRAXIS_COMBINED=off, src/domain/combined.ts), every call fails with a 404.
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

/** The engine's state: off or on in this Praxis, and its change counter (read Arete's side again when it moves). */
export interface AreteEngineState {
  mode: CombinedMode;
  changes: number;
  /** Once the engine has started: whether Arete's data was there, and whether it was just copied in from the Arete app. */
  engine?: { found: boolean; imported: boolean } | null;
}
export const areteEngineState = (): Promise<AreteEngineState> => api<AreteEngineState>("/api/arete/engine");

/** Where the window keeps the engine's state (src/data/arete.ts reads it with Arete's side, and watches the counter). */
export const ENGINE_KEY = ["areteEngine"] as const;
/** Whether Arete's engine answers here, as last read. */
export const engineOn = (): boolean => queryClient.getQueryData<AreteEngineState>(ENGINE_KEY)?.mode === "on";

/** Whether the engine is off or on in this Praxis. */
export const areteEngineMode = async (): Promise<CombinedMode> => (await areteEngineState()).mode;


/**
 * Whether Arete's engine runs, as the window last read it, kept fresh: Progress holds Arete's sections when it does. Also
 * the engine's change counter, which moves whenever Arete's side should be read again.
 */
export function useAreteEngine(enabled = true): AreteEngineState {
  const q = useQuery({ queryKey: ENGINE_KEY, queryFn: areteEngineState, enabled, staleTime: 10_000, retry: false,
    // The counter matters only while the engine runs.
    refetchInterval: (query) => (query.state.data?.mode ?? "off") === "off" ? 5 * 60_000 : 15_000 });
  return q.data ?? { mode: "off", changes: 0 };
}
