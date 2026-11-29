import { DIRECTION_COLOURS, folderColour } from "./colours.js";
import { STAR_KIND_STYLE } from "./star-kind-style.js";

type LegendEntry = {
  text: string;
  /** The swatch's colours, the same values the view draws with. */
  colours: string[];
  /** How the swatch looks: separate dots, one dot split in two halves (an import cycle's planet), or lines. */
  shape: "dots" | "split" | "lines";
  opacity?: number;
};

const { uses, "used-by": usedBy } = DIRECTION_COLOURS;
const neighbourGalaxy = STAR_KIND_STYLE["neighbour-galaxy"];

/** Every colour the view uses with meaning. When one changes, update docs/COLOURS.md too. */
const LEGEND_ENTRIES: LegendEntry[] = [
  {
    text: "Folder colour: stars in the same folder share a colour; it only groups files",
    colours: [0, 1, 2, 3].map(folderColour),
    shape: "dots",
  },
  { text: "Entry point: larger, warm yellow", colours: [STAR_KIND_STYLE["entry-point"].colour!], shape: "dots" },
  { text: "Test star: smaller, grey-blue", colours: [STAR_KIND_STYLE["test-star"].colour!], shape: "dots" },
  {
    text: "Neighbour galaxy: violet and faint, at the outskirts",
    colours: [neighbourGalaxy.colour!],
    shape: "dots",
    opacity: neighbourGalaxy.opacity,
  },
  { text: "Gold planet: a file the selected star uses", colours: [uses], shape: "dots" },
  { text: "Blue planet: a file that uses the selected star", colours: [usedBy], shape: "dots" },
  { text: "Half gold, half blue planet: both (an import cycle)", colours: [uses, usedBy], shape: "split" },
  { text: "Lit-up code lines: gold for import lines, blue for used exports", colours: [uses, usedBy], shape: "lines" },
];

/**
 * Fills `element` with the colour legend: a "Colours" button that collapses and opens it, and one `.legend-entry`
 * per colour, each with `.legend-colour` swatches. Everything is written with textContent.
 */
export function createLegend(element: HTMLElement): void {
  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "legend-toggle";
  toggle.textContent = "Colours";
  toggle.setAttribute("aria-expanded", "true");
  const list = document.createElement("ul");
  list.className = "legend-entries";
  list.id = "legend-entries";
  toggle.setAttribute("aria-controls", list.id);
  toggle.addEventListener("click", () => {
    list.hidden = !list.hidden;
    toggle.setAttribute("aria-expanded", String(!list.hidden));
  });

  for (const entry of LEGEND_ENTRIES) {
    const item = document.createElement("li");
    item.className = "legend-entry";
    const swatch = document.createElement("span");
    swatch.className = `legend-swatch is-${entry.shape}`;
    swatch.setAttribute("aria-hidden", "true");
    for (const colour of entry.colours) {
      const part = document.createElement("span");
      part.className = "legend-colour";
      part.style.backgroundColor = colour;
      if (entry.opacity !== undefined) part.style.opacity = String(entry.opacity);
      swatch.append(part);
    }
    const text = document.createElement("span");
    text.textContent = entry.text;
    item.append(swatch, text);
    list.append(item);
  }
  element.append(toggle, list);
}

/** The code view's lit-up lines are styled in index.html; their colours come from the same constants. */
export function setColourVariables(root: HTMLElement): void {
  root.style.setProperty("--uses", uses);
  root.style.setProperty("--used-by", usedBy);
}
