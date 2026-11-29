import * as THREE from "three";
import type { Connection, LineRange } from "../galaxy.js";

/** Planets spread over up to this many tilted orbits. */
const ORBITS = 3;

/** Which way a connection goes, seen from the selected star. "uses": a file it uses (gold). "used-by": a file that uses it (blue). */
export type Direction = "uses" | "used-by";

/** A planet: a file directly connected to the selected star. */
export type SolarSystemPlanet = { id: string; direction: Direction };

/**
 * The planets of a star, from its connections: one per directly connected file that `isPlanet` accepts,
 * files it uses first, then files that use it. A file connected both ways (an import cycle) is one planet that "uses".
 */
export function planetsOf(
  starId: string,
  connections: Array<{ from: string; to: string }>,
  isPlanet: (id: string) => boolean,
): SolarSystemPlanet[] {
  const directions = new Map<string, Direction>();
  for (const { from, to } of connections) {
    if (from === starId && to !== starId && isPlanet(to)) directions.set(to, "uses");
  }
  for (const { from, to } of connections) {
    if (to === starId && from !== starId && isPlanet(from) && !directions.has(from)) directions.set(from, "used-by");
  }
  return [...directions].map(([id, direction]) => ({ id, direction }));
}

/**
 * The lines in the selected star's code that a planet stands for: for a planet it uses, the import lines that
 * import it; for a planet that uses it, its exports that the planet uses. An import cycle's planet ("uses") gets both.
 */
export function planetCodeLines(
  starId: string,
  planet: SolarSystemPlanet,
  connections: Connection[],
): LineRange[] {
  return connectionsBetween(starId, planet.id, connections).flatMap((connection) =>
    connection.from === starId ? connection.importLines : connection.usedExportLines,
  );
}

/** The connections between two files, either way (both for an import cycle), in their original order. */
export function connectionsBetween<C extends { from: string; to: string }>(a: string, b: string, connections: C[]): C[] {
  return connections.filter(({ from, to }) => (from === a && to === b) || (from === b && to === a));
}

export type SolarSystem = {
  /** Added to the star's own 3D object, so it follows the star. */
  group: THREE.Group;
  /** Which planet (index) a ray hits, on its sphere first, otherwise on its line from the star; null for none. */
  planetAt(ray: THREE.Raycaster): number | null;
  /** A planet's position in the scene. */
  planetPosition(index: number): THREE.Vector3;
  /** The middle of the line from the star to a planet, in the scene. */
  lineMidpoint(index: number): THREE.Vector3;
  /** Moves the planets along their orbits. */
  update(seconds: number): void;
  /** Enlarges one planet (index), or none. */
  highlight(index: number | null): void;
  dispose(): void;
};

/**
 * The planets of a clicked star, orbiting it on 1–3 tilted orbits, each with its name tag
 * and a line from the star, in the planet's colour.
 */
export function buildSolarSystem(planets: Array<{ name: string; colour: string }>, starRadius: number): SolarSystem {
  const group = new THREE.Group();
  const meshes: THREE.Mesh[] = [];
  const lines: Array<THREE.Line<THREE.BufferGeometry>> = [];
  const innerRadius = starRadius + 9;
  const orbitCount = Math.min(ORBITS, Math.max(1, planets.length));
  const orbits = Array.from({ length: orbitCount }, (_, i) => ({ radius: innerRadius + i * 7, tilt: 0.35 + i * 0.5 }));
  for (const orbit of orbits) {
    const points = new THREE.EllipseCurve(0, 0, orbit.radius, orbit.radius).getPoints(64).map((v) => new THREE.Vector3(v.x, 0, v.y));
    const ring = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(points),
      new THREE.LineBasicMaterial({ color: 0x3a4170, transparent: true, opacity: 0.5 }),
    );
    ring.rotation.x = orbit.tilt;
    group.add(ring);
  }

  planets.forEach((planet, index) => {
    const orbit = orbits[index % orbitCount]!;
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1.6, 16, 16), new THREE.MeshBasicMaterial({ color: planet.colour }));
    mesh.userData = {
      radius: orbit.radius,
      tilt: orbit.tilt,
      angle: (index / planets.length) * Math.PI * 2,
      speed: 0.25 / (1 + (index % orbitCount)),
    };
    const tag = textSprite(planet.name, planet.colour, 26);
    tag.scale.multiplyScalar(0.6);
    tag.position.set(0, 3, 0);
    mesh.add(tag);
    group.add(mesh);
    meshes.push(mesh);

    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
      new THREE.LineBasicMaterial({ color: planet.colour, transparent: true, opacity: 0.75 }),
    );
    group.add(line);
    lines.push(line);
  });

  const axis = new THREE.Vector3(1, 0, 0);
  const solarSystem: SolarSystem = {
    group,
    planetAt(ray) {
      const planetHit = ray.intersectObjects(meshes, false)[0];
      if (planetHit) return meshes.indexOf(planetHit.object as THREE.Mesh);
      const threshold = ray.params.Line.threshold;
      ray.params.Line.threshold = 0.8;
      const lineHit = ray.intersectObjects(lines, false)[0];
      ray.params.Line.threshold = threshold;
      return lineHit ? lines.indexOf(lineHit.object as THREE.Line<THREE.BufferGeometry>) : null;
    },
    planetPosition(index) {
      return meshes[index]!.getWorldPosition(new THREE.Vector3());
    },
    lineMidpoint(index) {
      return group.localToWorld(meshes[index]!.position.clone().multiplyScalar(0.5));
    },
    update(seconds) {
      meshes.forEach((mesh, index) => {
        const { radius, tilt, angle, speed } = mesh.userData as { radius: number; tilt: number; angle: number; speed: number };
        const a = angle + seconds * speed;
        mesh.position.set(Math.cos(a) * radius, 0, Math.sin(a) * radius).applyAxisAngle(axis, tilt);
        const line = lines[index]!;
        line.geometry.attributes.position!.setXYZ(1, mesh.position.x, mesh.position.y, mesh.position.z);
        line.geometry.attributes.position!.needsUpdate = true;
        line.geometry.computeBoundingSphere();
      });
    },
    highlight(index) {
      meshes.forEach((mesh, i) => mesh.scale.setScalar(i === index ? 2.2 : 1));
    },
    dispose() {
      group.removeFromParent();
      group.traverse((object) => {
        const thing = object as Partial<THREE.Mesh>;
        thing.geometry?.dispose();
        const materials = thing.material ? ([] as THREE.Material[]).concat(thing.material) : [];
        for (const material of materials) {
          (material as THREE.SpriteMaterial).map?.dispose();
          material.dispose();
        }
      });
    },
  };
  solarSystem.update(0);
  return solarSystem;
}

/** A name tag in 3D, drawn on a canvas (so it is always plain text) and always on top. */
export function textSprite(text: string, colour: string, px = 28): THREE.Sprite {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d")!;
  const font = `600 ${px}px system-ui, sans-serif`;
  context.font = font;
  const width = Math.ceil(context.measureText(text).width) + 16;
  canvas.width = width;
  canvas.height = px + 14;
  context.font = font;
  context.fillStyle = "rgba(5,7,18,0.75)";
  context.fillRect(0, 0, width, canvas.height);
  context.fillStyle = colour;
  context.textBaseline = "middle";
  context.fillText(text, 8, canvas.height / 2);
  const material = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(canvas), transparent: true, depthWrite: false, depthTest: false });
  const sprite = new THREE.Sprite(material);
  const height = 4;
  sprite.scale.set((height * width) / canvas.height, height, 1);
  sprite.renderOrder = 10;
  return sprite;
}
