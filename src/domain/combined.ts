// The combined app's switch (docs/adr/0004-arete-in-this-repo.md): whether Arete's engine runs inside Praxis's server,
// and whether it may change anything there.
//   off:  Praxis as it always was; none of Arete's engine is even loaded.
//   look: the engine answers, but only operations that read (Arete's OP_KINDS); every change is refused in one place.
//   on:   the engine reads and writes. Only for development and the checks until the move-in step, which makes Praxis the
//         one owner of Arete's writes to Todoist and Hevy; until then the Arete you have installed owns them.

export type CombinedMode = "off" | "look" | "on";

/** PRAXIS_COMBINED ("off", "look" or "on") wins; otherwise the `combined` setting, where only "look" can be chosen yet. */
export function combinedMode(env: string | undefined, setting: unknown): CombinedMode {
  if (env === "off" || env === "look" || env === "on") return env;
  return setting === "look" ? "look" : "off";
}

/** The operation a route names (`/api/arete/op/<name>`): letters only, as Arete names them, or null. */
export function opNameOf(pathname: string): string | null {
  return /^\/api\/arete\/op\/([A-Za-z]{1,40})$/.exec(pathname)?.[1] ?? null;
}
