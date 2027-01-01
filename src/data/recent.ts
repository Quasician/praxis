// The list of recent changes (domain/recent.ts), and taking one back from it. A change with a note of its own in the day
// (catching up, the day's limit, a routine moved, the plan, a habit's log) is undone the way its own button does it, so the
// note goes too and Praxis doesn't make the change again.
import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import { ymd } from "../lib/dates";
import type { Config } from "../lib/types";
import { undoNote } from "../domain/changes";
import type { Recent } from "../domain/recent";
import { errMsg, reconcileSoon, takeBack, undoTell } from "./actions";
import { undoCatchUp } from "./catchup";
import { unplan } from "./planActions";
import { queryClient, qk } from "./queries";
import { moveKey, undoMoves } from "./routineMoves";
import { undoSpread } from "./spread";

const KEY = ["recent"];
export const useRecent = () => useQuery({ queryKey: KEY, queryFn: () => api<Recent[]>("/api/changes/recent"), staleTime: 0, refetchInterval: 10_000 });

/** Takes one back. Returns what to say when something stays as it is (or went wrong); null when it all went back. */
export async function undoRecent(r: Recent): Promise<string | null> {
  const today = ymd(new Date()), rec = queryClient.getQueryData<Config>(qk.config)?.history?.[today];
  const routine = rec?.routines?.moved.find((m) => m.change === r.id && !m.undone);
  let said: string | null = null;
  const say = (msg: string) => { said = msg; };
  try {
    if (r.habit) await undoTell(r.habit, say);
    else if (rec?.catchUp?.changes?.includes(r.id) && !rec.catchUp.undone) await undoCatchUp(say);
    else if (rec?.spread?.change === r.id && !rec.spread.undone) await undoSpread(say);
    else if (routine) await undoMoves(moveKey(routine), say);
    else {
      const res = await takeBack(r.id);
      said = undoNote(res);
      if (r.what === "plan" && ymd(new Date(r.at)) === today) {
        const stay = new Set(res.left.map((x) => x.id)), picked = new Set((rec?.planned ?? []).filter((p) => p.committed).map((p) => p.id));
        unplan(today, [], r.ids.filter((id) => !stay.has(id) && !picked.has(id)));
      }
    }
  } catch (e) { said = `Couldn't undo: ${errMsg(e)}`; }
  reconcileSoon(0);
  await queryClient.invalidateQueries({ queryKey: KEY });
  return said;
}
