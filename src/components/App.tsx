import { useEffect, useRef } from "react";
import { useVaultTries } from "../data/vault";
import { useMirrorContexts } from "../data/mirror";
import { watchUsage } from "../data/usage";
import { ApiError } from "../lib/api";
import { minOfDay, toMin, ymd } from "../lib/dates";
import { willpower } from "../lib/tasks";
import type { Task } from "../lib/types";
import { plannerCfg } from "../domain/planner";
import { observeTasks } from "../domain/triage";
import { movedAway } from "../domain/focuslock";
import { plain as plainText } from "../lib/text";
import { ensureConfig, updateConfig } from "../data/actions";
import { acceptPlan, computePlan, proposePlan } from "../data/planActions";
import { queryClient, qk, refreshAll, startTodoistWatch, useActive } from "../data/queries";
import { useDayTrace } from "../data/trace";
import { CommandBar } from "./CommandBar";
import { SettingsDialog } from "./SettingsDialog";
import { AwayDialog } from "./AwayDialog";
import { useData } from "../data/useData";
import { toast, useUi } from "../state/ui";
import { AreasView } from "./AreasView";
import { CalendarsDialog } from "./CalendarsDialog";
import { DragGhost, Toast } from "./common";
import { cancelDrag, isDragging } from "./drag";
import { PlannerSettingsDialog } from "./PlannerSettings";
import { Setup } from "./Setup";
import { TasksPane } from "./TasksPane";
import { TimelinePane } from "./Timeline";
import { HorizonPane } from "./Horizon";
import { TopBar } from "./TopBar";
import { TriageDialog } from "./TriageDialog";
import { BrainDumpDialog, ClaudeDialog } from "./BrainDump";
import { ShutdownDialog } from "./ShutdownDialog";
import { HelpDialog } from "./HelpDialog";
import { ProgressView } from "./ProgressView";
import { useAppearance } from "./useAppearance";
import { MorningDialog } from "./MorningDialog";
import { useAreteBridge } from "../data/arete";
import { useAwayTell } from "../data/away";
import { Celebration, FreshStartDialog, shouldFreshStart, useBlockNotifications, useDesktopBridge, useDoneHotkey } from "./Habits";
import { RemindersDialog } from "./RemindersDialog";
import { ConstellationDialog } from "./ConstellationDialog";
import { daysAway } from "../data/habits";
import { BacklogDialog } from "./BacklogDialog";
import { useMedia } from "./useNow";
import { WeekView, useWeeklyAuto } from "./WeekView";
import { useTrayDial } from "./Glance";
import { WallpaperDialog } from "./WallpaperDialog";
import { startPending } from "../data/pending";
import { HealAskDialog } from "./HealNote";
import { LetterDialog, useRewards } from "./Rewards";
import { ReviewDialog } from "./ReviewDialog";
import { CanvasView, usePhase } from "./Canvas";
import { isLit } from "../canvas/backdrop";
import { morningHeal } from "../data/heal";
import { sickOn } from "../domain/sick";

export function App() {
  const { status, connected, todayQ } = useData();
  if (status.isPending) return null;
  if (!connected) return <Setup />;
  if (todayQ.error instanceof ApiError && todayQ.error.status === 401) return <Setup message="Your Todoist connection expired. Paste your token again." />;
  return <Shell />;
}

let pendingStarted = false;
function Shell() {
  if (!pendingStarted) { pendingStarted = true; startPending(); watchUsage(); }
  useMirrorContexts();
  const view = useUi((s) => s.view);
  const wide = useMedia("(min-width: 2200px)"); // ultrawide: show areas beside the day
  const { config } = useData();
  const canvas = config?.ui?.canvas !== false;   // 4.4: the one canvas is the default; the tabs are still there if you switch it off
  const phase = usePhase();              // in the canvas the sky sets light or dark, for its dialogs too
  // Day → Week zooms out, Week → Day zooms in (the new view animates as it mounts).
  const ZOOM = { day: 0, week: 1, areas: 1, progress: 2 } as Record<string, number>;
  const prev = useRef(view), dir = useRef("");
  if (prev.current !== view) { dir.current = (ZOOM[view] ?? 1) > (ZOOM[prev.current] ?? 1) ? "out" : (ZOOM[view] ?? 1) < (ZOOM[prev.current] ?? 1) ? "in" : "fade"; prev.current = view; }
  useBackgroundJobs();
  useAppearance();
  useBlockNotifications();
  useDesktopBridge();
  useVaultTries();   // 5.11
  useAreteBridge();
  useAwayTell();   // 6.4: Arete rests the habits you chose while you are away
  useTrayDial();
  useDoneHotkey();
  useShortcuts();
  useRewards();
  return (
    <div id="app" className={`app${canvas ? " cv-app" : ""}`} data-anim={canvas ? undefined : dir.current} data-theme={canvas ? (isLit(phase) ? "light" : "dark") : undefined}>
      {canvas ? <CanvasView /> : <>
      <TopBar />
      {view === "day" && <main className={`layout${wide ? " wide" : ""}`}><TasksPane />{config?.ui?.dayLayout === "classic" ? <TimelinePane /> : <HorizonPane />}{wide && <AreasView side />}</main>}
      {view === "week" && <WeekView />}
      {view === "areas" && <AreasView />}
      {view === "progress" && <ProgressView />}
      </>}
      <CommandBar />
      <SettingsDialog />
      <AwayDialog />
      <TriageDialog />
      <PlannerSettingsDialog />
      <CalendarsDialog />
      <BrainDumpDialog />
      <ClaudeDialog />
      <ShutdownDialog />
      <HelpDialog />
      <MorningDialog />
      <BacklogDialog />
      <FreshStartDialog />
      <RemindersDialog />
      <ConstellationDialog />
      <WallpaperDialog />
      <HealAskDialog />
      <LetterDialog />
      <ReviewDialog />
      <Celebration />
      <Toast />
      <DragGhost />
    </div>
  );
}

/** Daily auto-plan, slip tracking, calendar error notices. */
function useBackgroundJobs() {
  const { todayQ, projectsQ, configQ, eventsQ, connected } = useData();
  const activeQ = useActive(connected); // full task list every 10 minutes (catches postponements made on your phone)
  const weeklyStarted = useWeeklyAuto();
  // 4.6: keep the day in step with Todoist, also while the window is hidden.
  useEffect(() => (connected ? startTodoistWatch() : undefined), [connected]);
  useDayTrace(connected);   // 5.0: where today's blocks sat, so the day shows what happened

  // 5.1.8: a block moved to later (here, in Todoist or on your phone) takes its focus timer and lock with it.
  const focus = configQ.data?.focus;
  useEffect(() => {
    if (!focus) return;
    const task = [...(todayQ.data || []), ...(activeQ.data || [])].find((t) => t.id === focus.taskId);
    if (!task || !movedAway(focus, task, Date.now())) return;
    updateConfig((c) => (c.focus?.taskId === focus.taskId && c.focus.startedAt === focus.startedAt ? { ...c, focus: null } : c)).catch(() => undefined);
    toast(`“${plainText(task.content).slice(0, 60)}” moved, so its focus timer stopped${focus.lock ? " and nothing is locked" : ""}.`);
  }, [focus?.taskId, focus?.startedAt, todayQ.dataUpdatedAt, activeQ.dataUpdatedAt]); // eslint-disable-line react-hooks/exhaustive-deps

  // First-run settings (areas guessed from project names).
  // 5.1.5: runs again whenever Todoist's project list changes, so a new project finds its area.
  useEffect(() => { if (configQ.isSuccess && projectsQ.isSuccess) ensureConfig().catch(() => undefined); }, [configQ.isSuccess, projectsQ.isSuccess, projectsQ.dataUpdatedAt]);

  // Propose a plan the first time Praxis opens each day.
  const autoChecked = useRef(false);
  useEffect(() => {
    if (autoChecked.current || !todayQ.isSuccess || !configQ.isSuccess || !projectsQ.isSuccess || weeklyStarted === null) return;
    autoChecked.current = true;
    (async () => {
      const config = await ensureConfig();
      const cfg = plannerCfg(config);
      const today = ymd(new Date());
      // Back after days away to a pile of overdue tasks? Offer a fresh start first (it opens the morning commit after).
      const fresh = shouldFreshStart(config, todayQ.data || []);
      useUi.setState({ awayDays: daysAway(config) });
      if (config.lastOpen !== today) await updateConfig((c) => ({ ...c, lastOpen: today }));
      if (fresh && !weeklyStarted) { useUi.getState().openDialog("fresh"); await updateConfig((c) => ({ ...c, planner: { ...(c.planner || {}), lastAuto: today } })); return; }
      // Skipped yesterday's shutdown? Re-home the leftovers (asks once, the first time).
      const healed = await morningHeal(config, todayQ.data || []).catch(() => "none" as const);
      if (healed === "ask") { useUi.getState().openDialog("heal"); return; }
      if (!cfg.auto || cfg.lastAuto === today || weeklyStarted || sickOn(config, today)) return;   // 5.18: no plan on a sick day
      if (minOfDay(new Date()) > toMin(cfg.dayEnd) - 30) return;
      const plan = await computePlan();
      await updateConfig((c) => ({ ...c, planner: { ...(c.planner || {}), lastAuto: today } }));
      if (plan.items.length) {
        useUi.getState().setPlan({ ...plan, active: true });
        if (cfg.morningCommit) useUi.getState().openDialog("morning");
        else toast("Here's a plan for the rest of today. Accept it, adjust it, or discard it.");
      }
    })().catch((e) => console.warn("Auto-plan skipped:", e));
  }, [todayQ.isSuccess, configQ.isSuccess, projectsQ.isSuccess, weeklyStarted]);

  // Slip tracking: a task pushed later while already due counts as a slip.
  const observe = (tasks: Task[], complete: boolean) => {
    const mem = queryClient.getQueryData<{ taskMemory?: Record<string, { due: string; moves: number }> }>(qk.config)?.taskMemory || {};
    if (!observeTasks(mem, tasks, complete)) return;
    updateConfig((c) => { const next = observeTasks(c.taskMemory || {}, tasks, complete); return next ? { ...c, taskMemory: next } : c; }).catch(() => undefined);
  };
  useEffect(() => { if (todayQ.data && configQ.isSuccess) observe(todayQ.data, false); }, [todayQ.data, configQ.isSuccess]);
  useEffect(() => { if (activeQ.data && configQ.isSuccess) observe(activeQ.data, true); }, [activeQ.data, configQ.isSuccess]);

  // Tell you once when a calendar can't be loaded.
  const lastErr = useRef("");
  useEffect(() => {
    const errs = (eventsQ.data?.errors || []).map((x) => `${x.name}: ${x.error}`).join();
    if (errs && errs !== lastErr.current) toast(`Couldn't load calendar ${errs.split(",")[0]}`);
    lastErr.current = errs;
  }, [eventsQ.data]);

  // Hooks for automated tests (harmless in normal use).
  const { cfg } = useData();
  useEffect(() => {
    window.__praxisToday = () => queryClient.getQueryData<Task[]>(qk.today) || [];
    (window as unknown as { __praxis: unknown }).__praxis = {
      planner: () => useUi.getState().plan,
      willpower: (t: Task) => willpower(t, cfg),
      refresh: () => refreshAll(),
      plan: (reshuffle?: boolean) => proposePlan(reshuffle),
      resetFullScan: () => queryClient.invalidateQueries({ queryKey: qk.active }),
    };
  }, [cfg]);
}

function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const ui = useUi.getState();
      const el = document.activeElement as HTMLElement | null;
      const typing = (el && /INPUT|TEXTAREA|SELECT/.test(el.tagName)) || !!document.querySelector("dialog[open], .ritual-panel");
      // 5.0: the command bar: Ctrl+K anywhere, or / when you're not typing.
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); useUi.setState({ cmdOpen: true }); return; }
      if (e.key === "Escape") {
        if (ui.cmdOpen) { useUi.setState({ cmdOpen: false }); return; }
        if (isDragging()) { cancelDrag(); return; }
        el?.blur();
        return;
      }
      if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "/") { e.preventDefault(); useUi.setState({ cmdOpen: true }); }
      else if (e.key === "q") { e.preventDefault(); ui.focusQuickAdd(); }
      else if (e.key === "r") refreshAll(true);
      else if (e.key === "1") { ui.setView("day"); ui.setTab("today"); }
      else if (e.key === "2") { ui.setView("day"); ui.setTab("inbox"); }
      else if (e.key === "d") ui.setView("day");
      else if (e.key === "w") ui.setView("week");
      else if (e.key === "a") ui.setView("areas");
      else if (e.key === "g") ui.setView("progress");
      else if (e.key === "p") proposePlan();
      else if (e.key === "b") { e.preventDefault(); ui.openDialog("dump"); }
      else if (e.key === "s") ui.openDialog("shutdown");
      else if (e.key === "?") ui.openDialog("help");
      else if (e.key === "m") ui.openDialog("morning");
      else if (e.key === "n") ui.openDialog("constellation");
      else if (e.key === "f") updateConfig((c) => ({ ...c, ui: { ...(c.ui || {}), focus: !c.ui?.focus } }));
      else if (e.key === "Enter" && ui.plan.active && ui.plan.items.length) acceptPlan();
    };
    document.addEventListener("keydown", onKey);
    // Desktop app: global quick-add hotkey.
    const onQuickAdd = () => useUi.getState().focusQuickAdd();
    const onDump = () => useUi.getState().openDialog("dump");
    const onShutdown = () => useUi.getState().openDialog("shutdown");
    const onWallpaper = () => useUi.getState().openDialog("wallpaper");
    window.addEventListener("praxis:wallpaper", onWallpaper);
    window.addEventListener("praxis:quick-add", onQuickAdd);
    window.addEventListener("praxis:brain-dump", onDump);
    window.addEventListener("praxis:shutdown", onShutdown);
    // The Now pop-out writes settings too; pick up its changes when you come back to this window.
    const onFocus = () => queryClient.invalidateQueries({ queryKey: qk.config });
    window.addEventListener("focus", onFocus);
    return () => {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("praxis:quick-add", onQuickAdd);
      window.removeEventListener("praxis:brain-dump", onDump);
      window.removeEventListener("praxis:shutdown", onShutdown);
      window.removeEventListener("praxis:wallpaper", onWallpaper);
      window.removeEventListener("focus", onFocus);
    };
  }, []);
}
