// 5.6 Records that a feature was used today (once a day per feature), for Settings → Status → What you use.
import { ymd } from "../lib/dates";
import { qk, queryClient } from "./queries";
import { updateConfig } from "./actions";
import { FEATURES, recordUse } from "../domain/usage";
import { useUi } from "../state/ui";
import type { Config } from "../lib/types";

export function noteUse(key: string) {
  if (!FEATURES[key]) return;
  const today = ymd(new Date());
  const cfg = queryClient.getQueryData<Config>(qk.config);
  if (!cfg || !recordUse(cfg.usage, key, today)) return;
  void updateConfig((c) => ({ ...c, usage: recordUse(c.usage, key, today) || c.usage })).catch(() => undefined);
}

let started = false;
/** Views and dialogs all go through the UI store: watch it once, here. */
export function watchUsage() {
  if (started) return;
  started = true;
  useUi.subscribe((s, prev) => {
    if (s.view !== prev.view && s.view !== "day") noteUse(`view:${s.view}`);
    for (const [name, open] of Object.entries(s.dialogs)) if (open && !(prev.dialogs as Record<string, boolean>)[name]) noteUse(`dialog:${name}`);
  });
}
