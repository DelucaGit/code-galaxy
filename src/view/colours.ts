/**
 * The colours the view draws with that are not a kind of star (those are in star-kind-style.ts).
 * The legend (legend.ts) reads the same values, so it cannot drift. When a colour or its meaning changes,
 * update docs/COLOURS.md too.
 *
 * This file uses no DOM types, so the Node-side test project can import it too.
 */

/** The selected star's connections, planets and lit-up code lines: gold for a file it uses, blue for one that uses it. */
export const DIRECTION_COLOURS = { uses: "#ffcf7a", "used-by": "#7ab8ff" } as const;

/**
 * The folder colours: soft, muted colours that only group files. Bright, strong colours are kept for things with
 * meaning, so every folder colour is darker, less saturated and perceptually far (OKLab) from every meaning colour;
 * test/colours.test.ts measures this. The order alternates hue families, so neighbouring folders differ.
 */
export const FOLDER_PALETTE = [
  "#815f5c", // dusty rose
  "#747c5e", // sage
  "#796781", // muted mauve
  "#557a70", // muted teal
  "#8e7060", // clay
  "#4c6f7d", // deep slate teal
  "#636e51", // olive
] as const;

/** A folder's colour, by the folder's place in the sorted list of folders; the palette repeats when there are more. */
export function folderColour(index: number): string {
  return FOLDER_PALETTE[index % FOLDER_PALETTE.length]!;
}
