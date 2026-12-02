import * as THREE from "three";
import type { Behaviour, Step } from "../galaxy.js";
import { createJourneyArcs, type JourneyArcs } from "./journey-arcs.js";
import { createJourneyOpenedStar, foldedCallsOfVisit } from "./journey-opened-star.js";
import { createJourneyPulse } from "./journey-pulse.js";
import { createJourneyStepControls } from "./journey-step-controls.js";
import { createJourneyStepData, stepUnder } from "./journey-step-data.js";
import { glidedOpacity } from "./opacity-glide.js";
import { createJourneyStepping, type JourneyStepping } from "./journey-stepping.js";
import type { ScreenPoint } from "./screen-point.js";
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
  scene(): THREE.Object3D;
  toScreen(point: THREE.Vector3): ScreenPoint;
  showStep(step: Step | null): void;
};

export type JourneyMode = {
  open(behaviour: Behaviour): void;
  close(): void;
  lineUpAgain(): void;
  isOpen(): boolean;
  starsInTheirPlace(): boolean;
  handleKey(event: KeyboardEvent): boolean;
  hoverAt(pointer: ScreenPoint | null): void;
  clickStar(id: string): void;
  update(elapsedMs: number): void;
  onChange(listener: () => void): void;
  smokeTestHooks(): JourneySmokeTestHooks;
};

type OpenJourney = {
  behaviour: Behaviour;
  lineUp: string[];
  targets: Map<string, THREE.Vector3>;
  stepping: JourneyStepping;
  arcs: JourneyArcs;
};

const OPACITY_OF_STARS_OUTSIDE_THE_JOURNEY = 0.08;
const GLIDE_MS = 250;
const LARGEST_GAP_PX = 220;
const ARCH_OVER_WIDTH = 0.12;
const IN_PLACE_DISTANCE = 0.01;
const KEY_ACTIONS: Record<string, "close" | "next" | "previous"> = { Escape: "close", ArrowRight: "next", ArrowLeft: "previous" };

export function firstVisitOrder(behaviour: Behaviour): string[] {
  const order = [behaviour.star];
  for (const step of behaviour.journey) {
    for (const id of [step.from, step.to]) if (!order.includes(id)) order.push(id);
  }
  return order;
}

export function createJourneyMode(element: HTMLElement, stage: JourneyStage): JourneyMode {
  let journey: OpenJourney | null = null;
  const starsOutOfTheirPlace = new Set<string>();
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
  const stepControls = createJourneyStepControls(element, closeButton, { previous: () => moveBy(-1), next: () => moveBy(1) });
  const pulse = createJourneyPulse(stage.scene(), document.body);
  const stepData = createJourneyStepData(document.body);
  const openedStar = createJourneyOpenedStar(document.body);

  const notify = () => {
    for (const listener of listeners) listener();
  };

  function open(behaviour: Behaviour): void {
    const lineUp = firstVisitOrder(behaviour).filter((id) => stage.starObject(id));
    const targets = lineUpTargets(lineUp, stage);
    journey?.arcs.remove();
    openedStar.close();
    const stepping = createJourneyStepping(behaviour.journey);
    const arcs = createJourneyArcs(behaviour.journey, {
      scene: stage.scene(),
      positionOf: positionOfStar,
      up: cameraUp,
      toScreen: stage.toScreen,
      labelParent: document.body,
    });
    journey = { behaviour, lineUp, targets, stepping, arcs };
    for (const id of lineUp) starsOutOfTheirPlace.add(id);
    opacitiesSettled = false;
    title.textContent = behaviour.name;
    element.hidden = false;
    document.body.dataset.mode = "journey";
    showCurrentStep();
    notify();
  }

  function showCurrentStep(): void {
    if (!journey) return;
    stepData.hide();
    const { stepping, arcs } = journey;
    const step = stepping.currentStep();
    stage.showStep(step ?? null);
    showOpenedStarAtCurrentStep();
    if (!step) {
      stepControls.showNoSteps();
      pulse.hide();
      return;
    }
    arcs.setStates(stepping.arcStateOf);
    stepControls.show({
      number: stepping.current() + 1,
      total: stepping.steps.length,
      hasPrevious: stepping.hasPrevious(),
      hasNext: stepping.hasNext(),
    });
    pulse.travelAlong(arcs.arcs[stepping.current()]!.curve, pulseLabelOf(step), step.repeated === true, step.trailLost);
  }

  function clickStar(id: string): void {
    if (!journey?.lineUp.includes(id)) return;
    if (openedStar.opened()?.star === id) openedStar.close();
    else openStar(id);
  }

  function openStar(id: string): void {
    if (journey) openedStar.open(id, foldedCallsOfVisit(journey.behaviour, id, journey.stepping.current()));
  }

  function showOpenedStarAtCurrentStep(): void {
    const opened = openedStar.opened();
    if (opened) openStar(opened.star);
  }

  function moveBy(steps: number): void {
    if (journey?.stepping.goTo(journey.stepping.current() + steps)) showCurrentStep();
  }

  function positionOfStar(id: string): THREE.Vector3 {
    return stage.starObject(id)?.position ?? stage.galaxyPosition(id);
  }

  function cameraUp(): THREE.Vector3 {
    return new THREE.Vector3(0, 1, 0).applyQuaternion(stage.camera().quaternion);
  }

  function close(): void {
    if (!journey) return;
    journey.arcs.remove();
    pulse.hide();
    stepData.hide();
    openedStar.close();
    journey = null;
    stage.showStep(null);
    opacitiesSettled = false;
    element.hidden = true;
    document.body.dataset.mode = "galaxy";
    notify();
  }

  function lineUpAgain(): void {
    if (!journey) return;
    journey.targets = lineUpTargets(journey.lineUp, stage);
    for (const id of journey.lineUp) starsOutOfTheirPlace.add(id);
  }

  function targetOf(id: string): THREE.Vector3 {
    return journey?.targets.get(id) ?? stage.galaxyPosition(id);
  }

  function opacityGoalOf(id: string): number {
    if (!journey || journey.targets.has(id)) return stage.galaxyOpacity(id);
    return OPACITY_OF_STARS_OUTSIDE_THE_JOURNEY;
  }

  function glideStars(fractionOfTheWay: number): void {
    for (const id of starsOutOfTheirPlace) {
      const object = stage.starObject(id);
      if (!object) continue;
      const target = targetOf(id);
      object.position.lerp(target, fractionOfTheWay);
      if (object.position.distanceTo(target) >= IN_PLACE_DISTANCE) continue;
      object.position.copy(target);
      if (!journey?.targets.has(id)) starsOutOfTheirPlace.delete(id);
    }
  }

  function fadeStars(fractionOfTheWay: number): void {
    let settled = true;
    for (const id of stage.starIds()) {
      const goal = opacityGoalOf(id);
      const next = glidedOpacity(stage.starOpacity(id), goal, fractionOfTheWay);
      stage.setStarOpacity(id, next);
      if (next !== goal) settled = false;
    }
    opacitiesSettled = settled;
  }

  function update(elapsedMs: number): void {
    const fractionOfTheWay = 1 - Math.exp(-elapsedMs / GLIDE_MS);
    moveStars(fractionOfTheWay);
    if (!journey) return;
    journey.arcs.update(fractionOfTheWay);
    pulse.update(elapsedMs, stage.toScreen);
  }

  function moveStars(fractionOfTheWay: number): void {
    if (starsOutOfTheirPlace.size === 0 && opacitiesSettled) return;
    const wasInPlace = starsInTheirPlace();
    glideStars(fractionOfTheWay);
    if (!opacitiesSettled) fadeStars(fractionOfTheWay);
    if (!wasInPlace && starsInTheirPlace()) notify();
  }

  function hoverAt(pointer: ScreenPoint | null): void {
    const step =
      journey &&
      pointer &&
      stepUnder(pointer, { arcs: journey.arcs.arcs, current: journey.stepping.current(), pulseOnScreen: pulseOnScreen(), toScreen: stage.toScreen });
    if (step) stepData.show(step, pointer!);
    else stepData.hide();
  }

  function pulseOnScreen(): ScreenPoint | null {
    const position = pulse.position();
    return position && stage.toScreen(position);
  }

  function starsInTheirPlace(): boolean {
    return !journey && starsOutOfTheirPlace.size === 0;
  }

  function isSettled(): boolean {
    if (!journey || !opacitiesSettled) return false;
    return journey.lineUp.every((id) => stage.starObject(id)!.position.distanceTo(journey!.targets.get(id)!) === 0);
  }

  return {
    open,
    close,
    lineUpAgain,
    isOpen: () => journey !== null,
    starsInTheirPlace,
    handleKey: (event) => {
      if (!journey) return false;
      const action = KEY_ACTIONS[event.key];
      if (!action) return false;
      if (action === "close" && openedStar.opened()) openedStar.close();
      else if (action === "close") close();
      else moveBy(action === "next" ? 1 : -1);
      return true;
    },
    hoverAt,
    clickStar,
    update,
    onChange: (listener) => listeners.push(listener),
    smokeTestHooks: () => ({
      journey: (): JourneyState | null =>
        journey && { behaviour: journey.behaviour.name, lineUp: [...journey.lineUp], settled: isSettled() },
      backInGalaxyMode: starsInTheirPlace,
      starsAwayFromTheirPlace: () =>
        stage
          .starIds()
          .filter((id) => {
            const object = stage.starObject(id);
            return object && object.position.distanceTo(stage.galaxyPosition(id)) >= IN_PLACE_DISTANCE;
          })
          .sort(),
      journeyStep: () => {
        const step = journey?.stepping.currentStep();
        if (!step) return null;
        return {
          number: journey!.stepping.current() + 1,
          total: journey!.stepping.steps.length,
          function: step.function,
          ...(step.repeated && { repeated: true }),
          ...(step.returns && { returns: true }),
        };
      },
      journeyArcs: () =>
        (journey?.arcs.arcs ?? []).map((arc) => ({
          state: arc.state,
          opacity: arc.opacity(),
          middleOnScreen: stage.toScreen(arc.curve().getPoint(0.5)),
          colour: arc.colour,
          branch: arc.step.branch ? { path: arc.step.branch.path, condition: arc.step.branch.condition } : null,
        })),
      journeyPulseOnScreen: pulseOnScreen,
      journeyStepData: () => stepData.shown(),
      journeyTrailLost: () => journey?.stepping.currentStep()?.trailLost ?? null,
      openedStar: () => openedStar.opened(),
    }),
  };
}

function pulseLabelOf(step: Step): string {
  return step.returns ? `← ${step.function}` : step.function;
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
