// 6.15 One "+" for everything: does what the "+" box read (domain/addAnything). Tasks go to Todoist's own reader, meals,
// weigh-ins and sessions to Arete's engine (as its screens send them), a project opens New project with the goal filled
// in, a brain dump opens the brain dump with the text in it, a habit becomes a repeating @habit task Arete keeps.
import { KG_PER_LB } from "../../arete/src/shared/logic";
import { activityName, habitTaskText, type Added } from "../domain/addAnything";
import { ymd } from "../lib/dates";
import { toast, useUi } from "../state/ui";
import { quickAdd } from "./actions";
import { areteOp, ENGINE_KEY } from "./areteEngine";
import { queryClient } from "./queries";
import { captureToVault } from "./vault";

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const refreshArete = () => {
  void queryClient.invalidateQueries({ queryKey: ENGINE_KEY });
  void queryClient.invalidateQueries({ queryKey: ["areteMorning"] });
  void queryClient.invalidateQueries({ queryKey: ["pvo"] });
};

/** Does it. `forToday`: a task without a date goes on today (the Day's box). Throws with a plain message. */
export async function addAnything(a: Added, forToday = false): Promise<void> {
  const date = ymd(new Date());
  switch (a.kind) {
    case "task": await quickAdd(a.text, forToday); return;
    case "meal": {
      const known = a.kcal !== undefined;
      const meal = await areteOp("addMeal", { date, slot: a.slot, description: a.description, portion: "normal", ...(known ? { kcal: a.kcal ?? null } : {}), ...(a.proteinG !== undefined ? { proteinG: a.proteinG } : {}) });
      refreshArete();
      if (known) { toast(`${cap(a.slot)} logged: ${a.kcal} kcal.`); return; }
      toast(`${cap(a.slot)} logged. Estimating it…`);
      const est = await areteOp("estimateMeal", meal.id).catch(() => null);
      refreshArete();
      toast(est?.kcal != null ? `${cap(a.slot)}: about ${Math.round(est.kcal)} kcal${est.proteinG != null ? `, ${Math.round(est.proteinG)} g protein` : ""}.`
        : `${cap(a.slot)} logged. Claude couldn't estimate it; try again in Progress › Food.`);
      return;
    }
    case "weight":
      await areteOp("addWeight", { date, kg: a.unit === "lb" ? a.value * KG_PER_LB : a.value });
      refreshArete();
      toast(`Weigh-in logged: ${a.value} ${a.unit}.`);
      return;
    case "session":
      await areteOp("addActivity", { kind: a.activity, date, title: a.note ?? null, durationSec: a.minutes * 60 });
      refreshArete();
      toast(`${cap(activityName(a.activity))} logged: ${a.minutes} minutes.`);
      return;
    case "habit":
      await quickAdd(habitTaskText(a.text), false);
      // Arete finds new @habit tasks on its next sync: ask for one now.
      void areteOp("syncNow").then(refreshArete).catch(() => undefined);
      toast("Habit added. It shows in Progress › Habits after a sync.");
      return;
    case "project":
      useUi.setState({ newProjectGoal: a.goal });
      useUi.getState().openDialog("constellation");
      return;
    case "dump": {
      const ui = useUi.getState();
      if (a.text) ui.setDump({ text: ui.dump.text.trim() ? `${ui.dump.text.trim()}\n${a.text}` : a.text, proposals: null });
      ui.openDialog("dump");
      return;
    }
    case "note": {
      const note = await captureToVault(a.text);
      toast(`Saved to your notes: ${note.replace(/\.md$/i, "")}.`);
      return;
    }
  }
}
