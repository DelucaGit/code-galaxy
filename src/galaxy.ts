/**
 * Galaxy data: the interface between the code reader and the galaxy view.
 * The shape follows the spec (issue #8) and uses the words from GLOSSARY.md.
 */

/** Star ids of neighbour galaxies start with this, followed by the package name. Shared by the code reader and the view. */
export const NEIGHBOUR_GALAXY_PREFIX = "pkg:";

export type StarKind = "star" | "entry-point" | "test-star" | "neighbour-galaxy";

export type PlanetKind = "function" | "component" | "type" | "class" | "variable" | "enum" | "import";

export type Planet = {
  name: string;
  kind: PlanetKind;
  type: string;
};

export type Star = {
  /** Path relative to the codebase root (always with "/"), or "pkg:<package name>" for neighbour galaxies. */
  id: string;
  /** Folder of the star relative to the codebase root ("." for the root). A neighbour galaxy has no folder and uses its id. */
  folder: string;
  kind: StarKind;
  planets: Planet[];
  /** Imported CSS, images and JSON. */
  alsoUses: string[];
};

export type Connection = {
  from: string;
  to: string;
  /** Imported names as "name: type". */
  dataFlow: string[];
};

export type Galaxy = {
  codebase: string;
  stars: Star[];
  connections: Connection[];
};
