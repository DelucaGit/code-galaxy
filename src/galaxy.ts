/**
 * Galaxy data: the interface between the code reader and the galaxy view.
 * The shape follows the spec (issue #8) and uses the words from GLOSSARY.md.
 */

/** Star ids of neighbour galaxies start with this, followed by the package name. Shared by the code reader and the view. */
export const NEIGHBOUR_GALAXY_PREFIX = "pkg:";

export type StarKind = "star" | "entry-point" | "test-star" | "neighbour-galaxy";

export type Star = {
  /** Path relative to the codebase root (always with "/"), or "pkg:<package name>" for neighbour galaxies. */
  id: string;
  /** Folder of the star relative to the codebase root ("." for the root). A neighbour galaxy has no folder and uses its id. */
  folder: string;
  kind: StarKind;
  /** Imported CSS, images and JSON. */
  alsoUses: string[];
};

/** Lines in a file, 1-based and inclusive (a multi-line import is one range). */
export type LineRange = { start: number; end: number };

export type Connection = {
  from: string;
  to: string;
  /** Imported names as "name: type". */
  dataFlow: string[];
  /** Where `from`'s code imports `to`: import/export-from declarations and require()/import() calls. Lines in `from`. */
  importLines: LineRange[];
  /** The exported declarations of `to` that `from` uses, by the names it imports. Lines in `to`. Empty for neighbour galaxies. */
  usedExportLines: LineRange[];
};

export type Branch = {
  star: string;
  line: number;
  path: number;
  condition: string;
};

export type Step = {
  from: string;
  to: string;
  function: string;
  line: number;
  trailLost?: string;
  data?: StepData;
  repeated?: true;
  branch?: Branch;
  foldedCalls?: string[];
  returns?: true;
};

export type StepData = { in: string[]; out: string };

export type Behaviour = {
  name: string;
  star: string;
  tests: string[];
  journey: Step[];
  foldedCalls?: string[];
};

export function callsIntoAnotherStar(journey: Step[]): number {
  return journey.filter((step) => !step.returns && !step.trailLost).length;
}

export type Galaxy = {
  codebase: string;
  stars: Star[];
  connections: Connection[];
  behaviours: Behaviour[];
};
