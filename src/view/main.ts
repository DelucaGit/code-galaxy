import ForceGraph3D, { type ForceGraph3DInstance } from "3d-force-graph";
import * as THREE from "three";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import type { Galaxy, Star } from "../galaxy.js";

type StarNode = Star & { x?: number; y?: number; z?: number };
type ConnectionLink = { source: string; target: string; names: string[] };

const galaxy = (await (await fetch("galaxy.json")).json()) as Galaxy;
showStats(galaxy);
drawGalaxy(document.getElementById("galaxy")!, galaxy);

function showStats(galaxy: Galaxy): void {
  document.title = `${galaxy.project} · Code Galaxy`;
  document.getElementById("title")!.textContent = galaxy.project;
  document.getElementById("stats")!.textContent =
    `${galaxy.stars.length} stars · ${galaxy.connections.length} connections`;
}

function drawGalaxy(element: HTMLElement, galaxy: Galaxy): void {
  const colourOf = folderColours(galaxy.stars);
  const glow = glowTexture();
  const nodes: StarNode[] = galaxy.stars.map((star) => ({ ...star }));
  const links: ConnectionLink[] = galaxy.connections.map((c) => ({ source: c.from, target: c.to, names: c.names }));

  let zoomedToFit = false;
  // The library's constructor is not generic, so the node and link types are set here.
  const graph = new ForceGraph3D(element, { controlType: "orbit" }) as unknown as ForceGraph3DInstance<StarNode, ConnectionLink>;
  graph
    .backgroundColor("#02030a")
    .showNavInfo(false)
    .nodeLabel((star) => textLabel(fileName(star.id)))
    .nodeThreeObject((star) => {
      const material = new THREE.SpriteMaterial({
        map: glow,
        color: colourOf(star),
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const sprite = new THREE.Sprite(material);
      const size = (2 + Math.min(6, star.planets.length)) * 1.3;
      sprite.scale.set(size, size, 1);
      return sprite;
    })
    .linkColor(() => "#6c78b8")
    .linkOpacity(0.18)
    .linkWidth(0)
    .cooldownTime(5000)
    .onEngineStop(() => {
      if (zoomedToFit) return;
      zoomedToFit = true;
      graph.zoomToFit(800, 40);
      // Lets the smoke test (and later the progress report) know that loading is done.
      document.body.dataset.galaxy = "ready";
    })
    .graphData({ nodes, links });

  const bloom = new UnrealBloomPass(new THREE.Vector2(element.clientWidth, element.clientHeight), 0.9, 0.4, 0.05);
  graph.postProcessingComposer().addPass(bloom);
  graph.scene().add(starrySky());
  window.addEventListener("resize", () => graph.width(window.innerWidth).height(window.innerHeight));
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
