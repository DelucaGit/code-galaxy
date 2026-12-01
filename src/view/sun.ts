import * as THREE from "three";
import { SUN_COLOURS } from "./colours.js";

const TEXTURE_SIZE = 256;
const DISC_RADIUS = 0.42;
const DISC_EDGE_SOFTNESS = 0.015;
const LIMB_DARKENING = 0.55;
const DISC_BRIGHTNESS = 0.62;
const CORONA_BRIGHTNESS = 0.7;
const STREAMERS = 9;
const SECONDS_PER_TURN = 240;

export const SUN_LOOK = "sun";

export function sunMaker(): (size: number) => THREE.Sprite {
  const texture = new THREE.CanvasTexture(sunCanvas());
  texture.colorSpace = THREE.SRGBColorSpace;
  return (size) => {
    const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false });
    const sprite = new THREE.Sprite(material);
    sprite.name = SUN_LOOK;
    sprite.scale.set(size, size, size);
    sprite.raycast = () => {};
    sprite.add(discHitArea());
    sprite.onBeforeRender = () => {
      material.rotation = ((performance.now() / 1000) * Math.PI * 2) / SECONDS_PER_TURN;
    };
    return sprite;
  };
}

function discHitArea(): THREE.Mesh {
  const radiusOverSize = DISC_RADIUS / 2;
  return new THREE.Mesh(new THREE.SphereGeometry(radiusOverSize, 16, 12), new THREE.MeshBasicMaterial({ visible: false }));
}

function sunCanvas(): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = TEXTURE_SIZE;
  const context = canvas.getContext("2d")!;
  const image = context.createImageData(TEXTURE_SIZE, TEXTURE_SIZE);
  const surface = rgb(SUN_COLOURS.surface);
  const granule = rgb(SUN_COLOURS.granule);
  const corona = rgb(SUN_COLOURS.corona);
  for (let row = 0; row < TEXTURE_SIZE; row++) {
    for (let column = 0; column < TEXTURE_SIZE; column++) {
      const x = (column + 0.5) / (TEXTURE_SIZE / 2) - 1;
      const y = (row + 0.5) / (TEXTURE_SIZE / 2) - 1;
      const distance = Math.hypot(x, y);
      const pixel = distance < DISC_RADIUS + DISC_EDGE_SOFTNESS ? discPixel(x, y, distance, surface, granule) : coronaPixel(x, y, distance, corona);
      image.data.set(pixel.map((channel) => Math.round(Math.min(1, channel) * 255)), (row * TEXTURE_SIZE + column) * 4);
    }
  }
  context.putImageData(image, 0, 0);
  return canvas;
}

type Rgb = [number, number, number];
type Rgba = [number, number, number, number];

function discPixel(x: number, y: number, distance: number, surface: Rgb, granule: Rgb): Rgba {
  const fromCentre = Math.min(1, distance / DISC_RADIUS);
  const facing = Math.sqrt(1 - fromCentre * fromCentre);
  const limb = 1 - LIMB_DARKENING * (1 - facing);
  const granulation = layeredNoise(x * 18, y * 18);
  const mix = 0.1 + 0.8 * smoothstep(0.3, 0.7, granulation) * facing;
  const brightness = DISC_BRIGHTNESS * limb;
  const edge = smoothstep(DISC_RADIUS + DISC_EDGE_SOFTNESS, DISC_RADIUS - DISC_EDGE_SOFTNESS, distance);
  const glow = coronaPixel(x, y, distance, surface);
  const colour = surface.map((channel, index) => (channel + (granule[index]! - channel) * mix) * brightness);
  return [...colour.map((channel, index) => channel * edge + glow[index]! * (1 - edge)), Math.max(edge, glow[3])] as Rgba;
}

function coronaPixel(x: number, y: number, distance: number, corona: Rgb): Rgba {
  const beyondDisc = Math.max(0, distance - DISC_RADIUS) / (1 - DISC_RADIUS);
  const angle = Math.atan2(y, x);
  const streamer = 0.5 + 0.5 * Math.pow(Math.abs(Math.sin((angle * STREAMERS) / 2 + 1.3 * Math.sin(angle * 3))), 3);
  const wisps = 0.75 + 0.5 * layeredNoise(Math.cos(angle) * 4 + 10, Math.sin(angle) * 4 + beyondDisc * 3);
  const falloff = Math.pow(1 - Math.min(1, beyondDisc), 3) * Math.exp(-beyondDisc * 3);
  const alpha = Math.min(1, CORONA_BRIGHTNESS * falloff * streamer * wisps);
  return [...corona, alpha] as Rgba;
}

function layeredNoise(x: number, y: number): number {
  return (valueNoise(x, y) * 4 + valueNoise(x * 2.1, y * 2.1) * 2 + valueNoise(x * 4.3, y * 4.3)) / 7;
}

function valueNoise(x: number, y: number): number {
  const column = Math.floor(x);
  const row = Math.floor(y);
  const across = smoothstep(0, 1, x - column);
  const down = smoothstep(0, 1, y - row);
  const top = lerp(latticeValue(column, row), latticeValue(column + 1, row), across);
  const bottom = lerp(latticeValue(column, row + 1), latticeValue(column + 1, row + 1), across);
  return lerp(top, bottom, down);
}

function latticeValue(column: number, row: number): number {
  const hashed = Math.sin(column * 127.1 + row * 311.7) * 43758.5453;
  return hashed - Math.floor(hashed);
}

function smoothstep(from: number, to: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

function lerp(from: number, to: number, amount: number): number {
  return from + (to - from) * amount;
}

function rgb(hex: string): Rgb {
  const [r, g, b] = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16) / 255);
  return [r!, g!, b!];
}
