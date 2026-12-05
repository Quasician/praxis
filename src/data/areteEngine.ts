// The combined app: calls to Arete's engine inside Praxis's server (server/arete.ts, POST /api/arete/op/<name>), typed
// from the API Arete's own window uses (arete/src/shared/types.ts AreteApi), so a call here and the operation it reaches
// can't drift apart. Only while the combined switch is on (src/domain/combined.ts); off, every call fails with a 404.
import type { AreteApi } from "../../arete/src/shared/types";
import type { OpName } from "../../arete/src/shared/ipcArgs";
import { api } from "../lib/api";
import type { CombinedMode } from "../domain/combined";

/** Runs one of Arete's operations with its arguments; resolves to what the operation answers. */
export async function areteOp<K extends OpName>(name: K, ...args: Parameters<AreteApi[K]>): Promise<Awaited<ReturnType<AreteApi[K]>>> {
  const r = await api<{ value?: Awaited<ReturnType<AreteApi[K]>> }>(`/api/arete/op/${name}`, { method: "POST", body: { args } });
  return r.value as Awaited<ReturnType<AreteApi[K]>>;
}

/** The engine's state: off, look-only or on in this Praxis, and its change counter (read Arete's side again when it moves). */
export interface AreteEngineState { mode: CombinedMode; changes: number }
export const areteEngineState = (): Promise<AreteEngineState> => api<AreteEngineState>("/api/arete/engine");

/** Whether the engine is off, look-only or on in this Praxis. */
export const areteEngineMode = async (): Promise<CombinedMode> => (await areteEngineState()).mode;

