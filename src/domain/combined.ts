// Arete inside Praxis (docs/adr/0004-arete-in-this-repo.md): whether Arete's engine runs in Praxis's server.
//   off: none of Arete's engine is even loaded (PRAXIS_COMBINED=off, or a server started without its host, such as
//        some tests).
//   on:  the engine reads and writes, and Praxis makes Arete's outside writes (Todoist, Hevy, the vault).

export type CombinedMode = "off" | "on";

/** PRAXIS_COMBINED="off" turns it off; otherwise it's on wherever the app gave the server Arete's host. */
export function combinedMode(env: string | undefined, hosted: boolean): CombinedMode {
  return env === "off" || !hosted ? "off" : "on";
}

/** The operation a route names (`/api/arete/op/<name>`): letters only, as Arete names them, or null. */
export function opNameOf(pathname: string): string | null {
  return /^\/api\/arete\/op\/([A-Za-z]{1,40})$/.exec(pathname)?.[1] ?? null;
}
