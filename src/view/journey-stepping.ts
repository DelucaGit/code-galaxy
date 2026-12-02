import type { Step } from "../galaxy.js";

export type ArcState = "hidden" | "hinted" | "current" | "travelled";

export type JourneyStepping = {
  steps: readonly Step[];
  current(): number;
  currentStep(): Step | undefined;
  goTo(index: number): boolean;
  hasPrevious(): boolean;
  hasNext(): boolean;
  arcStateOf(index: number): ArcState;
};

export function createJourneyStepping(steps: readonly Step[]): JourneyStepping {
  let current = 0;
  return {
    steps,
    current: () => current,
    currentStep: () => steps[current],
    goTo: (index) => {
      if (index < 0 || index >= steps.length || index === current) return false;
      current = index;
      return true;
    },
    hasPrevious: () => current > 0,
    hasNext: () => current < steps.length - 1,
    arcStateOf: (index) => arcStateOf(index, current),
  };
}

export function arcStateOf(index: number, current: number): ArcState {
  if (index < current) return "travelled";
  if (index === current) return "current";
  if (index === current + 1) return "hinted";
  return "hidden";
}
