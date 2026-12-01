import * as THREE from "three";
import type { Behaviour } from "../galaxy.js";
import type { JourneySmokeTestHooks, JourneyState } from "./smoke-test-hooks.js";

export type JourneyStage = {
  starIds(): string[];
  starObject(id: string): THREE.Object3D | undefined;
  galaxyPosition(id: string): THREE.Vector3;
  starOpacity(id: string): number;
  setStarOpacity(id: string, opacity: number): void;
  galaxyOpacity(id: string): number;
  camera(): THREE.PerspectiveCamera;
  orbitTarget(): THREE.Vector3;
  orbitCentre(): THREE.Vector3;
  viewSize(): { width: number; height: number };
  clearArea(): { left: number; right: number };
};

export type JourneyMode = {
  open(behaviour: Behaviour): void;
  close(): void;
  isOpen(): boolean;
  starsInTheirPlace(): boolean;
  handleKey(event: KeyboardEvent): boolean;
  update(elapsedMs: number): void;
  onChange(listener: () => void): void;
  smokeTestHooks(): JourneySmokeTestHooks;
};

type OpenJourney = { behaviour: Behaviour; lineUp: string[]; targets: Map<string, THREE.Vector3> };

const OPACITY_OF_STARS_OUTSIDE_THE_JOURNEY = 0.08;
const GLIDE_MS = 250;
const LARGEST_GAP_PX = 220;
const ARCH_OVER_WIDTH = 0.12;
const IN_PLACE_DISTANCE = 0.01;
const SETTLED_OPACITY_DIFFERENCE = 0.002;

export function firstVisitOrder(behaviour: Behaviour): string[] {
  const order = [behaviour.star];
  for (const step of behaviour.journey) {
    for (const id of [step.from, step.to]) if (!order.includes(id)) order.push(id);
  }
  return order;
}

export function createJourneyMode(element: HTMLElement, stage: JourneyStage): JourneyMode {
  let journey: OpenJourney | null = null;
  const away = new Set<string>();
  const listeners: Array<() => void> = [];
  let opacitiesSettled = true;
  const title = document.createElement("span");
  title.className = "journey-title";
  const closeButton = document.createElement("button");
  closeButton.id = "journey-close";
  closeButton.type = "button";
  closeButton.ariaLabel = "Close journey";
  closeButton.textContent = "×";
  closeButton.addEventListener("click", () => close());
  element.append(title, closeButton);
  element.hidden = true;
  document.body.dataset.mode = "galaxy";

  const notify = () => {
    for (const listener of listeners) listener();
  };

  function open(behaviour: Behaviour): void {
    const lineUp = firstVisitOrder(behaviour).filter((id) => stage.starObject(id));
    const targets = lineUpTargets(lineUp, stage);
    journey = { behaviour, lineUp, targets };
    for (const id of lineUp) away.add(id);
    opacitiesSettled = false;
    title.textContent = behaviour.name;
    element.hidden = false;
    document.body.dataset.mode = "journey";
    notify();
  }

  function close(): void {
    if (!journey) return;
    journey = null;
    opacitiesSettled = false;
    element.hidden = true;
    document.body.dataset.mode = "galaxy";
    notify();
  }

  function targetOf(id: string): THREE.Vector3 {
    return journey?.targets.get(id) ?? stage.galaxyPosition(id);
  }

  function opacityGoalOf(id: string): number {
    if (!journey || journey.targets.has(id)) return stage.galaxyOpacity(id);
    return OPACITY_OF_STARS_OUTSIDE_THE_JOURNEY;
  }

  function glideStars(settle: number): void {
    for (const id of away) {
      const object = stage.starObject(id);
      if (!object) continue;
      const target = targetOf(id);
      object.position.lerp(target, settle);
      if (object.position.distanceTo(target) >= IN_PLACE_DISTANCE) continue;
      object.position.copy(target);
      if (!journey?.targets.has(id)) away.delete(id);
    }
  }

  function fadeStars(settle: number): void {
    let settled = true;
    for (const id of stage.starIds()) {
      const goal = opacityGoalOf(id);
      const opacity = stage.starOpacity(id);
      const next = Math.abs(goal - opacity) < SETTLED_OPACITY_DIFFERENCE ? goal : opacity + (goal - opacity) * settle;
      stage.setStarOpacity(id, next);
      if (next !== goal) settled = false;
    }
    opacitiesSettled = settled;
  }

  function update(elapsedMs: number): void {
    if (away.size === 0 && opacitiesSettled) return;
    const wasInPlace = starsInTheirPlace();
    const settle = 1 - Math.exp(-elapsedMs / GLIDE_MS);
    glideStars(settle);
    if (!opacitiesSettled) fadeStars(settle);
    if (!wasInPlace && starsInTheirPlace()) notify();
  }

  function starsInTheirPlace(): boolean {
    return !journey && away.size === 0;
  }

  function isSettled(): boolean {
    if (!journey || !opacitiesSettled) return false;
    return journey.lineUp.every((id) => stage.starObject(id)!.position.distanceTo(journey!.targets.get(id)!) === 0);
  }

  return {
    open,
    close,
    isOpen: () => journey !== null,
    starsInTheirPlace,
    handleKey: (event) => {
      if (event.key !== "Escape" || !journey) return false;
      close();
      return true;
    },
    update,
    onChange: (listener) => listeners.push(listener),
    smokeTestHooks: () => ({
      journey: (): JourneyState | null =>
        journey && { behaviour: journey.behaviour.name, lineUp: [...journey.lineUp], settled: isSettled() },
      starsAwayFromTheirPlace: () =>
        stage
          .starIds()
          .filter((id) => {
            const object = stage.starObject(id);
            return object && object.position.distanceTo(stage.galaxyPosition(id)) >= IN_PLACE_DISTANCE;
          })
          .sort(),
    }),
  };
}

function lineUpTargets(lineUp: string[], stage: JourneyStage): Map<string, THREE.Vector3> {
  const camera = stage.camera();
  const { width, height } = stage.viewSize();
  const distance = camera.position.distanceTo(stage.orbitTarget());
  const pixelsPerUnit = height / (2 * distance * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
  const area = stage.clearArea();
  const spanPx = Math.min(area.right - area.left, (lineUp.length - 1) * LARGEST_GAP_PX);
  const middlePx = (area.left + area.right) / 2;
  const centre = stage.orbitCentre();
  return new Map(
    lineUp.map((id, order) => {
      const along = lineUp.length === 1 ? 0.5 : order / (lineUp.length - 1);
      const acrossPx = middlePx - spanPx / 2 + along * spanPx - width / 2;
      const risePx = ARCH_OVER_WIDTH * spanPx * (1 - (2 * along - 1) ** 2);
      const position = centre
        .clone()
        .addScaledVector(right, acrossPx / pixelsPerUnit)
        .addScaledVector(up, risePx / pixelsPerUnit);
      return [id, position];
    }),
  );
}
