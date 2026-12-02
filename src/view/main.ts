import ForceGraph3D, { type ForceGraph3DInstance } from "3d-force-graph";
import * as THREE from "three";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import type { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { NEIGHBOUR_GALAXY_PREFIX, type Behaviour, type Galaxy, type Star } from "../galaxy.js";
import { createCodeView, type CodeView } from "./code-view.js";
import { DIRECTION_COLOURS, SPACE_COLOUR } from "./colours.js";
import { createBehaviourList, keepClearOfLegend, listedBehaviours } from "./behaviour-list.js";
import { createJourneyCodeFollower } from "./journey-code-follower.js";
import { createJourneyMode, type JourneyMode } from "./journey-mode.js";
import { createLegend, setColourVariables } from "./legend.js";
import { STAR_KIND_STYLE } from "./star-kind-style.js";
import {
  buildSolarSystem,
  connectionsBetween,
  directionsOf,
  planetCodeLines,
  planetsOf,
  textSprite,
  type Direction,
  type SolarSystem,
  type SolarSystemPlanet,
} from "./solar-system.js";
import { installSmokeTestHooks, type SmokeTestHooks } from "./smoke-test-hooks.js";
import { starlightMaker } from "./starlight.js";
import { SUN_LOOK, sunMaker } from "./sun.js";

type GraphStar = Star & { x?: number; y?: number; z?: number };
/** The library replaces source and target ids with the star objects once the layout starts. */
type GraphConnection = {
  source: string | GraphStar;
  target: string | GraphStar;
  dataFlow: string[];
};
const BLOOM = 0.9;
const BLOOM_WHILE_READING_CODE = 0.25;
const OPACITY_OF_UNINVOLVED_STARS_WHILE_READING_CODE = 0.08;
/** Galaxies this big are drawn without bloom, which costs too many frames per second (measured in #16). */
const LARGE_GALAXY = { stars: 600, connections: 3000 };
const SUN_SIZE_OVER_LARGEST_STAR = 3.5;
const MIN_FLY_IN_DISTANCE = 75;

/** "#rrggbb" with an alpha, as "rgba(r, g, b, a)". */
function withAlpha(hex: string, alpha: number): string {
  const [r, g, b] = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16));
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** The clicked star, its neighbours and what was added to the scene for it. */
class StarSelection {
  star: GraphStar | null = null;
  usesIds = new Set<string>();
  usedByIds = new Set<string>();
  solarSystem: SolarSystem | null = null;
  /** The solar system's planets, in the same order as its meshes. */
  planets: SolarSystemPlanet[] = [];
  /** The planet (index) under the pointer, on its sphere or its line. */
  hoveredPlanet: number | null = null;

  isInvolved(id: string): boolean {
    return id === this.star?.id || this.usesIds.has(id) || this.usedByIds.has(id);
  }

  /** Removes the solar system from the scene, keeping the selected star. */
  clearSolarSystem(): void {
    this.solarSystem?.dispose();
    this.solarSystem = null;
    this.planets = [];
    this.hoveredPlanet = null;
    const tip = document.getElementById("planet-tip");
    if (tip) tip.hidden = true;
  }

  clear(): void {
    this.clearSolarSystem();
    this.usesIds.clear();
    this.usedByIds.clear();
    this.star = null;
  }
}

/** Codebase name and how big the galaxy is. */
function showOverview(galaxy: Galaxy): void {
  document.title = `${galaxy.codebase} · Code Galaxy`;
  document.getElementById("title")!.textContent = galaxy.codebase;
  const count = (kind: Star["kind"]) => galaxy.stars.filter((star) => star.kind === kind).length;
  document.getElementById("stats")!.textContent = [
    counted(galaxy.stars.length - count("neighbour-galaxy"), "star", "stars"),
    counted(count("entry-point"), "entry point", "entry points"),
    counted(count("test-star"), "test star", "test stars"),
    counted(count("neighbour-galaxy"), "neighbour galaxy", "neighbour galaxies"),
    counted(galaxy.connections.length, "connection", "connections"),
  ].join(" · ");
}

function counted(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

function setUpVisibilityToggles(
  graph: ForceGraph3DInstance<GraphStar, GraphConnection>,
  toggles: Partial<Record<Star["kind"], HTMLInputElement>>,
  isVisible: (star: Star) => boolean,
  journeyMode: JourneyMode,
  onChange: () => void,
): void {
  const apply = () => {
    const endVisible = (end: string | GraphStar) => typeof end === "string" || isVisible(end);
    const connectionsShown = journeyMode.starsInTheirPlace();
    graph
      .nodeVisibility(isVisible)
      .linkVisibility((connection) => connectionsShown && endVisible(connection.source) && endVisible(connection.target));
    // Lets the smoke test see the result.
    document.body.dataset.visibleStars = String(graph.graphData().nodes.filter(isVisible).length);
    onChange();
  };
  for (const toggle of Object.values(toggles)) toggle.addEventListener("change", apply);
  journeyMode.onChange(apply);
  apply();
}

function drawGalaxy(
  element: HTMLElement,
  galaxy: Galaxy,
  isVisible: (star: Star) => boolean,
): {
  graph: ForceGraph3DInstance<GraphStar, GraphConnection>;
  refreshSolarSystem: () => void;
  journeyMode: JourneyMode;
  startJourney: (behaviour: Behaviour) => void;
} {
  const makeStarlight = starlightMaker();
  const makeSun = sunMaker();
  const stars: GraphStar[] = galaxy.stars.map((star) => ({ ...star }));
  const starsById = new Map(stars.map((star) => [star.id, star]));
  const connections: GraphConnection[] = galaxy.connections.map((c) => ({ source: c.from, target: c.to, dataFlow: c.dataFlow }));
  // A star grows with its number of connections, both ways (an import cycle counts twice).
  const connectionCounts = new Map<string, number>();
  for (const { from, to } of galaxy.connections) {
    for (const id of [from, to]) connectionCounts.set(id, (connectionCounts.get(id) ?? 0) + 1);
  }

  let zoomedToFit = false;
  let hoveredConnection: GraphConnection | null = null;
  const sprites = new Map<string, THREE.Sprite>();
  const groups = new Map<string, THREE.Group>();
  const sizes = new Map<string, number>();
  const selection = new StarSelection();
  // The sun is the main entry point: the one with the most connections. With nothing selected the camera orbits
  // around it; with a star selected, around that star; with neither, around the galaxy centre as the library does.
  const sun = stars
    .filter((star) => star.kind === "entry-point")
    .reduce<GraphStar | undefined>(
      (best, star) => (!best || (connectionCounts.get(star.id) ?? 0) > (connectionCounts.get(best.id) ?? 0) ? star : best),
      undefined,
    );
  const orbitStar = () => selection.star ?? sun;
  const starlightSize = (star: GraphStar) => (2 + Math.min(6, connectionCounts.get(star.id) ?? 0)) * 1.3 * STAR_KIND_STYLE[star.kind].size;
  const largestOtherStarlight = stars.reduce((largest, star) => (star === sun ? largest : Math.max(largest, starlightSize(star))), 0);
  const sunSize = sun ? Math.max(starlightSize(sun), SUN_SIZE_OVER_LARGEST_STAR * largestOtherStarlight) : 0;
  /** Until when the library's camera flight runs (zoom-to-fit, fly-in); the orbit centre does not follow meanwhile. */
  let cameraFlightUntil = 0;
  let draggingStar = false;
  // The library's constructor is not generic, so the star and connection types are set here.
  const graph = new ForceGraph3D(element, { controlType: "orbit" }) as unknown as ForceGraph3DInstance<GraphStar, GraphConnection>;
  graph
    .backgroundColor(SPACE_COLOUR)
    .showNavInfo(false)
    // The selected star has its own name tag.
    .nodeLabel((star) => (star.id === selection.star?.id ? "" : textLabel(starName(star))))
    .nodeThreeObject((star) => {
      const size = star === sun ? sunSize : starlightSize(star);
      const sprite = star === sun ? makeSun(size) : makeStarlight(star.kind, size);
      const group = new THREE.Group();
      group.add(sprite);
      sprites.set(star.id, sprite);
      groups.set(star.id, group);
      sizes.set(star.id, size);
      return group;
    })
    // Lines stay faint, also the selected star's: its connections show as planets' lines instead (only planets).
    // Hovering a line brightens it and shows its data flow.
    // The library's line opacity is one value for all lines, so each line's opacity is the alpha in its colour instead.
    .linkColor((connection) => withAlpha(connection === hoveredConnection ? "#c9d2ff" : "#6c78b8", 0.18))
    .linkOpacity(1)
    .linkWidth(0)
    .linkHoverPrecision(4)
    .linkLabel((connection) => connectionLabel(endId(connection.source), endId(connection.target), connection.dataFlow))
    .onLinkHover((connection) => {
      hoveredConnection = connection;
      graph.linkColor(graph.linkColor());
    })
    .cooldownTime(5000)
    .onEngineStop(() => {
      if (zoomedToFit) return;
      zoomedToFit = true;
      cameraFlightUntil = performance.now() + 800;
      if (sun) zoomToFitAround(graph, sun, 800, 40);
      else graph.zoomToFit(800, 40);
      // Lets the smoke test (and later the progress report) know that loading is done.
      document.body.dataset.galaxy = "ready";
      installSmokeTestHooks(smokeTestHooks(graph, groups, sprites, sizes, selection, codeView, journeyMode, () => orbitStar()?.id ?? null));
    })
    // A dragged star stays under the pointer: the orbit centre catches up with it once it is let go.
    .onNodeDrag(() => (draggingStar = true))
    .onNodeDragEnd(() => (draggingStar = false))
    // Planets are children of the selected star's 3D object, so the library reports a click on one as a click on
    // the selected star, or on the background when the pointer is on a planet's line.
    // Only stars can be selected: clicking a neighbour galaxy does nothing.
    .onNodeClick((star) => {
      if (journeyMode.isOpen()) return journeyMode.clickStar(star.id);
      if (!journeyMode.starsInTheirPlace() || selectHoveredPlanet()) return;
      if (star.kind !== "neighbour-galaxy") select(star);
    })
    .onBackgroundClick(() => journeyMode.starsInTheirPlace() && (selectHoveredPlanet() || select(null)))
    .graphData({ nodes: stars, links: connections });
  arrangeGalaxy(graph, connections, sun && { id: sun.id, radius: sunSize / 2 });

  const isLarge = galaxy.stars.length > LARGE_GALAXY.stars || galaxy.connections.length > LARGE_GALAXY.connections;
  const bloom = isLarge ? undefined : new UnrealBloomPass(new THREE.Vector2(element.clientWidth, element.clientHeight), BLOOM, 0.4, 0.05);
  if (bloom) graph.postProcessingComposer().addPass(bloom);
  document.body.dataset.bloom = bloom ? "on" : "off";

  const codeViewElement = document.getElementById("code-view")!;
  const codeView = createCodeView(codeViewElement, { onClose: () => (journeyMode.isOpen() ? codeFollower.close() : select(null)) });
  const fitToWindow = () => {
    const codeViewOpen = !codeViewElement.hidden;
    const narrow = window.innerWidth <= 800;
    const width = codeViewOpen && !narrow ? window.innerWidth - codeViewElement.offsetWidth - 24 : window.innerWidth;
    const height = codeViewOpen && narrow ? window.innerHeight - codeViewElement.offsetHeight - 24 : window.innerHeight;
    graph.width(width).height(height);
  };
  window.addEventListener("resize", fitToWindow);
  const side = document.getElementById("side")!;
  const journeyMode = createJourneyMode(document.getElementById("journey")!, {
    starIds: () => stars.map((star) => star.id),
    starObject: (id) => groups.get(id),
    galaxyPosition: (id) => {
      const star = starsById.get(id);
      return new THREE.Vector3(star?.x ?? 0, star?.y ?? 0, star?.z ?? 0);
    },
    starOpacity: (id) => sprites.get(id)?.material.opacity ?? 0,
    setStarOpacity: (id, opacity) => {
      const sprite = sprites.get(id);
      if (sprite) sprite.material.opacity = opacity;
    },
    galaxyOpacity: (id) => STAR_KIND_STYLE[starsById.get(id)?.kind ?? "star"].opacityWhenNothingSelected,
    camera: () => graph.camera() as THREE.PerspectiveCamera,
    orbitTarget: () => (graph.controls() as OrbitControls).target.clone(),
    orbitCentre: () => {
      const star = orbitStar();
      return star ? new THREE.Vector3(star.x ?? 0, star.y ?? 0, star.z ?? 0) : (graph.controls() as OrbitControls).target.clone();
    },
    viewSize: () => ({ width: graph.width(), height: graph.height() }),
    clearArea: () => journeyArea(side.getBoundingClientRect().right, graph.width()),
    scene: () => graph.scene(),
    toScreen: (point) => graph.graph2ScreenCoords(point.x, point.y, point.z),
    showStep: (step) => (journeyMode.isOpen() ? codeFollower.follow(step) : codeFollower.close()),
  });
  const codeFollower = createJourneyCodeFollower(document.getElementById("journey")!, document.getElementById("journey-close")!, {
    codeView,
    starOf: (id) => starsById.get(id),
    onToggle: () => {
      fitToWindow();
      journeyMode.lineUpAgain();
    },
  });
  journeyMode.onChange(() => graph.enableNodeDrag(journeyMode.starsInTheirPlace()));
  const startJourney = (behaviour: Behaviour) => {
    select(null);
    journeyMode.open(behaviour);
  };
  window.addEventListener("keydown", (event) => journeyMode.handleKey(event) || (event.key === "Escape" && select(null)));

  /** The star and planet whose lines are lit up in the code view, as "star id -> planet id", or null. */
  let litUp: string | null = null;
  /** Lights up the hovered planet's lines in the selected star's code (none: clears them), when the planet changes. */
  const lightUpCodeOf = (starId: string, planet: SolarSystemPlanet | undefined) => {
    const key = planet ? `${starId} -> ${planet.id}` : null;
    if (key === litUp) return;
    litUp = key;
    codeView.highlightLines(planet ? planetCodeLines(starId, planet, galaxy.connections) : []);
  };

  /** Opens the solar system and code view for a star, or returns to the overview (null). */
  function select(star: GraphStar | null): void {
    if (star && star.id === selection.star?.id) return;
    selection.clear();
    // The code view starts without lit-up lines, so the next hover lights them up again, even for the same planet.
    litUp = null;
    selection.star = star;
    if (star) {
      for (const connection of connections) {
        if (endId(connection.source) === star.id) selection.usesIds.add(endId(connection.target));
        if (endId(connection.target) === star.id) selection.usedByIds.add(endId(connection.source));
      }
      showSolarSystem(star);
      codeView.show(star);
    } else {
      codeView.hide();
    }
    for (const shown of stars) {
      const sprite = sprites.get(shown.id);
      if (!sprite) continue;
      sprite.material.opacity = star && !selection.isInvolved(shown.id) ? OPACITY_OF_UNINVOLVED_STARS_WHILE_READING_CODE : STAR_KIND_STYLE[shown.kind].opacityWhenNothingSelected;
    }
    if (bloom) bloom.strength = star ? BLOOM_WHILE_READING_CODE : BLOOM;
    fitToWindow();
    if (star) flyTo(star);
    document.body.dataset.selectedStar = star?.id ?? "";
    forgetHoveredName();
  }

  function forgetHoveredName(): void {
    graph.enablePointerInteraction(false).enablePointerInteraction(true);
  }

  /** The selected star's planets: its directly connected own files, without neighbour galaxies or hidden test stars. */
  function showSolarSystem(star: GraphStar): void {
    selection.clearSolarSystem();
    const isPlanet = (id: string) => {
      const other = starsById.get(id);
      return Boolean(other) && other!.kind !== "neighbour-galaxy" && isVisible(other!);
    };
    selection.planets = planetsOf(star.id, galaxy.connections, isPlanet);
    const solarSystem = buildSolarSystem(
      selection.planets.map((planet) => ({
        name: nameOf(planet.id),
        lines: directionsOf(planet).map((direction) => ({
          pulseColour: DIRECTION_COLOURS[direction],
          pulsesFrom: direction === "uses" ? ("planet" as const) : ("star" as const),
        })),
      })),
      (sizes.get(star.id) ?? 4) / 2,
    );
    const ownTag = textSprite(starName(star), "#ffffff", 30);
    ownTag.position.set(0, -((sizes.get(star.id) ?? 4) / 2 + 4), 0);
    solarSystem.group.add(ownTag);
    groups.get(star.id)?.add(solarSystem.group);
    selection.solarSystem = solarSystem;
  }

  /** Selects the planet under the pointer, if there is one, exactly like clicking its star. */
  function selectHoveredPlanet(): boolean {
    const planet = selection.hoveredPlanet === null ? undefined : selection.planets[selection.hoveredPlanet];
    const star = planet && starsById.get(planet.id);
    if (!star) return false;
    select(star);
    return true;
  }

  function flyTo(star: GraphStar): void {
    const distance = Math.max(MIN_FLY_IN_DISTANCE, distanceToFit((graph.camera() as THREE.PerspectiveCamera).fov, graph.width() / graph.height(), selection.solarSystem?.reach ?? 0));
    const ratio = 1 + distance / Math.hypot(star.x || 1, star.y || 1, star.z || 1);
    cameraFlightUntil = performance.now() + 1100;
    graph.cameraPosition({ x: (star.x ?? 0) * ratio, y: (star.y ?? 0) * ratio, z: (star.z ?? 0) * ratio }, star as { x: number; y: number; z: number }, 1100);
  }

  /**
   * The orbit centre glides to the orbit star and follows it while the layout settles. The camera moves along by the
   * same step, so the view pans smoothly and never turns or jumps.
   */
  function followOrbitStar(elapsedMs: number): void {
    const star = orbitStar();
    if (!star || draggingStar || performance.now() < cameraFlightUntil) return;
    const controls = graph.controls() as OrbitControls;
    const step = new THREE.Vector3(star.x ?? 0, star.y ?? 0, star.z ?? 0).sub(controls.target);
    if (step.lengthSq() < 1e-8) return;
    if (step.length() > 0.01) step.multiplyScalar(1 - Math.exp(-elapsedMs / 250));
    controls.target.add(step);
    graph.camera().position.add(step);
  }

  // Planets orbit; hovering one, or its line from the selected star, shows the connection's data flow.
  let lastFrame = performance.now();
  const spin = () => {
    const now = performance.now();
    followOrbitStar(now - lastFrame);
    journeyMode.update(now - lastFrame);
    lastFrame = now;
    selection.solarSystem?.update(now / 1000, graph.camera());
    requestAnimationFrame(spin);
  };
  spin();
  const tip = document.getElementById("planet-tip")!;
  const ray = new THREE.Raycaster();
  element.addEventListener("pointermove", (event) => journeyMode.hoverAt({ x: event.clientX, y: event.clientY }));
  element.addEventListener("pointerleave", () => journeyMode.hoverAt(null));
  element.addEventListener("pointerleave", () => {
    if (!selection.solarSystem || !selection.star) return;
    selection.hoveredPlanet = null;
    selection.solarSystem.highlight(null);
    tip.hidden = true;
    lightUpCodeOf(selection.star.id, undefined);
  });
  element.addEventListener("pointermove", (event) => {
    const solarSystem = selection.solarSystem;
    const star = selection.star;
    if (!solarSystem || !star) return;
    const bounds = element.getBoundingClientRect();
    const pointer = new THREE.Vector2(
      ((event.clientX - bounds.left) / graph.width()) * 2 - 1,
      -((event.clientY - bounds.top) / graph.height()) * 2 + 1,
    );
    ray.setFromCamera(pointer, graph.camera());
    const index = solarSystem.planetAt(ray);
    selection.hoveredPlanet = index;
    solarSystem.highlight(index);
    const planet = index === null ? undefined : selection.planets[index];
    lightUpCodeOf(star.id, planet);
    if (!planet) {
      tip.hidden = true;
      return;
    }
    // The data flow of the connection(s) between the selected star and the planet: both ways for an import cycle,
    // each headed by its direction in its colour.
    const between = connectionsBetween(star.id, planet.id, galaxy.connections);
    tip.replaceChildren(
      ...between.map(({ from, to, dataFlow }) => {
        const label = connectionLabel(from, to, dataFlow);
        if (planet.direction === "both") {
          const direction: Direction = from === star.id ? "uses" : "used-by";
          const heading = textLabel(direction === "uses" ? "uses:" : "used by:");
          heading.style.color = DIRECTION_COLOURS[direction];
          label.prepend(heading);
        }
        return label;
      }),
    );
    tip.style.left = `${event.clientX + 14}px`;
    tip.style.top = `${event.clientY + 14}px`;
    tip.hidden = false;
  });
  // A rebuilt solar system has no hovered planet, so nothing stays lit up (the hovered planet may be hidden now).
  const refreshSolarSystem = () => {
    if (!selection.star) return;
    showSolarSystem(selection.star);
    lightUpCodeOf(selection.star.id, undefined);
  };
  return { graph, refreshSolarSystem, journeyMode, startJourney };
}

const JOURNEY_MARGIN_PX = 48;
const NARROWEST_JOURNEY_PX = 160;

function journeyArea(sidePanelRight: number, viewWidth: number): { left: number; right: number } {
  const right = viewWidth - JOURNEY_MARGIN_PX;
  const besideSidePanel = sidePanelRight + JOURNEY_MARGIN_PX;
  return { left: right - besideSidePanel >= NARROWEST_JOURNEY_PX ? besideSidePanel : JOURNEY_MARGIN_PX, right };
}

/**
 * The library's zoom-to-fit (three-render-objects' fitToBbox), with a given star in the middle instead of the
 * galaxy's centre: the camera keeps its direction and backs off until every star fits, padding in pixels included.
 */
function zoomToFitAround(graph: ForceGraph3DInstance<GraphStar, GraphConnection>, star: GraphStar, ms: number, padding: number): void {
  const camera = graph.camera() as THREE.PerspectiveCamera;
  camera.updateMatrixWorld();
  const forward = camera.getWorldDirection(new THREE.Vector3());
  const right = new THREE.Vector3().crossVectors(forward, camera.up).normalize();
  const up = new THREE.Vector3().crossVectors(right, forward).normalize();
  const vFovHalf = (((1 - (padding * 2) / graph.height()) * camera.fov) / 2) * (Math.PI / 180);
  const hFovHalf = Math.atan(Math.tan(vFovHalf) * camera.aspect);
  const centre = new THREE.Vector3(star.x ?? 0, star.y ?? 0, star.z ?? 0);
  let distance = 0;
  for (const other of graph.graphData().nodes) {
    const local = new THREE.Vector3(other.x ?? 0, other.y ?? 0, other.z ?? 0).sub(centre);
    const across = Math.max(Math.abs(local.dot(up)) / Math.tan(vFovHalf), Math.abs(local.dot(right)) / Math.tan(hFovHalf));
    distance = Math.max(distance, across - local.dot(forward));
  }
  const position = centre.clone().addScaledVector(forward, -distance);
  graph.cameraPosition({ x: position.x, y: position.y, z: position.z }, { x: centre.x, y: centre.y, z: centre.z }, ms);
}

function distanceToFit(fov: number, aspect: number, radius: number): number {
  const verticalHalfFov = THREE.MathUtils.degToRad(fov / 2);
  const horizontalHalfFov = Math.atan(Math.tan(verticalHalfFov) * aspect);
  return radius / Math.sin(Math.min(verticalHalfFov, horizontalHalfFov));
}

function arrangeGalaxy(
  graph: ForceGraph3DInstance<GraphStar, GraphConnection>,
  connections: GraphConnection[],
  sun: { id: string; radius: number } | undefined,
): void {
  const isNeighbourId = (id: string) => id.startsWith(NEIGHBOUR_GALAXY_PREFIX);
  // The library's default link force strength (1 / the smaller number of connections) for the codebase's own connections.
  const connectionCount = new Map<string, number>();
  for (const connection of connections) {
    for (const id of [endId(connection.source), endId(connection.target)]) connectionCount.set(id, (connectionCount.get(id) ?? 0) + 1);
  }
  type Force = { strength(value: unknown): Force; distance(value: unknown): Force };
  const charge = graph.d3Force("charge") as unknown as Force;
  const sunCharge = -30 * (1 + (sun?.radius ?? 0) / 10);
  charge.strength((star: GraphStar) => (star.kind === "neighbour-galaxy" ? -240 : star.id === sun?.id ? sunCharge : -30));
  const connectionForce = graph.d3Force("link") as unknown as Force;
  const toNeighbour = (connection: GraphConnection) => isNeighbourId(endId(connection.target));
  const touchesSun = (connection: GraphConnection) => [endId(connection.source), endId(connection.target)].includes(sun?.id ?? "");
  connectionForce
    .distance((connection: GraphConnection) => (toNeighbour(connection) ? 160 : 30 + (touchesSun(connection) ? sun!.radius : 0)))
    .strength((connection: GraphConnection) =>
      toNeighbour(connection)
        ? 0.04
        : 1 / Math.min(connectionCount.get(endId(connection.source)) ?? 1, connectionCount.get(endId(connection.target)) ?? 1),
    );
}

/** A neighbour galaxy is named by its package, a star by its file name. */
function starName(star: Star): string {
  return nameOf(star.id);
}

function nameOf(id: string): string {
  return id.startsWith(NEIGHBOUR_GALAXY_PREFIX) ? id.slice(NEIGHBOUR_GALAXY_PREFIX.length) : fileName(id);
}

function fileName(id: string): string {
  return id.split("/").pop() ?? id;
}

/** File names are shown as text, never interpreted as HTML. */
function textLabel(text: string): HTMLElement {
  const label = document.createElement("span");
  label.textContent = text;
  return label;
}

/** "main.ts → auth.ts" followed by each imported name with its type, all as text (never HTML). */
function connectionLabel(from: string, to: string, dataFlow: string[]): HTMLElement {
  const label = document.createElement("div");
  const heading = document.createElement("div");
  heading.textContent = `${nameOf(from)} → ${nameOf(to)}`;
  heading.style.color = "#8b91ad";
  label.append(heading);
  for (const name of dataFlow) {
    const line = document.createElement("div");
    line.textContent = name;
    label.append(line);
  }
  return label;
}

function endId(end: string | GraphStar): string {
  return typeof end === "string" ? end : end.id;
}

const PULSE_COLOURS = { uses: "gold", "used-by": "blue" } as const;

/** A per-connection graph setting's value for one connection: the setting is a value or a function of the connection. */
function valueOf(setting: unknown, connection: GraphConnection): number {
  return Number(typeof setting === "function" ? setting(connection) : setting);
}

/** Lets the smoke test find stars, planets and connections on screen, to click and hover them like a user would. */
function smokeTestHooks(
  graph: ForceGraph3DInstance<GraphStar, GraphConnection>,
  groups: Map<string, THREE.Group>,
  sprites: Map<string, THREE.Sprite>,
  sizes: Map<string, number>,
  selection: StarSelection,
  codeView: CodeView,
  journeyMode: JourneyMode,
  orbitStarId: () => string | null,
): SmokeTestHooks {
  const toScreen = (position: THREE.Vector3) => graph.graph2ScreenCoords(position.x, position.y, position.z);
  const onScreen = (object: THREE.Object3D) => toScreen(object.getWorldPosition(new THREE.Vector3()));
  /** A point of a planet of the open solar system (by its star id) on screen, or null when there is no such planet. */
  const planetPointOnScreen = (id: string, pointOf: (solarSystem: SolarSystem, index: number) => THREE.Vector3) => {
    const index = selection.planets.findIndex((planet) => planet.id === id);
    return selection.solarSystem && index >= 0 ? toScreen(pointOf(selection.solarSystem, index)) : null;
  };
  return {
    starOnScreen: (id) => {
      const group = groups.get(id);
      return group ? onScreen(group) : null;
    },
    planets: () =>
      selection.solarSystem ? selection.planets.map((planet) => ({ id: planet.id, direction: planet.direction })) : [],
    planetLook: (id) => {
      const index = selection.planets.findIndex((planet) => planet.id === id);
      return selection.solarSystem && index >= 0 ? selection.solarSystem.look(index) : null;
    },
    planetOnScreen: (id) => planetPointOnScreen(id, (solarSystem, index) => solarSystem.planetPosition(index)),
    planetLineMidpointOnScreen: (id) => planetPointOnScreen(id, (solarSystem, index) => solarSystem.lineMidpoint(index)),
    planetLineMidpointsOnScreen: (id) => {
      const planet = selection.planets.find((planet) => planet.id === id);
      if (!planet) return [];
      return directionsOf(planet).map((direction, line) => ({
        pulses: PULSE_COLOURS[direction],
        point: planetPointOnScreen(id, (solarSystem, index) => solarSystem.lineMidpoint(index, line))!,
      }));
    },
    connectionMidpointOnScreen: (index) => {
      const connection = graph.graphData().links[index]!;
      const [a, b] = [connection.source, connection.target] as GraphStar[];
      return graph.graph2ScreenCoords(((a!.x ?? 0) + (b!.x ?? 0)) / 2, ((a!.y ?? 0) + (b!.y ?? 0)) / 2, ((a!.z ?? 0) + (b!.z ?? 0)) / 2);
    },
    connectionLook: (index) => {
      const connection = graph.graphData().links[index]!;
      const colour = graph.linkColor();
      return {
        colour: String(typeof colour === "function" ? colour(connection) : colour),
        particles: valueOf(graph.linkDirectionalParticles(), connection),
      };
    },
    planetLinePulsesStartAt: (id) => {
      const index = selection.planets.findIndex((planet) => planet.id === id);
      if (!selection.solarSystem || index < 0) return [];
      return directionsOf(selection.planets[index]!).map((direction, line) => ({
        pulses: PULSE_COLOURS[direction],
        startsAt: selection.solarSystem!.pulsesStartAt(index, line),
      }));
    },
    highlightedCodeLines: () => codeView.highlightedLines(),
    codeViewShows: () => {
      const file = codeView.shownFile();
      return file === null ? null : { file, lines: codeView.highlightedLines().map(({ line }) => line) };
    },
    starPositions: () => Object.fromEntries(graph.graphData().nodes.map((star) => [star.id, [star.x ?? 0, star.y ?? 0, star.z ?? 0]])),
    starSize: (id) => sizes.get(id) ?? null,
    starSizeOnScreen: (id) => {
      const group = groups.get(id);
      const size = sizes.get(id);
      if (!group || size === undefined) return null;
      const centre = group.getWorldPosition(new THREE.Vector3());
      const cameraRight = new THREE.Vector3().setFromMatrixColumn(graph.camera().matrixWorld, 0);
      const middle = toScreen(centre);
      const edge = toScreen(centre.clone().addScaledVector(cameraRight, size / 2));
      return 2 * Math.hypot(edge.x - middle.x, edge.y - middle.y);
    },
    starLook: (id) => {
      const sprite = sprites.get(id);
      if (!sprite) return null;
      const look = sprite.name === SUN_LOOK ? "sun" : "starlight";
      return { look, colour: `#${sprite.material.color.getHexString()}`, opacity: sprite.material.opacity };
    },
    orbitTarget: () => {
      const { x, y, z } = (graph.controls() as OrbitControls).target;
      return { starId: orbitStarId(), x, y, z };
    },
    loosePointsInScene: () => {
      let count = 0;
      graph.scene().traverse((object) => {
        if (object instanceof THREE.Points) count += object.geometry.getAttribute("position").count;
      });
      return count;
    },
    listedBehaviours: () => listedBehaviours(document.getElementById("behaviours")!),
    ...journeyMode.smokeTestHooks(),
  };
}

/** Entry point. Kept as the last statement so every module-level const and class above is initialised before it runs. */
async function start(): Promise<void> {
  setColourVariables(document.documentElement);
  createLegend(document.getElementById("legend")!);
  const galaxy = (await (await fetch("galaxy.json")).json()) as Galaxy;
  showOverview(galaxy);
  const toggles: Partial<Record<Star["kind"], HTMLInputElement>> = {
    "test-star": document.getElementById("show-test-stars") as HTMLInputElement,
    "neighbour-galaxy": document.getElementById("show-neighbour-galaxies") as HTMLInputElement,
  };
  const isVisible = (star: Star) => toggles[star.kind]?.checked ?? true;
  const { graph, refreshSolarSystem, journeyMode, startJourney } = drawGalaxy(document.getElementById("galaxy")!, galaxy, isVisible);
  createBehaviourList(document.getElementById("behaviours")!, galaxy.behaviours, startJourney);
  keepClearOfLegend(document.getElementById("side")!, document.getElementById("legend")!);
  setUpVisibilityToggles(graph, toggles, isVisible, journeyMode, refreshSolarSystem);
}

await start();
