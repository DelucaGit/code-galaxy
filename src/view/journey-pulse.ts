import * as THREE from "three";
import { STARLIGHT_COLOUR } from "./colours.js";
import type { ScreenPoint } from "./smoke-test-hooks.js";

const PULSE_TRAVEL_MS = 700;
const PULSE_RADIUS = 1.6;

export type JourneyPulse = {
  travelAlong(curve: () => THREE.Curve<THREE.Vector3>, functionName: string, repeated?: boolean, trailLost?: string): void;
  update(elapsedMs: number, toScreen: (point: THREE.Vector3) => ScreenPoint): void;
  position(): THREE.Vector3 | null;
  hide(): void;
};

export function createJourneyPulse(scene: THREE.Object3D, labelParent: HTMLElement): JourneyPulse {
  const pulse = new THREE.Mesh(new THREE.SphereGeometry(PULSE_RADIUS, 16, 16), new THREE.MeshBasicMaterial({ color: STARLIGHT_COLOUR }));
  pulse.visible = false;
  scene.add(pulse);
  const label = document.createElement("div");
  label.className = "journey-pulse-label";
  label.hidden = true;
  const trailLostReason = document.createElement("div");
  trailLostReason.className = "journey-trail-lost";
  trailLostReason.hidden = true;
  labelParent.append(label, trailLostReason);
  let curve: (() => THREE.Curve<THREE.Vector3>) | null = null;
  let travelled = 0;

  return {
    travelAlong: (nextCurve, functionName, repeated = false, trailLost) => {
      curve = nextCurve;
      travelled = 0;
      label.replaceChildren(functionName);
      if (repeated) label.append(" ", repeatMarker());
      trailLostReason.textContent = trailLost ?? "";
      trailLostReason.hidden = true;
    },
    update: (elapsedMs, toScreen) => {
      if (!curve) return;
      travelled = Math.min(1, travelled + elapsedMs / PULSE_TRAVEL_MS);
      pulse.position.copy(curve().getPoint(easeOut(travelled)));
      pulse.visible = true;
      const onScreen = toScreen(pulse.position);
      label.style.left = `${onScreen.x}px`;
      label.style.top = `${onScreen.y}px`;
      label.hidden = false;
      trailLostReason.style.left = label.style.left;
      trailLostReason.style.top = label.style.top;
      trailLostReason.hidden = trailLostReason.textContent === "";
    },
    position: () => (curve && pulse.visible ? pulse.position.clone() : null),
    hide: () => {
      curve = null;
      pulse.visible = false;
      label.hidden = true;
      trailLostReason.hidden = true;
    },
  };
}

function repeatMarker(): HTMLElement {
  const marker = document.createElement("span");
  marker.className = "journey-pulse-repeat";
  marker.textContent = "↻ repeats";
  return marker;
}

function easeOut(progress: number): number {
  return 1 - (1 - progress) ** 3;
}
