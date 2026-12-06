// 6.15 Inside a routine (components/Routines.tsx), a step's own "done" or "close" moves on to the next step instead of
// closing the panel. Outside one, it closes its own dialog as before.
import { createContext, useContext } from "react";
import { useUi, type DialogName } from "../state/ui";

export const StepDone = createContext<(() => void) | null>(null);

export function useStepDone(): (d: DialogName) => void {
  const next = useContext(StepDone);
  const close = useUi((s) => s.closeDialog);
  return (d) => (next ? next() : close(d));
}
export const useInRoutine = () => useContext(StepDone) !== null;
