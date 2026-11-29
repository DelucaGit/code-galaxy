import * as THREE from "three";
import type { Planet } from "../galaxy.js";
import { PLANET_COLOURS } from "./side-panel.js";

/** Planets spread over up to this many tilted orbits. */
const ORBITS = 3;

export type SolarSystem = {
  /** Added to the star's own 3D object, so it follows the star. */
  group: THREE.Group;
  /** One mesh per planet, in the star's planet order (for hover hit tests). */
  planets: THREE.Mesh[];
  /** Moves the planets along their orbits. */
  update(seconds: number): void;
  /** Enlarges one planet (index), or none. */
  highlight(index: number | null): void;
  dispose(): void;
};

/** The planets of a clicked star, orbiting it on 1–3 tilted orbits with name tags, coloured by kind. */
export function buildSolarSystem(planets: Planet[], starRadius: number): SolarSystem {
  const group = new THREE.Group();
  const meshes: THREE.Mesh[] = [];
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
    const colour = PLANET_COLOURS[planet.kind];
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1.6, 16, 16), new THREE.MeshBasicMaterial({ color: colour }));
    mesh.userData = {
      index,
      radius: orbit.radius,
      tilt: orbit.tilt,
      angle: (index / planets.length) * Math.PI * 2,
      speed: 0.25 / (1 + (index % orbitCount)),
    };
    const tag = textSprite(planet.name, colour, 26);
    tag.scale.multiplyScalar(0.6);
    tag.position.set(0, 3, 0);
    mesh.add(tag);
    group.add(mesh);
    meshes.push(mesh);
  });

  const axis = new THREE.Vector3(1, 0, 0);
  const solarSystem: SolarSystem = {
    group,
    planets: meshes,
    update(seconds) {
      for (const mesh of meshes) {
        const { radius, tilt, angle, speed } = mesh.userData as { radius: number; tilt: number; angle: number; speed: number };
        const a = angle + seconds * speed;
        mesh.position.set(Math.cos(a) * radius, 0, Math.sin(a) * radius).applyAxisAngle(axis, tilt);
      }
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
