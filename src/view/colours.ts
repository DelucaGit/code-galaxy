/**
 * The colours the view draws with that are not a kind of star (those are in star-kind-style.ts).
 * The legend (legend.ts) reads the same values, so it cannot drift. When a colour or its meaning changes,
 * update docs/COLOURS.md too.
 *
 * This file uses no DOM types, so the Node-side test project can import it too.
 */

/** The selected star's connections, planets and lit-up code lines: gold for a file it uses, blue for one that uses it. */
export const DIRECTION_COLOURS = { uses: "#ffcf7a", "used-by": "#7ab8ff" } as const;

/** A folder's colour, by the folder's place in the sorted list of folders: evenly spread hues (golden angle). */
export function folderColour(index: number): string {
  return `hsl(${(index * 137.5) % 360}, 75%, 70%)`;
}
