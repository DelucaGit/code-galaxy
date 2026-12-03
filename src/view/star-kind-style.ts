import type { StarKind } from "../galaxy.js";

export type StarKindStyle = {
  size: number;
  opacityWhenNothingSelected: number;
  label: string;
};

export const STAR_KIND_STYLE: Record<StarKind, StarKindStyle> = {
  star: { size: 1, opacityWhenNothingSelected: 1, label: "star" },
  "entry-point": { size: 1.9, opacityWhenNothingSelected: 1, label: "entry point" },
  "test-star": { size: 0.6, opacityWhenNothingSelected: 1, label: "test star" },
  "neighbour-galaxy": { size: 1, opacityWhenNothingSelected: 0.45, label: "neighbour galaxy" },
};
