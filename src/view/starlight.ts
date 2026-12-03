import * as THREE from "three";
import type { StarKind } from "../galaxy.js";
import { STARLIGHT_COLOUR } from "./colours.js";
import { STAR_KIND_STYLE } from "./star-kind-style.js";

const TEXTURE_SIZE = 128;
const LONG_RAY = 0.5;
const SHORT_RAY = 0.3;
const RAY_WIDTH = 0.04;

export type StarlightMaker = (kind: StarKind, size: number) => THREE.Sprite;

export function starlightMaker(): StarlightMaker {
  const texture = starlightTexture();
  return (kind, size) => {
    const style = STAR_KIND_STYLE[kind];
    const material = new THREE.SpriteMaterial({
      map: texture,
      color: STARLIGHT_COLOUR,
      opacity: style.opacityWhenNothingSelected,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const sprite = new THREE.Sprite(material);
    sprite.scale.set(size, size, 1);
    return sprite;
  };
}

function starlightTexture(): THREE.Texture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = TEXTURE_SIZE;
  const context = canvas.getContext("2d")!;
  context.globalCompositeOperation = "lighter";
  drawGlow(context);
  for (const angle of [0, 90]) drawRay(context, angle, LONG_RAY, 1);
  for (const angle of [45, 135]) drawRay(context, angle, SHORT_RAY, 0.55);
  drawCore(context);
  return new THREE.CanvasTexture(canvas);
}

function drawGlow(context: CanvasRenderingContext2D): void {
  const centre = TEXTURE_SIZE / 2;
  const gradient = context.createRadialGradient(centre, centre, 0, centre, centre, centre);
  gradient.addColorStop(0, "rgba(255,255,255,0.5)");
  gradient.addColorStop(0.15, "rgba(255,255,255,0.35)");
  gradient.addColorStop(0.45, "rgba(255,255,255,0.08)");
  gradient.addColorStop(1, "rgba(255,255,255,0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, TEXTURE_SIZE, TEXTURE_SIZE);
}

function drawRay(context: CanvasRenderingContext2D, angleDegrees: number, length: number, brightness: number): void {
  const centre = TEXTURE_SIZE / 2;
  const reach = length * TEXTURE_SIZE;
  const halfWidth = (RAY_WIDTH * TEXTURE_SIZE) / 2;
  const gradient = context.createLinearGradient(-reach, 0, reach, 0);
  gradient.addColorStop(0, "rgba(255,255,255,0)");
  gradient.addColorStop(0.5, `rgba(255,255,255,${brightness})`);
  gradient.addColorStop(1, "rgba(255,255,255,0)");
  context.save();
  context.translate(centre, centre);
  context.rotate((angleDegrees * Math.PI) / 180);
  context.fillStyle = gradient;
  context.beginPath();
  context.moveTo(-reach, 0);
  context.quadraticCurveTo(0, -halfWidth, reach, 0);
  context.quadraticCurveTo(0, halfWidth, -reach, 0);
  context.fill();
  context.restore();
}

function drawCore(context: CanvasRenderingContext2D): void {
  const centre = TEXTURE_SIZE / 2;
  const radius = TEXTURE_SIZE * 0.08;
  const gradient = context.createRadialGradient(centre, centre, 0, centre, centre, radius);
  gradient.addColorStop(0, "rgba(255,255,255,1)");
  gradient.addColorStop(0.6, "rgba(255,255,255,0.9)");
  gradient.addColorStop(1, "rgba(255,255,255,0)");
  context.fillStyle = gradient;
  context.beginPath();
  context.arc(centre, centre, radius, 0, Math.PI * 2);
  context.fill();
}
