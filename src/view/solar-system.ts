import * as THREE from "three";
import type { Connection, LineRange } from "../galaxy.js";

/** Planets spread over up to this many tilted orbits. */
const ORBITS = 3;

/** Which way a connection goes, seen from the selected star. "uses": a file it uses (gold). "used-by": a file that uses it (blue). */
export type Direction = "uses" | "used-by";

/** Lines of code lit up in a connection's colour: gold ("uses") or blue ("used-by"). */
export type TonedLineRange = LineRange & { tone: Direction };

/** A planet: a file directly connected to the selected star, one way or, for an import cycle, "both". */
export type SolarSystemPlanet = { id: string; direction: Direction | "both" };

/**
 * The planets of a star, from its connections: one per directly connected file that `isPlanet` accepts,
 * files it uses first, then files that use it. A file connected both ways (an import cycle) is one planet, "both".
 */
export function planetsOf(
  starId: string,
  connections: Array<{ from: string; to: string }>,
  isPlanet: (id: string) => boolean,
): SolarSystemPlanet[] {
  const directions = new Map<string, Direction | "both">();
  for (const { from, to } of connections) {
    if (from === starId && to !== starId && isPlanet(to)) directions.set(to, "uses");
  }
  for (const { from, to } of connections) {
    if (to !== starId || from === starId || !isPlanet(from)) continue;
    directions.set(from, directions.has(from) ? "both" : "used-by");
  }
  return [...directions].map(([id, direction]) => ({ id, direction }));
}

/** The ways a planet is connected to the selected star: one, or both for an import cycle ("uses" first). */
export function directionsOf(planet: SolarSystemPlanet): Direction[] {
  return planet.direction === "both" ? ["uses", "used-by"] : [planet.direction];
}

/**
 * The lines in the selected star's code that a planet stands for: for a planet it uses, the import lines that
 * import it (gold); for a planet that uses it, its exports that the planet uses (blue). An import cycle's planet gets both.
 */
export function planetCodeLines(
  starId: string,
  planet: SolarSystemPlanet,
  connections: Connection[],
): TonedLineRange[] {
  return connectionsBetween(starId, planet.id, connections).flatMap((connection): TonedLineRange[] =>
    connection.from === starId
      ? connection.importLines.map((range) => ({ ...range, tone: "uses" }))
      : connection.usedExportLines.map((range) => ({ ...range, tone: "used-by" })),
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
  /** The middle of a line (by its place in the planet's colours) from the star to a planet, in the scene. */
  lineMidpoint(index: number, line?: number): THREE.Vector3;
  /** Moves the planets along their orbits; with the camera, a two-coloured planet's lines and halves face it. */
  update(seconds: number, camera?: THREE.Camera): void;
  /** Enlarges one planet (index), or none. */
  highlight(index: number | null): void;
  dispose(): void;
};

/** How far the control point of a two-coloured planet's lines sits from the straight line, so they bend apart. */
const BEND = 2.4;
const BENT_LINE_POINTS = 16;

/**
 * The planets of a clicked star, orbiting it on 1–3 tilted orbits, each with its name tag
 * and a line from the star, in the planet's colour. A planet with two colours (an import cycle) is half one colour,
 * half the other, with one line in each colour, bent apart so both show.
 */
export function buildSolarSystem(planets: Array<{ name: string; colours: string[] }>, starRadius: number): SolarSystem {
  const group = new THREE.Group();
  const meshes: THREE.Mesh[] = [];
  const lines: Array<THREE.Line<THREE.BufferGeometry>> = [];
  /** Per line: its planet (index) and how it bends (0: straight, 1 or -1: to either side). */
  const lineInfo: Array<{ planet: number; bend: number; midpoint: THREE.Vector3 }> = [];
  /** Per planet: its lines (indexes into `lines`). */
  const linesOf: number[][] = [];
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
    const twoColours = planet.colours.length > 1;
    const mesh = new THREE.Mesh(
      twoColours ? halvedSphere(1.6, planet.colours[0]!, planet.colours[1]!) : new THREE.SphereGeometry(1.6, 16, 16),
      twoColours ? new THREE.MeshBasicMaterial({ vertexColors: true }) : new THREE.MeshBasicMaterial({ color: planet.colours[0] }),
    );
    mesh.userData = {
      radius: orbit.radius,
      tilt: orbit.tilt,
      angle: (index / planets.length) * Math.PI * 2,
      speed: 0.25 / (1 + (index % orbitCount)),
    };
    const tag = textSprite(planet.name, planet.colours[0]!, 26);
    tag.scale.multiplyScalar(0.6);
    tag.position.set(0, 3, 0);
    mesh.add(tag);
    group.add(mesh);
    meshes.push(mesh);

    linesOf.push(
      planet.colours.map((colour, i) => {
        const pointCount = twoColours ? BENT_LINE_POINTS + 1 : 2;
        const line = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(Array.from({ length: pointCount }, () => new THREE.Vector3())),
          new THREE.LineBasicMaterial({ color: colour, transparent: true, opacity: 0.75 }),
        );
        group.add(line);
        lines.push(line);
        lineInfo.push({ planet: index, bend: twoColours ? (i === 0 ? 1 : -1) : 0, midpoint: new THREE.Vector3() });
        return lines.length - 1;
      }),
    );
  });

  const axis = new THREE.Vector3(1, 0, 0);
  const toCamera = new THREE.Vector3();
  const side = new THREE.Vector3();
  const control = new THREE.Vector3();
  const facing = new THREE.Quaternion();
  const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(), control, new THREE.Vector3());
  const solarSystem: SolarSystem = {
    group,
    planetAt(ray) {
      const planetHit = ray.intersectObjects(meshes, false)[0];
      if (planetHit) return meshes.indexOf(planetHit.object as THREE.Mesh);
      const threshold = ray.params.Line.threshold;
      ray.params.Line.threshold = 0.8;
      const lineHit = ray.intersectObjects(lines, false)[0];
      ray.params.Line.threshold = threshold;
      return lineHit ? lineInfo[lines.indexOf(lineHit.object as THREE.Line<THREE.BufferGeometry>)]!.planet : null;
    },
    planetPosition(index) {
      return meshes[index]!.getWorldPosition(new THREE.Vector3());
    },
    lineMidpoint(index, line = 0) {
      return group.localToWorld(lineInfo[linesOf[index]![line]!]!.midpoint.clone());
    },
    update(seconds, camera) {
      // Where the camera is, seen from the star: bent lines bend sideways to it, and halved spheres face it.
      if (camera) group.worldToLocal(camera.getWorldPosition(toCamera));
      else toCamera.set(0, 0, 1);
      meshes.forEach((mesh, index) => {
        const { radius, tilt, angle, speed } = mesh.userData as { radius: number; tilt: number; angle: number; speed: number };
        const a = angle + seconds * speed;
        mesh.position.set(Math.cos(a) * radius, 0, Math.sin(a) * radius).applyAxisAngle(axis, tilt);
        if (camera && mesh.material instanceof THREE.MeshBasicMaterial && mesh.material.vertexColors) {
          mesh.quaternion.copy(group.getWorldQuaternion(facing).invert().multiply(camera.getWorldQuaternion(new THREE.Quaternion())));
        }
        side.crossVectors(mesh.position, toCamera).normalize();
        for (const lineIndex of linesOf[index]!) {
          const info = lineInfo[lineIndex]!;
          const positions = lines[lineIndex]!.geometry.attributes.position!;
          if (info.bend === 0) {
            positions.setXYZ(1, mesh.position.x, mesh.position.y, mesh.position.z);
            info.midpoint.copy(mesh.position).multiplyScalar(0.5);
          } else {
            control.copy(mesh.position).multiplyScalar(0.5).addScaledVector(side, BEND * info.bend);
            curve.v2.copy(mesh.position);
            curve.getPoints(BENT_LINE_POINTS).forEach((point, i) => positions.setXYZ(i, point.x, point.y, point.z));
            curve.getPoint(0.5, info.midpoint);
          }
          positions.needsUpdate = true;
          lines[lineIndex]!.geometry.computeBoundingSphere();
        }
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

/** A sphere coloured `left` where x < 0 and `right` where x > 0, with a sharp edge between the halves. */
function halvedSphere(radius: number, left: string, right: string): THREE.BufferGeometry {
  const geometry = new THREE.SphereGeometry(radius, 16, 16).toNonIndexed();
  const positions = geometry.attributes.position!;
  const colours = new Float32Array(positions.count * 3);
  const [leftColour, rightColour] = [new THREE.Color(left), new THREE.Color(right)];
  for (let triangle = 0; triangle < positions.count; triangle += 3) {
    const centreX = positions.getX(triangle) + positions.getX(triangle + 1) + positions.getX(triangle + 2);
    const colour = centreX < 0 ? leftColour : rightColour;
    for (let corner = triangle; corner < triangle + 3; corner++) colour.toArray(colours, corner * 3);
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(colours, 3));
  return geometry;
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
