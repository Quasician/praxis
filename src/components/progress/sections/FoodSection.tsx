// Progress → Food in Praxis's own look: four weeks of calories and protein first, then the day's meals (logged,
// from the plan, the week's meal plan with how to cook each) as Arete's own Food page, dressed in Praxis's look.
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { addDays, toLocalDate } from "../../../../arete/src/shared/logic";
import type { Meal } from "../../../../arete/src/shared/types";
import { api, useSettings } from "../../../../arete/src/renderer/src/api";
import { targetsWhy } from "../../../../arete/src/shared/intake";
import { FoodPage } from "../../../../arete/src/renderer/src/pages/FoodPage";
import { foodTile } from "../../../domain/progressOverview";
import { ChartCard, CountBars, Empty, Grid, SectionHead, Stat, Stats } from "./kit";

const NONE: Meal[] = [];
const DAYS = 28;
const short = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });

export function FoodSection({ theme }: { theme: string }) {
  const today = toLocalDate(new Date());
  const from = addDays(today, -(DAYS - 1));
  const meals = useQuery({ queryKey: ["meals", "range", from, today], queryFn: () => api.listMealsRange(from, today) }).data ?? NONE;
  const t = useMemo(() => foodTile(meals, today, DAYS), [meals, today]);
  const protein = useMemo(() => {
    const by = new Map<string, number>();
    for (const m of meals) if (m.proteinG != null) by.set(m.date, (by.get(m.date) ?? 0) + m.proteinG);
    return (t?.points ?? []).map((p) => ({ key: p.date, n: Math.round(by.get(p.date) ?? 0) }));
  }, [meals, t]);
  const kcal = (t?.points ?? []).map((p) => ({ key: p.date, n: Math.round(p.value ?? 0) }));
  // 6.13: today's targets from the weight goal (keyed under "meals" so logging a meal asks again).
  const targets = useQuery({ queryKey: ["meals", "targets", today], queryFn: () => api.foodTargets(), staleTime: 60_000 }).data;
  const settings = useSettings().data;
  const goal = settings?.weightGoal ?? null, tg = targets?.targets ?? null;
  const n = (x: number) => Math.round(x).toLocaleString("en-US");
  const k = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));

  return (
    <div className="pvs" id="pvs-food">
      <SectionHead title="Food" sub="Describe what you ate in plain words; Claude estimates calories and protein. The last four weeks first, then the day." />
      <Stats id="pvs-food-stats">
        {tg && targets ? <>
          <Stat value={`${n(targets.today.kcal)} of ${n(tg.kcal)}`} label="kcal today, against your target"
            tone={targets.today.kcal > tg.kcal + 100 ? "warn" : undefined} />
          <Stat value={`${n(targets.today.proteinG)} of ${n(tg.proteinG)} g`} label="protein today, against your target"
            tone={targets.today.proteinG >= tg.proteinG ? "ok" : undefined} />
        </> : <Stat value={t?.today != null ? Math.round(t.today).toLocaleString("en-US") : "–"} label="kcal so far today" />}
        <Stat value={t?.avg != null ? Math.round(t.avg).toLocaleString("en-US") : "–"} label={`kcal a day, ${t?.days ?? 0} days logged`} />
        <Stat value={t?.protein != null ? `${Math.round(t.protein)} g` : "–"} label="protein a day" />
        <Stat value={`${t?.days ?? 0} of ${DAYS - 1}`} label="days logged before today" />
      </Stats>
      <p className="pvs-how" id="pvs-food-targets">
        {tg && goal ? targetsWhy(tg, goal, settings?.units ?? "lb")
          : targets && !targets.hasGoal ? "Set a weight goal in Body and Praxis gives you a calorie and protein target each day."
          : targets ? "Weigh in and Praxis works out a calorie and protein target for your goal." : null}
      </p>
      <Grid>
        <ChartCard title="Calories" how="Each day, four weeks; today in the stronger colour.">
          {t ? <CountBars items={kcal} label={short} every={7} say={k} name="Calories each day" height={150} /> : <Empty>Nothing logged in four weeks.</Empty>}
        </ChartCard>
        <ChartCard title="Protein" how="Grams each day, four weeks.">
          {t ? <CountBars items={protein} label={short} every={7} name="Protein each day" height={150} /> : <Empty>Nothing logged in four weeks.</Empty>}
        </ChartCard>
      </Grid>
      <div className="arete-scope pvs-embed pvs-embed-page pvs-food-day" data-arete-theme={theme}><FoodPage /></div>
    </div>
  );
}
