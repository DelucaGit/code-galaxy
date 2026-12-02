import * as THREE from "three";
import type { Step } from "../galaxy.js";
import { BRANCH_PATH_COLOURS, STARLIGHT_COLOUR } from "./colours.js";
import { createBranchLabels, type BranchLabelStage } from "./journey-branch-labels.js";
import type { ArcState } from "./smoke-test-hooks.js";

export const ARC_OPACITY: Record<ArcState, number> = { current: 0.95, travelled: 0.28, hinted: 0.1, hidden: 0 };

const CURVE_POINTS = 32;
const ARC_HEIGHT_OVER_LENGTH = 0.35;
const SETTLED_OPACITY_DIFFERENCE = 0.002;

export type ArcSide = "above" | "below";

export type JourneyArc = {
  step: Step;
  line: THREE.Line;
  colour: string;
  state: ArcState;
  curve(): THREE.Curve<THREE.Vector3>;
  opacity(): number;
};

export type JourneyArcs = {
  arcs: readonly JourneyArc[];
  setStates(stateOf: (index: number) => ArcState): void;
  update(settle: number): void;
  remove(): void;
};

export type ArcStage = BranchLabelStage & {
  scene: THREE.Object3D;
  positionOf(id: string): THREE.Vector3;
  up(): THREE.Vector3;
};

export function createJourneyArcs(steps: readonly Step[], stage: ArcStage): JourneyArcs {
  const arcs = steps.map((step) => createArc(step, stage));
  for (const arc of arcs) stage.scene.add(arc.line);
  const branchLabels = createBranchLabels(arcs, stage);
  return {
    arcs,
    setStates: (stateOf) => arcs.forEach((arc, index) => (arc.state = stateOf(index))),
    update: (settle) => {
      for (const arc of arcs) updateArc(arc, settle);
      branchLabels.update();
    },
    remove: () => {
      branchLabels.remove();
      for (const { line } of arcs) {
        stage.scene.remove(line);
        line.geometry.dispose();
        (line.material as THREE.Material).dispose();
      }
    },
  };
}

function createArc(step: Step, stage: ArcStage): JourneyArc {
  const geometry = new THREE.BufferGeometry().setFromPoints(Array.from({ length: CURVE_POINTS + 1 }, () => new THREE.Vector3()));
  const colour = colourOf(step);
  const material = new THREE.LineBasicMaterial({ color: colour, transparent: true, opacity: 0, depthWrite: false });
  const line = new THREE.Line(geometry, material);
  line.visible = false;
  line.frustumCulled = false;
  return {
    step,
    line,
    colour,
    state: "hidden",
    curve: () => arcCurve(stage.positionOf(step.from), stage.positionOf(step.to), stage.up(), step.returns ? "below" : "above"),
    opacity: () => material.opacity,
  };
}

function colourOf({ branch }: Step): string {
  return branch ? BRANCH_PATH_COLOURS[branch.path % BRANCH_PATH_COLOURS.length]! : STARLIGHT_COLOUR;
}

function updateArc(arc: JourneyArc, settle: number): void {
  const material = arc.line.material as THREE.LineBasicMaterial;
  const goal = ARC_OPACITY[arc.state];
  const difference = goal - material.opacity;
  material.opacity = Math.abs(difference) < SETTLED_OPACITY_DIFFERENCE ? goal : material.opacity + difference * settle;
  arc.line.visible = material.opacity > 0;
  if (!arc.line.visible) return;
  const position = arc.line.geometry.attributes.position as THREE.BufferAttribute;
  arc.curve()
    .getPoints(CURVE_POINTS)
    .forEach((point, index) => position.setXYZ(index, point.x, point.y, point.z));
  position.needsUpdate = true;
}

export function arcCurve(from: THREE.Vector3, to: THREE.Vector3, up: THREE.Vector3, side: ArcSide): THREE.QuadraticBezierCurve3 {
  const height = from.distanceTo(to) * ARC_HEIGHT_OVER_LENGTH * (side === "above" ? 1 : -1);
  const control = from.clone().add(to).multiplyScalar(0.5).addScaledVector(up, height);
  return new THREE.QuadraticBezierCurve3(from.clone(), control, to.clone());
}
