import type * as THREE from "three";
import type { JourneyArc } from "./journey-arcs.js";
import type { ScreenPoint } from "./smoke-test-hooks.js";

export type BranchLabelStage = {
  labelParent: HTMLElement;
  toScreen(point: THREE.Vector3): ScreenPoint;
};

export type BranchLabels = {
  update(): void;
  remove(): void;
};

type BranchLabel = { arc: JourneyArc; element: HTMLElement };

export function createBranchLabels(arcs: readonly JourneyArc[], stage: BranchLabelStage): BranchLabels {
  const labels = firstArcOfEachPath(arcs).map((arc) => ({ arc, element: labelFor(arc) }));
  for (const { element } of labels) stage.labelParent.append(element);
  return {
    update: () => {
      for (const label of labels) place(label, stage);
    },
    remove: () => {
      for (const { element } of labels) element.remove();
    },
  };
}

function firstArcOfEachPath(arcs: readonly JourneyArc[]): JourneyArc[] {
  const seen = new Set<string>();
  return arcs.filter(({ step: { branch } }) => {
    if (!branch) return false;
    const path = `${branch.star}:${branch.line}:${branch.path}`;
    if (seen.has(path)) return false;
    seen.add(path);
    return true;
  });
}

function labelFor(arc: JourneyArc): HTMLElement {
  const element = document.createElement("div");
  element.className = "journey-branch-label";
  element.textContent = arc.step.branch!.condition;
  element.style.color = arc.colour;
  element.hidden = true;
  return element;
}

function place({ arc, element }: BranchLabel, stage: BranchLabelStage): void {
  element.hidden = !arc.line.visible;
  if (element.hidden) return;
  const middle = stage.toScreen(arc.curve().getPoint(0.5));
  element.style.left = `${middle.x}px`;
  element.style.top = `${middle.y}px`;
}
