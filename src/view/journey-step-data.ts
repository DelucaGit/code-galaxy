import type * as THREE from "three";
import type { Step } from "../galaxy.js";
import type { JourneyArc } from "./journey-arcs.js";
import type { ScreenPoint } from "./smoke-test-hooks.js";

const PULSE_REACH_PX = 16;
const ARC_REACH_PX = 8;
const ARC_SAMPLES = 48;
const TIP_OFFSET_PX = 14;

export type JourneyStepData = {
  show(step: Step, pointer: ScreenPoint): void;
  hide(): void;
  shown(): string | null;
};

export type HoverableJourney = {
  arcs: readonly JourneyArc[];
  current: number;
  pulseOnScreen: ScreenPoint | null;
  toScreen(point: THREE.Vector3): ScreenPoint;
};

export function createJourneyStepData(parent: HTMLElement): JourneyStepData {
  const tip = document.createElement("div");
  tip.className = "journey-step-data";
  tip.hidden = true;
  parent.append(tip);
  return {
    show: (step, pointer) => {
      tip.textContent = stepDataText(step);
      tip.style.left = `${pointer.x + TIP_OFFSET_PX}px`;
      tip.style.top = `${pointer.y + TIP_OFFSET_PX}px`;
      tip.hidden = false;
    },
    hide: () => {
      tip.hidden = true;
    },
    shown: () => (tip.hidden ? null : tip.textContent),
  };
}

export function stepDataText(step: Step): string {
  if (!step.data) return "No type information for this step";
  const goingIn = step.data.in.length > 0 ? step.data.in.join(", ") : "nothing";
  return `${goingIn} → ${step.data.out}`;
}

export function stepUnder(pointer: ScreenPoint, journey: HoverableJourney): Step | null {
  const currentArc = journey.arcs[journey.current];
  if (currentArc && journey.pulseOnScreen && distance(pointer, journey.pulseOnScreen) <= PULSE_REACH_PX) return currentArc.step;
  let nearest: { step: Step; distance: number } | null = null;
  for (const arc of journey.arcs) {
    if (arc.state === "hidden") continue;
    const away = distanceToArc(pointer, arc, journey.toScreen);
    if (away <= ARC_REACH_PX && (!nearest || away < nearest.distance)) nearest = { step: arc.step, distance: away };
  }
  return nearest?.step ?? null;
}

function distanceToArc(pointer: ScreenPoint, arc: JourneyArc, toScreen: (point: THREE.Vector3) => ScreenPoint): number {
  const points = arc.curve().getPoints(ARC_SAMPLES).map(toScreen);
  let nearest = Infinity;
  for (let index = 1; index < points.length; index++) {
    nearest = Math.min(nearest, distanceToSegment(pointer, points[index - 1]!, points[index]!));
  }
  return nearest;
}

function distanceToSegment(point: ScreenPoint, start: ScreenPoint, end: ScreenPoint): number {
  const along = { x: end.x - start.x, y: end.y - start.y };
  const lengthSquared = along.x ** 2 + along.y ** 2;
  const share = lengthSquared === 0 ? 0 : ((point.x - start.x) * along.x + (point.y - start.y) * along.y) / lengthSquared;
  const clamped = Math.max(0, Math.min(1, share));
  return distance(point, { x: start.x + clamped * along.x, y: start.y + clamped * along.y });
}

function distance(a: ScreenPoint, b: ScreenPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
