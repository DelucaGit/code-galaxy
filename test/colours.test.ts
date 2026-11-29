import { describe, expect, test } from "vitest";
import { DIRECTION_COLOURS, FOLDER_PALETTE, folderColour } from "../src/view/colours.js";
import { hexToOkLch, okLabDistance } from "../src/view/oklab.js";
import { STAR_KIND_STYLE } from "../src/view/star-kind-style.js";

/** The five colours that carry meaning. Folder colours must never be mistaken for one of them. */
const MEANING_COLOURS = {
  "entry point": STAR_KIND_STYLE["entry-point"].colour!,
  "test star": STAR_KIND_STYLE["test-star"].colour!,
  "neighbour galaxy": STAR_KIND_STYLE["neighbour-galaxy"].colour!,
  "gold planet": DIRECTION_COLOURS.uses,
  "blue planet": DIRECTION_COLOURS["used-by"],
};

/** ΔE_OK a folder colour keeps from every meaning colour: clearly different, not just a shade off. */
const MIN_DISTANCE_TO_MEANING = 0.12;
/** ΔE_OK between any two folder colours, so folders stay apart on the dark background (about two JNDs). */
const MIN_DISTANCE_BETWEEN_FOLDERS = 0.04;
/** OKLCH lightness a folder colour needs to stay visible on the view's background (#02030a, L ≈ 0.03). */
const MIN_LIGHTNESS = 0.5;

const meaning = Object.entries(MEANING_COLOURS);

describe("folder palette", () => {
  test("has 6 to 8 colours", () => {
    expect(FOLDER_PALETTE.length).toBeGreaterThanOrEqual(6);
    expect(FOLDER_PALETTE.length).toBeLessThanOrEqual(8);
  });

  test.each(FOLDER_PALETTE)("%s is far from every meaning colour", (colour) => {
    for (const [name, meaningColour] of meaning) {
      expect(okLabDistance(colour, meaningColour), `distance to ${name}`).toBeGreaterThanOrEqual(MIN_DISTANCE_TO_MEANING);
    }
  });

  test.each(FOLDER_PALETTE)("%s is less saturated and less bright than every meaning colour", (colour) => {
    const folder = hexToOkLch(colour);
    for (const [name, meaningColour] of meaning) {
      const other = hexToOkLch(meaningColour);
      expect(folder.C, `chroma vs ${name}`).toBeLessThan(other.C);
      expect(folder.L, `lightness vs ${name}`).toBeLessThan(other.L);
    }
  });

  test.each(FOLDER_PALETTE)("%s is still visible on the dark background", (colour) => {
    expect(hexToOkLch(colour).L).toBeGreaterThanOrEqual(MIN_LIGHTNESS);
  });

  test("folder colours are distinguishable from each other", () => {
    for (const [i, first] of FOLDER_PALETTE.entries()) {
      for (const second of FOLDER_PALETTE.slice(i + 1)) {
        expect(okLabDistance(first, second), `${first} vs ${second}`).toBeGreaterThanOrEqual(MIN_DISTANCE_BETWEEN_FOLDERS);
      }
    }
  });

  test("folders take the palette in order, so neighbouring folders differ, and repeat it when there are more", () => {
    const colours = Array.from({ length: FOLDER_PALETTE.length * 2 + 1 }, (_, i) => folderColour(i));
    expect(colours.slice(0, FOLDER_PALETTE.length)).toEqual([...FOLDER_PALETTE]);
    expect(colours[FOLDER_PALETTE.length]).toBe(FOLDER_PALETTE[0]);
    for (let i = 1; i < colours.length; i++) expect(colours[i]).not.toBe(colours[i - 1]);
  });
});

describe("OKLab conversion", () => {
  test("matches known values", () => {
    expect(hexToOkLch("#ffffff").L).toBeCloseTo(1, 3);
    expect(hexToOkLch("#000000").L).toBeCloseTo(0, 6);
    // Reference OKLCH for pure red: L 0.628, C 0.258, h 29.2.
    const red = hexToOkLch("#ff0000");
    expect(red.L).toBeCloseTo(0.628, 3);
    expect(red.C).toBeCloseTo(0.258, 3);
    expect(red.h).toBeCloseTo(29.2, 1);
  });
});
