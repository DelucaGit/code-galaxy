import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { SPACE_COLOUR, STARLIGHT_COLOUR } from "../colours.js";
import { starlightMaker } from "../starlight.js";
import { sunMaker } from "../sun.js";
import { BEHAVIOUR, STARS, type PrototypeStep } from "./journey-data.js";

type Variant = { key: string; name: string; roadTravelled: boolean; returnArcs: boolean; stepList: boolean; numbers: boolean };

const VARIANTS: Variant[] = [
  { key: "A", name: "Road travelled", roadTravelled: true, returnArcs: true, stepList: false, numbers: false },
  { key: "B", name: "No return arcs", roadTravelled: false, returnArcs: false, stepList: false, numbers: false },
  { key: "C", name: "Step list", roadTravelled: false, returnArcs: true, stepList: true, numbers: false },
  { key: "D", name: "Numbered arcs", roadTravelled: false, returnArcs: true, stepList: false, numbers: true },
  { key: "E", name: "No return arcs + step list", roadTravelled: false, returnArcs: false, stepList: true, numbers: false },
];

const BRANCH_COLOURINGS = [
  { name: "Mint, one colour for every path", colours: ["#3ee6c4", "#3ee6c4", "#3ee6c4"] },
  { name: "Magenta, one colour for every path", colours: ["#ff5fd2", "#ff5fd2", "#ff5fd2"] },
  { name: "Lime, one colour for every path", colours: ["#a6ff5c", "#a6ff5c", "#a6ff5c"] },
  { name: "A colour per path: mint, magenta, lime", colours: ["#3ee6c4", "#ff5fd2", "#a6ff5c"] },
];

const ACROSS = 24;
const JOURNEY_LEFT_PX = 450;
const JOURNEY_RIGHT_PX = 90;
const JOURNEY_PLANE_Z = 70;
const GALAXY_RADIUS = 90;
const CURVE_POINTS = 32;
const SETTLE_RATE = 4;
const PULSE_SECONDS = 0.7;

const params = new URLSearchParams(location.search);
let variantIndex = Math.max(0, VARIANTS.findIndex((v) => v.key === params.get("variant")));
let colouringIndex = 0;
let journeyOpen = false;
let stepIndex = 0;
let pulseProgress = 1;

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(window.devicePixelRatio);
renderer.setSize(innerWidth, innerHeight);
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(SPACE_COLOUR);
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 1, 5000);
camera.position.set(0, 0, 260);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.9, 0.4, 0.05));

const makeStarlight = starlightMaker();
const makeSun = sunMaker();

const journeyStarIds = firstVisitOrder(BEHAVIOUR.steps);
const matchingCallOf = matchingCalls(BEHAVIOUR.steps);

type StarObject = {
  id: string;
  sprite: THREE.Sprite;
  galaxyPosition: THREE.Vector3;
  target: THREE.Vector3;
  fullOpacity: number;
  label: HTMLElement;
};

const stars = new Map<string, StarObject>();
STARS.forEach((star, index) => {
  const sprite = star.kind === "sun" ? makeSun(20) : makeStarlight(star.kind, star.kind === "entry-point" ? 9 : star.kind === "test-star" ? 4 : 6.5);
  const galaxyPosition = star.kind === "sun" ? new THREE.Vector3() : spherePoint(index);
  sprite.position.copy(galaxyPosition);
  scene.add(sprite);
  const label = htmlLabel("star-label", shortName(star.id));
  stars.set(star.id, { id: star.id, sprite, galaxyPosition, target: galaxyPosition.clone(), fullOpacity: sprite.material.opacity, label });
});

type StepObject = { step: PrototypeStep; line: THREE.Line; tag?: HTMLElement; number: HTMLElement };
const stepObjects: StepObject[] = BEHAVIOUR.steps.map((step) => {
  const line = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(Array.from({ length: CURVE_POINTS + 1 }, () => new THREE.Vector3())),
    new THREE.LineBasicMaterial({ color: STARLIGHT_COLOUR, transparent: true, opacity: 0, depthWrite: false }),
  );
  scene.add(line);
  const firstOfItsPath = step.branch && BEHAVIOUR.steps.find((s) => s.branch?.path === step.branch!.path) === step;
  const tag = firstOfItsPath ? htmlLabel("branch-label", `result.kind === ${step.branch!.condition}`) : undefined;
  const number = htmlLabel("number-label", String(BEHAVIOUR.steps.indexOf(step) + 1));
  return { step, line, tag, number };
});

const forkTag = htmlLabel("fork-label", `splits on ${BEHAVIOUR.forkQuestion} · ${BEHAVIOUR.endedPaths.join(" · ")}`);

const pulse = new THREE.Mesh(new THREE.SphereGeometry(1.4, 16, 16), new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0 }));
scene.add(pulse);
const pulseTag = htmlLabel("pulse-label", "");

const cameraTarget = { position: new THREE.Vector3(0, 0, 260), lookAt: new THREE.Vector3() };

buildPanel();
buildStepList();
buildSwitcher();
applyBranchColours();
render();

let last = performance.now();
renderer.setAnimationLoop((now) => {
  const seconds = Math.min(0.1, (now - last) / 1000);
  last = now;
  const settle = 1 - Math.exp(-seconds * SETTLE_RATE);
  for (const star of stars.values()) {
    star.sprite.position.lerp(star.target, settle);
    const inJourney = journeyStarIds.includes(star.id);
    const opacityGoal = !journeyOpen || inJourney ? star.fullOpacity : 0.08;
    star.sprite.material.opacity += (opacityGoal - star.sprite.material.opacity) * settle;
    placeLabel(star.label, star.sprite.position, journeyOpen && inJourney, journeyStarIds.indexOf(star.id) % 2 === 0 ? 22 : -22);
  }
  updateCurves(settle);
  updatePulse(seconds, settle);
  camera.position.lerp(cameraTarget.position, settle);
  controls.target.lerp(cameraTarget.lookAt, settle);
  controls.update();
  composer.render();
});

addEventListener("resize", () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
  if (journeyOpen) placeJourneyStars();
});

addEventListener("keydown", (event) => {
  if (event.key === "Escape") closeJourney();
  if (event.key === "ArrowRight" && journeyOpen) goToStep(stepIndex + 1);
  if (event.key === "ArrowLeft" && journeyOpen) goToStep(stepIndex - 1);
  if (event.key === "]") switchVariant(1);
  if (event.key === "[") switchVariant(-1);
  if (event.key.toLowerCase() === "c") {
    colouringIndex = (colouringIndex + 1) % BRANCH_COLOURINGS.length;
    applyBranchColours();
    render();
  }
});

function openJourney() {
  journeyOpen = true;
  stepIndex = 0;
  pulseProgress = 0;
  placeJourneyStars();
  render();
}

function closeJourney() {
  journeyOpen = false;
  for (const star of stars.values()) star.target.copy(star.galaxyPosition);
  cameraTarget.position.set(0, 0, 260);
  cameraTarget.lookAt.set(0, 0, 0);
  render();
}

function goToStep(next: number) {
  const clamped = Math.max(0, Math.min(BEHAVIOUR.steps.length - 1, next));
  if (clamped === stepIndex) return;
  stepIndex = clamped;
  pulseProgress = 0;
  render();
}

function switchVariant(delta: number) {
  variantIndex = (variantIndex + delta + VARIANTS.length) % VARIANTS.length;
  const url = new URL(location.href);
  url.searchParams.set("variant", VARIANTS[variantIndex]!.key);
  history.replaceState(null, "", url);
  if (journeyOpen) placeJourneyStars();
  render();
}

function placeJourneyStars() {
  const width = (journeyStarIds.length - 1) * ACROSS;
  journeyStarIds.forEach((id, order) => {
    const x = order * ACROSS - width / 2;
    const y = -((x * x) / (width * width)) * 30 + 10;
    stars.get(id)!.target.set(x, y, JOURNEY_PLANE_Z);
  });
  fitJourneyBetween(JOURNEY_LEFT_PX, innerWidth - JOURNEY_RIGHT_PX, width);
}

function fitJourneyBetween(leftPx: number, rightPx: number, width: number) {
  const pixelsPerUnit = (rightPx - leftPx) / width;
  const halfHeightPerDistance = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const distance = innerHeight / (2 * halfHeightPerDistance * pixelsPerUnit);
  const centreX = -width / 2 - (leftPx - innerWidth / 2) / pixelsPerUnit;
  cameraTarget.position.set(centreX, 0, JOURNEY_PLANE_Z + distance);
  cameraTarget.lookAt.set(centreX, 0, JOURNEY_PLANE_Z);
}

function curveOf(step: PrototypeStep): THREE.Curve<THREE.Vector3> {
  const a = stars.get(step.from)!.sprite.position;
  const b = stars.get(step.to)!.sprite.position;
  const earlier = journeyStarIds.indexOf(step.from) < journeyStarIds.indexOf(step.to) ? a : b;
  const later = earlier === a ? b : a;
  const along = later.clone().sub(earlier);
  const normal = new THREE.Vector3(-along.y, along.x, 0).normalize();
  const bulge = along.length() * 0.35 * (step.direction === "call" ? 1 : -1);
  const branchSpread = step.branch ? (step.branch.path + 1) * 0.25 : 0;
  const control = a.clone().add(b).multiplyScalar(0.5).add(normal.multiplyScalar(bulge * (1 + branchSpread)));
  return new THREE.QuadraticBezierCurve3(a.clone(), control, b.clone());
}

function drawnStepIndex(index: number): number {
  const step = BEHAVIOUR.steps[index]!;
  if (VARIANTS[variantIndex]!.returnArcs || step.direction === "call") return index;
  return matchingCallOf.get(index) ?? index;
}

function arcOpacity(index: number): number {
  if (!journeyOpen) return 0;
  const variant = VARIANTS[variantIndex]!;
  const step = BEHAVIOUR.steps[index]!;
  if (!variant.returnArcs && step.direction === "return" && matchingCallOf.has(index)) return 0;
  const current = drawnStepIndex(stepIndex) === index;
  if (current) return 0.95;
  if (!variant.roadTravelled) return step.branch ? 0.45 : 0.22;
  if (index < stepIndex) return step.branch ? 0.35 : 0.2;
  if (index === stepIndex + 1) return 0.07;
  return 0;
}

function updateCurves(settle: number) {
  const variant = VARIANTS[variantIndex]!;
  stepObjects.forEach(({ line, tag, number }, index) => {
    const points = curveOf(BEHAVIOUR.steps[index]!).getPoints(CURVE_POINTS);
    const position = line.geometry.attributes.position as THREE.BufferAttribute;
    points.forEach((p, i) => position.setXYZ(i, p.x, p.y, p.z));
    position.needsUpdate = true;
    const goal = arcOpacity(index);
    const material = line.material as THREE.LineBasicMaterial;
    material.opacity += (goal - material.opacity) * settle;
    const middle = points[Math.floor(CURVE_POINTS / 2)]!;
    if (tag) placeLabel(tag, middle, journeyOpen && goal > 0.1, variant.numbers ? 18 : 0);
    placeLabel(number, middle, journeyOpen && variant.numbers, 0);
    number.classList.toggle("current", index === stepIndex);
  });
  placeLabel(forkTag, stars.get(BEHAVIOUR.forkAt)!.sprite.position, journeyOpen, 70);
}

function updatePulse(seconds: number, settle: number) {
  pulseProgress = Math.min(1, pulseProgress + seconds / PULSE_SECONDS);
  const eased = 1 - Math.pow(1 - pulseProgress, 3);
  const drawn = drawnStepIndex(stepIndex);
  const travel = drawn === stepIndex ? eased : 1 - eased;
  const point = curveOf(BEHAVIOUR.steps[drawn]!).getPoint(travel);
  pulse.position.copy(point);
  const pulseMaterial = pulse.material as THREE.MeshBasicMaterial;
  pulseMaterial.opacity += ((journeyOpen ? 1 : 0) - pulseMaterial.opacity) * settle;
  placeLabel(pulseTag, point, journeyOpen, -22);
}

function applyBranchColours() {
  const colours = BRANCH_COLOURINGS[colouringIndex]!.colours;
  for (const { step, line, tag } of stepObjects) {
    const colour = step.branch ? colours[step.branch.path]! : STARLIGHT_COLOUR;
    (line.material as THREE.LineBasicMaterial).color.set(colour);
    if (tag) tag.style.color = colour;
  }
  document.querySelectorAll<HTMLElement>("#steps li").forEach((item, index) => {
    const branch = BEHAVIOUR.steps[index]!.branch;
    item.style.borderLeftColor = branch ? colours[branch.path]! : "transparent";
  });
}

function render() {
  const step = BEHAVIOUR.steps[stepIndex]!;
  const variant = VARIANTS[variantIndex]!;
  pulseTag.textContent = step.name;
  document.querySelector("#switcher-label")!.textContent = `${variant.key} · ${variant.name}`;
  document.querySelector("#state")!.innerHTML = [
    `<b>Layout</b> ${variant.key} · ${variant.name}`,
    `<b>Branch colour</b> ${BRANCH_COLOURINGS[colouringIndex]!.name}`,
    `<b>Mode</b> ${journeyOpen ? "journey" : "galaxy"}`,
    journeyOpen ? `<b>Step</b> ${stepIndex + 1} / ${BEHAVIOUR.steps.length}` : "",
    journeyOpen ? `<b>Call</b> ${step.name}` : "",
    journeyOpen ? `<b>From</b> ${shortName(step.from)} <b>to</b> ${shortName(step.to)}` : "",
    journeyOpen && step.branch ? `<b>Branch</b> result.kind === ${step.branch.condition}` : "",
  ]
    .filter(Boolean)
    .join("<br>");
  renderStepList(variant);
}

function renderStepList(variant: Variant) {
  const list = document.querySelector<HTMLElement>("#steps")!;
  list.style.display = journeyOpen && variant.stepList ? "block" : "none";
  list.querySelectorAll("li").forEach((item, index) => item.classList.toggle("current", index === stepIndex));
  if (journeyOpen && variant.stepList) list.querySelector("li.current")?.scrollIntoView({ block: "nearest" });
}

function buildStepList() {
  const list = document.querySelector("#steps ol")!;
  BEHAVIOUR.steps.forEach((step, index) => {
    const item = document.createElement("li");
    item.className = step.direction;
    const firstOfItsPath = step.branch && BEHAVIOUR.steps.find((s) => s.branch?.path === step.branch!.path) === step;
    const condition = firstOfItsPath ? `<div class="condition">if result.kind === ${step.branch!.condition}</div>` : "";
    const route = step.direction === "call" ? `${shortName(step.from)} → ${shortName(step.to)}` : `back to ${shortName(step.to)}`;
    item.innerHTML = `${condition}<span class="number">${index + 1}.</span> <span class="name">${step.name}</span> <span class="route">${route}</span>`;
    item.addEventListener("click", () => goToStep(index));
    list.appendChild(item);
  });
}

function buildPanel() {
  const panel = document.querySelector("#behaviours")!;
  const button = document.createElement("button");
  button.innerHTML = `<b>${BEHAVIOUR.name}</b> · ${BEHAVIOUR.steps.length} steps<br><small>${BEHAVIOUR.tests.map((t) => `"${t}"`).join(", ")}</small>`;
  button.addEventListener("click", openJourney);
  panel.appendChild(button);
  const placeholder = document.createElement("button");
  placeholder.disabled = true;
  placeholder.innerHTML = `<b>startGalaxyServer</b> · 4 steps<br><small>only one journey in this prototype</small>`;
  panel.appendChild(placeholder);
}

function buildSwitcher() {
  document.querySelector("#previous")!.addEventListener("click", () => switchVariant(-1));
  document.querySelector("#next")!.addEventListener("click", () => switchVariant(1));
}

function firstVisitOrder(steps: PrototypeStep[]): string[] {
  const order: string[] = [];
  for (const step of steps) for (const id of [step.from, step.to]) if (!order.includes(id)) order.push(id);
  return order;
}

function matchingCalls(steps: PrototypeStep[]): Map<number, number> {
  const matches = new Map<number, number>();
  steps.forEach((step, index) => {
    if (step.direction !== "return") return;
    for (let earlier = index - 1; earlier >= 0; earlier--) {
      const candidate = steps[earlier]!;
      if (candidate.direction === "call" && candidate.from === step.to && candidate.to === step.from) {
        matches.set(index, earlier);
        return;
      }
    }
  });
  return matches;
}

function spherePoint(index: number): THREE.Vector3 {
  const golden = Math.PI * (3 - Math.sqrt(5));
  const y = 1 - ((index * 7) % STARS.length) / (STARS.length - 1) * 2;
  const radius = Math.sqrt(1 - y * y);
  const angle = golden * index * 5;
  const distance = GALAXY_RADIUS * (0.45 + ((index * 37) % 11) / 20);
  return new THREE.Vector3(Math.cos(angle) * radius, y * 0.6, Math.sin(angle) * radius).multiplyScalar(distance);
}

function shortName(id: string): string {
  return id.split("/").pop()!;
}

function htmlLabel(className: string, text: string): HTMLElement {
  const element = document.createElement("div");
  element.className = `label ${className}`;
  element.textContent = text;
  document.body.appendChild(element);
  return element;
}

function placeLabel(element: HTMLElement, at: THREE.Vector3, visible: boolean, offsetY: number) {
  const projected = at.clone().project(camera);
  element.style.left = `${((projected.x + 1) / 2) * innerWidth}px`;
  element.style.top = `${((1 - projected.y) / 2) * innerHeight + offsetY}px`;
  element.style.opacity = visible ? "1" : "0";
}
