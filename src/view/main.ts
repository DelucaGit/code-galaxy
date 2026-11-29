import ForceGraph3D, { type ForceGraph3DInstance } from "3d-force-graph";
import * as THREE from "three";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { NEIGHBOUR_GALAXY_PREFIX, type Galaxy, type Star } from "../galaxy.js";
import { createSidePanel, type PanelConnection } from "./side-panel.js";
import { buildSolarSystem, textSprite, type SolarSystem } from "./solar-system.js";

type StarNode = Star & { x?: number; y?: number; z?: number };
/** The library replaces source and target ids with the star objects once the layout starts. */
type ConnectionLink = { source: string | StarNode; target: string | StarNode; names: string[] };

const BLOOM = 0.9;
/** Galaxies this big are drawn without bloom, which costs too many frames per second (measured in #16). */
const LARGE_GALAXY = { stars: 600, connections: 3000 };
const DIRECTION_COLOURS = { uses: "#ffcf7a", "used-by": "#7ab8ff" } as const;
const NEIGHBOUR_GALAXY = "neighbour-galaxy";

function directionColour(direction: "uses" | "used-by" | null): string | undefined {
  return direction ? DIRECTION_COLOURS[direction] : undefined;
}

/** The clicked star, its neighbours and what was added to the scene for it. */
class StarSelection {
  star: StarNode | null = null;
  usesIds = new Set<string>();
  usedByIds = new Set<string>();
  solarSystem: SolarSystem | null = null;
  tags: THREE.Sprite[] = [];

  /** "uses" for the selected star's own imports, "used-by" for imports of it. */
  directionOf(link: ConnectionLink): "uses" | "used-by" | null {
    if (!this.star) return null;
    if (endId(link.source) === this.star.id) return "uses";
    if (endId(link.target) === this.star.id) return "used-by";
    return null;
  }

  isInvolved(id: string): boolean {
    return id === this.star?.id || this.usesIds.has(id) || this.usedByIds.has(id);
  }

  clear(): void {
    this.solarSystem?.dispose();
    this.solarSystem = null;
    for (const tag of this.tags) {
      tag.removeFromParent();
      tag.material.map?.dispose();
      tag.material.dispose();
    }
    this.tags = [];
    this.usesIds.clear();
    this.usedByIds.clear();
    this.star = null;
    const tip = document.getElementById("planet-tip");
    if (tip) tip.hidden = true;
  }
}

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
  const sprites = new Map<string, THREE.Sprite>();
  const groups = new Map<string, THREE.Group>();
  const sizes = new Map<string, number>();
  const selection = new StarSelection();
  // The library's constructor is not generic, so the node and link types are set here.
  const graph = new ForceGraph3D(element, { controlType: "orbit" }) as unknown as ForceGraph3DInstance<StarNode, ConnectionLink>;
  graph
    .backgroundColor("#02030a")
    .showNavInfo(false)
    // The selected star has its own name tag, and its planets show their type on hover instead.
    .nodeLabel((star) => (star.id === selection.star?.id ? "" : textLabel(starName(star))))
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
      const group = new THREE.Group();
      group.add(sprite);
      sprites.set(star.id, sprite);
      groups.set(star.id, group);
      sizes.set(star.id, size);
      return group;
    })
    // Lines stay faint; hovering one brightens it and shows its data flow.
    // The selected star's connections are gold (uses) or blue (used by), with particles in the import's direction.
    .linkColor((link) => directionColour(selection.directionOf(link)) ?? (link === hoveredLink ? "#c9d2ff" : "#6c78b8"))
    .linkOpacity(0.18)
    .linkWidth((link) => (selection.directionOf(link) ? 0.6 : 0))
    .linkDirectionalParticles((link) => (selection.directionOf(link) ? 3 : 0))
    .linkDirectionalParticleColor((link) => directionColour(selection.directionOf(link)) ?? "#ffffff")
    .linkDirectionalParticleWidth(1.6)
    .linkDirectionalParticleSpeed(0.006)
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
    .onNodeClick((star) => select(star))
    .onBackgroundClick(() => select(null))
    .graphData({ nodes, links });
  pushNeighbourGalaxiesOut(graph, links);

  const isLarge = galaxy.stars.length > LARGE_GALAXY.stars || galaxy.connections.length > LARGE_GALAXY.connections;
  const bloom = isLarge ? undefined : new UnrealBloomPass(new THREE.Vector2(element.clientWidth, element.clientHeight), BLOOM, 0.4, 0.05);
  if (bloom) graph.postProcessingComposer().addPass(bloom);
  document.body.dataset.bloom = bloom ? "on" : "off";
  graph.scene().add(starrySky());

  const panelElement = document.getElementById("side-panel")!;
  const panel = createSidePanel(panelElement, {
    nameOf,
    onNavigate: (id) => select(nodes.find((star) => star.id === id) ?? null),
    onPlanetHover: (index) => {
      selection.solarSystem?.highlight(index);
      panel.highlightPlanet(index);
    },
    onClose: () => select(null),
  });
  /** The 3D area shrinks by the panel's width, so the selected star is not hidden behind it. */
  const fitToWindow = () => {
    const panelWidth = selection.star && !panelElement.hidden ? panelElement.offsetWidth + 24 : 0;
    const width = window.innerWidth > 800 ? window.innerWidth - panelWidth : window.innerWidth;
    graph.width(width).height(window.innerHeight);
  };
  window.addEventListener("resize", fitToWindow);
  window.addEventListener("keydown", (event) => event.key === "Escape" && select(null));

  /** Opens the solar system and side panel for a star, or returns to the overview (null). */
  function select(star: StarNode | null): void {
    if (star && star.id === selection.star?.id) return;
    selection.clear();
    selection.star = star;
    if (star) {
      for (const link of links) {
        if (endId(link.source) === star.id) selection.usesIds.add(endId(link.target));
        if (endId(link.target) === star.id) selection.usedByIds.add(endId(link.source));
      }
      const solarSystem = buildSolarSystem(star.planets, (sizes.get(star.id) ?? 4) / 2);
      const ownTag = textSprite(starName(star), "#ffffff", 30);
      ownTag.position.set(0, -((sizes.get(star.id) ?? 4) / 2 + 4), 0);
      solarSystem.group.add(ownTag);
      groups.get(star.id)?.add(solarSystem.group);
      selection.solarSystem = solarSystem;
      for (const [ids, colour] of [[selection.usesIds, DIRECTION_COLOURS.uses], [selection.usedByIds, DIRECTION_COLOURS["used-by"]]] as const) {
        for (const id of ids) {
          const tag = textSprite(nameOf(id), colour, 24);
          tag.scale.multiplyScalar(0.7);
          tag.position.set(0, (sizes.get(id) ?? 4) / 2 + 3, 0);
          groups.get(id)?.add(tag);
          selection.tags.push(tag);
        }
      }
      const connectionsTo = (ids: Set<string>, side: "source" | "target", other: "source" | "target"): PanelConnection[] =>
        links
          .filter((link) => endId(link[other]) === star.id && ids.has(endId(link[side])))
          .map((link) => {
            const id = endId(link[side]);
            return { id, kind: nodes.find((n) => n.id === id)?.kind ?? "star", names: link.names };
          });
      panel.show(star, connectionsTo(selection.usesIds, "target", "source"), connectionsTo(selection.usedByIds, "source", "target"));
    } else {
      panel.hide();
    }
    // The rest of the galaxy dims and the glow is toned down, so the text is readable.
    for (const node of nodes) {
      const sprite = sprites.get(node.id);
      if (!sprite) continue;
      const normal = node.kind === NEIGHBOUR_GALAXY ? 0.45 : 1;
      sprite.material.opacity = star && !selection.isInvolved(node.id) ? 0.08 : normal;
    }
    if (bloom) bloom.strength = star ? 0.25 : BLOOM;
    fitToWindow();
    if (star) flyTo(star);
    graph
      .linkColor(graph.linkColor())
      .linkWidth(graph.linkWidth())
      .linkDirectionalParticles(graph.linkDirectionalParticles());
    document.body.dataset.selectedStar = star?.id ?? "";
  }

  function flyTo(star: StarNode): void {
    const distance = 75;
    const ratio = 1 + distance / Math.hypot(star.x || 1, star.y || 1, star.z || 1);
    graph.cameraPosition({ x: (star.x ?? 0) * ratio, y: (star.y ?? 0) * ratio, z: (star.z ?? 0) * ratio }, star as { x: number; y: number; z: number }, 1100);
  }

  // Planets orbit; hovering one shows its type and highlights its row in the side panel.
  const spin = () => {
    selection.solarSystem?.update(performance.now() / 1000);
    requestAnimationFrame(spin);
  };
  spin();
  const tip = document.getElementById("planet-tip")!;
  const ray = new THREE.Raycaster();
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
    const hit = ray.intersectObjects(solarSystem.planets, false)[0];
    const index = hit ? (hit.object.userData as { index: number }).index : null;
    solarSystem.highlight(index);
    panel.highlightPlanet(index, true);
    const planet = index === null ? undefined : star.planets[index];
    if (!planet) {
      tip.hidden = true;
      return;
    }
    const kind = document.createElement("span");
    kind.className = "k";
    kind.textContent = planet.kind;
    const name = document.createElement("code");
    name.textContent = planet.name;
    const type = document.createElement("code");
    type.textContent = planet.type;
    tip.replaceChildren(name, kind, document.createElement("br"), type);
    tip.style.left = `${event.clientX + 14}px`;
    tip.style.top = `${event.clientY + 14}px`;
    tip.hidden = false;
  });

  /** Lets the smoke test click a star and hover a planet like a user would. */
  const onScreen = (object: THREE.Object3D) => {
    const position = object.getWorldPosition(new THREE.Vector3());
    return graph.graph2ScreenCoords(position.x, position.y, position.z);
  };
  Object.assign(window, {
    starOnScreen: (id: string) => {
      const group = groups.get(id);
      return group ? onScreen(group) : null;
    },
    planetOnScreen: (index: number) => {
      const planet = selection.solarSystem?.planets[index];
      return planet ? onScreen(planet) : null;
    },
  });
  return graph;
}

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

/** Entry point. Kept as the last statement so every module-level const and class above is initialised before it runs. */
async function start(): Promise<void> {
  const galaxy = (await (await fetch("galaxy.json")).json()) as Galaxy;
  showOverview(galaxy);
  const graph = drawGalaxy(document.getElementById("galaxy")!, galaxy);
  setUpVisibilityToggles(graph, {
    "test-star": document.getElementById("show-test-stars") as HTMLInputElement,
    "neighbour-galaxy": document.getElementById("show-neighbour-galaxies") as HTMLInputElement,
  });
}

await start();
