import ForceGraph3D, { type ForceGraph3DInstance } from "3d-force-graph";
import * as THREE from "three";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import type { Galaxy, Star } from "../galaxy.js";

type StarNode = Star & { x?: number; y?: number; z?: number };
/** The library replaces source and target ids with the star objects once the layout starts. */
type ConnectionLink = { source: string | StarNode; target: string | StarNode; names: string[] };

const galaxy = (await (await fetch("galaxy.json")).json()) as Galaxy;
showOverview(galaxy);
const graph = drawGalaxy(document.getElementById("galaxy")!, galaxy);
setUpVisibilityToggles(graph, {
  "test-star": document.getElementById("show-test-stars") as HTMLInputElement,
  "neighbour-galaxy": document.getElementById("show-neighbour-galaxies") as HTMLInputElement,
});

/** Project name and how big the galaxy is. */
function showOverview(galaxy: Galaxy): void {
  document.title = `${galaxy.project} · Code Galaxy`;
  document.getElementById("title")!.textContent = galaxy.project;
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

/** Shows or hides test stars and neighbour galaxies (and their connections) without restarting the layout. */
function setUpVisibilityToggles(
  graph: ForceGraph3DInstance<StarNode, ConnectionLink>,
  toggles: Partial<Record<Star["kind"], HTMLInputElement>>,
): void {
  const apply = () => {
    const isVisible = (star: StarNode) => toggles[star.kind]?.checked ?? true;
    const endVisible = (end: string | StarNode) => typeof end === "string" || isVisible(end);
    graph.nodeVisibility(isVisible).linkVisibility((link) => endVisible(link.source) && endVisible(link.target));
    // Lets the smoke test see the result.
    document.body.dataset.visibleStars = String(graph.graphData().nodes.filter(isVisible).length);
  };
  for (const toggle of Object.values(toggles)) toggle.addEventListener("change", apply);
  apply();
}

function drawGalaxy(element: HTMLElement, galaxy: Galaxy): ForceGraph3DInstance<StarNode, ConnectionLink> {
  const colourOf = folderColours(galaxy.stars);
  const glow = glowTexture();
  const nodes: StarNode[] = galaxy.stars.map((star) => ({ ...star }));
  const links: ConnectionLink[] = galaxy.connections.map((c) => ({ source: c.from, target: c.to, names: c.names }));

  let zoomedToFit = false;
  let hoveredLink: ConnectionLink | null = null;
  // The library's constructor is not generic, so the node and link types are set here.
  const graph = new ForceGraph3D(element, { controlType: "orbit" }) as unknown as ForceGraph3DInstance<StarNode, ConnectionLink>;
  graph
    .backgroundColor("#02030a")
    .showNavInfo(false)
    .nodeLabel((star) => textLabel(starName(star)))
    .nodeThreeObject((star) => {
      const material = new THREE.SpriteMaterial({
        map: glow,
        color: starColour(star, colourOf),
        // Neighbour galaxies look fainter than the codebase's own stars.
        opacity: star.kind === "neighbour-galaxy" ? 0.45 : 1,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const sprite = new THREE.Sprite(material);
      const size = (2 + Math.min(6, star.planets.length)) * 1.3 * starSize(star.kind);
      sprite.scale.set(size, size, 1);
      return sprite;
    })
    // Lines stay faint; hovering one brightens it and shows its data flow.
    .linkColor((link) => (link === hoveredLink ? "#c9d2ff" : "#6c78b8"))
    .linkOpacity(0.18)
    .linkWidth(0)
    .linkHoverPrecision(4)
    .linkLabel((link) => connectionLabel(link))
    .onLinkHover((link) => {
      hoveredLink = link;
      graph.linkColor(graph.linkColor());
    })
    .cooldownTime(5000)
    .onEngineStop(() => {
      if (zoomedToFit) return;
      zoomedToFit = true;
      graph.zoomToFit(800, 40);
      // Lets the smoke test (and later the progress report) know that loading is done.
      document.body.dataset.galaxy = "ready";
      exposeForSmokeTest(graph);
    })
    .graphData({ nodes, links });
  pushNeighbourGalaxiesOut(graph, links);

  const bloom = new UnrealBloomPass(new THREE.Vector2(element.clientWidth, element.clientHeight), 0.9, 0.4, 0.05);
  graph.postProcessingComposer().addPass(bloom);
  graph.scene().add(starrySky());
  window.addEventListener("resize", () => graph.width(window.innerWidth).height(window.innerHeight));
  return graph;
}

const NEIGHBOUR_GALAXY = "neighbour-galaxy";
/** Same prefix as the code reader gives neighbour galaxy ids. */
const NEIGHBOUR_GALAXY_PREFIX = "pkg:";

/** Neighbour galaxies sit on the outskirts: stronger repulsion, longer and weaker connections. */
function pushNeighbourGalaxiesOut(graph: ForceGraph3DInstance<StarNode, ConnectionLink>, links: ConnectionLink[]): void {
  const isNeighbourId = (id: string) => id.startsWith(NEIGHBOUR_GALAXY_PREFIX);
  // The library's default link strength (1 / the smaller number of connections) for the codebase's own connections.
  const connectionCount = new Map<string, number>();
  for (const link of links) {
    for (const id of [endId(link.source), endId(link.target)]) connectionCount.set(id, (connectionCount.get(id) ?? 0) + 1);
  }
  type Force = { strength(value: unknown): Force; distance(value: unknown): Force };
  const charge = graph.d3Force("charge") as unknown as Force;
  charge.strength((star: StarNode) => (star.kind === NEIGHBOUR_GALAXY ? -240 : -30));
  const link = graph.d3Force("link") as unknown as Force;
  const toNeighbour = (l: ConnectionLink) => isNeighbourId(endId(l.target));
  link
    .distance((l: ConnectionLink) => (toNeighbour(l) ? 160 : 30))
    .strength((l: ConnectionLink) =>
      toNeighbour(l)
        ? 0.04
        : 1 / Math.min(connectionCount.get(endId(l.source)) ?? 1, connectionCount.get(endId(l.target)) ?? 1),
    );
}

/** A neighbour galaxy is named by its package, a star by its file name. */
function starName(star: Star): string {
  return nameOf(star.id);
}

function nameOf(id: string): string {
  return id.startsWith(NEIGHBOUR_GALAXY_PREFIX) ? id.slice(NEIGHBOUR_GALAXY_PREFIX.length) : fileName(id);
}

/** Entry points are larger, test stars smaller than ordinary stars. */
function starSize(kind: Star["kind"]): number {
  if (kind === "entry-point") return 1.9;
  if (kind === "test-star") return 0.6;
  return 1;
}

/** Entry points are warm yellow and test stars grey-blue; other stars take their folder colour. */
function starColour(star: Star, colourOf: (star: Star) => string): string {
  if (star.kind === "entry-point") return "#ffd36b";
  if (star.kind === "test-star") return "#7f93b2";
  if (star.kind === NEIGHBOUR_GALAXY) return "#a77bff";
  return colourOf(star);
}

/** Evenly spread hues, one per folder (golden angle). */
function folderColours(stars: Star[]): (star: Star) => string {
  const folders = [...new Set(stars.map((star) => star.folder))].sort();
  return (star) => `hsl(${(folders.indexOf(star.folder) * 137.5) % 360}, 75%, 70%)`;
}

function glowTexture(): THREE.Texture {
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const context = canvas.getContext("2d")!;
  const gradient = context.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, "rgba(255,255,255,1)");
  gradient.addColorStop(0.2, "rgba(255,255,255,0.8)");
  gradient.addColorStop(0.5, "rgba(255,255,255,0.15)");
  gradient.addColorStop(1, "rgba(255,255,255,0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

function starrySky(): THREE.Points {
  const positions = new Float32Array(3000 * 3);
  for (let i = 0; i < positions.length; i++) positions[i] = (Math.random() - 0.5) * 6000;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const material = new THREE.PointsMaterial({ color: 0x8890b0, size: 2, sizeAttenuation: false, transparent: true, opacity: 0.6 });
  return new THREE.Points(geometry, material);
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
function connectionLabel(link: ConnectionLink): HTMLElement {
  const label = document.createElement("div");
  const heading = document.createElement("div");
  heading.textContent = `${nameOf(endId(link.source))} → ${nameOf(endId(link.target))}`;
  heading.style.color = "#8b91ad";
  label.append(heading);
  for (const name of link.names) {
    const line = document.createElement("div");
    line.textContent = name;
    label.append(line);
  }
  return label;
}

function endId(end: string | StarNode): string {
  return typeof end === "string" ? end : end.id;
}

/** Lets the smoke test find where a connection is on screen, to hover it like a user would. */
function exposeForSmokeTest(graph: ForceGraph3DInstance<StarNode, ConnectionLink>): void {
  (window as unknown as { connectionMidpointOnScreen: (index: number) => { x: number; y: number } }).connectionMidpointOnScreen = (index) => {
    const link = graph.graphData().links[index]!;
    const [a, b] = [link.source, link.target] as StarNode[];
    return graph.graph2ScreenCoords(((a!.x ?? 0) + (b!.x ?? 0)) / 2, ((a!.y ?? 0) + (b!.y ?? 0)) / 2, ((a!.z ?? 0) + (b!.z ?? 0)) / 2);
  };
  (window as unknown as { starPositions: () => Record<string, [number, number, number]> }).starPositions = () =>
    Object.fromEntries(graph.graphData().nodes.map((star) => [star.id, [star.x ?? 0, star.y ?? 0, star.z ?? 0]]));
}
