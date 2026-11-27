import type { ReactNode } from "react";

/**
 * Gate of a module route. Placeholder until TASK-101 fills it from `useMyModules()`: it renders
 * nothing, so no module route is reachable before the real gate exists (fail closed).
 */
export function ModuleGate({ moduleKey, children }: { moduleKey: string; children: ReactNode }) {
  void moduleKey;
  void children;
  return null;
}
