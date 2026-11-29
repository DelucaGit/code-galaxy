import type { StarKind } from "../galaxy.js";

export type StarKindStyle = {
  /** Multiplies the star's size, which otherwise grows with its number of connections. */
  size: number;
  /** Fixed colour, or null to take the star's folder colour. */
  colour: string | null;
  /** Opacity when nothing is selected. */
  opacity: number;
  /** How the kind is written in the code view header. */
  label: string;
};

/** How each kind of star looks: the one place the view decides this. */
export const STAR_KIND_STYLE: Record<StarKind, StarKindStyle> = {
  star: { size: 1, colour: null, opacity: 1, label: "star" },
  // Entry points are larger and warm yellow.
  "entry-point": { size: 1.9, colour: "#ffd36b", opacity: 1, label: "entry point" },
  // Test stars are smaller and grey-blue.
  "test-star": { size: 0.6, colour: "#7f93b2", opacity: 1, label: "test star" },
  // Neighbour galaxies are violet and look fainter than the codebase's own stars.
  "neighbour-galaxy": { size: 1, colour: "#a77bff", opacity: 0.45, label: "neighbour galaxy" },
};
