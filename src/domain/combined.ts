// The combined app's switch (docs/adr/0004-arete-in-this-repo.md): whether Arete's engine runs inside Praxis's server,
// and whether it may change anything there.
//   off:  Praxis as it always was; none of Arete's engine is even loaded.
//   look: the engine answers, but only operations that read (Arete's OP_KINDS); every change is refused in one place.
//   on:   the engine reads and writes, and Praxis makes Arete's outside writes (Todoist, Hevy, the vault): once you have
//         moved Arete in (Settings > Arete in Praxis > Move in, server/areteOwner.ts), and while the Arete you have
//         installed has stepped aside for it. Taken back in Arete ("Use Arete again"), Praxis only looks again.

export type CombinedMode = "off" | "look" | "on";

/**
 * PRAXIS_COMBINED ("off", "look" or "on") wins; otherwise the `combined` setting. "on" there counts only while Praxis
 * owns Arete's writes (`movedIn`); before the move-in finishes, or once you took Arete back, it is look-only. 6.0: with
 * no setting yet, Praxis looks at Arete's side wherever there is one (`areteHere`: Arete installed on this computer, or
 * its data already in Praxis); without Arete it stays off, as before. Turned off in Settings, it stays off.
 */
export function combinedMode(env: string | undefined, setting: unknown, movedIn = false, areteHere = false): CombinedMode {
  if (env === "off" || env === "look" || env === "on") return env;
  if (setting === "on") return movedIn ? "on" : "look";
  if (setting === "look") return "look";
  return setting === undefined && areteHere ? "look" : "off";
}

/** The operation a route names (`/api/arete/op/<name>`): letters only, as Arete names them, or null. */
export function opNameOf(pathname: string): string | null {
  return /^\/api\/arete\/op\/([A-Za-z]{1,40})$/.exec(pathname)?.[1] ?? null;
}
