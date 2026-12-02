import { BRANCH_PATH_COLOURS, DIRECTION_COLOURS, SPACE_COLOUR, STARLIGHT_COLOUR, SUN_COLOURS } from "./colours.js";
import { STAR_KIND_STYLE } from "./star-kind-style.js";

type LegendEntry = {
  text: string;
  colours: string[];
  shape: "dots" | "lines";
  opacity?: number;
};

const { uses, "used-by": usedBy } = DIRECTION_COLOURS;

const LEGEND_ENTRIES: LegendEntry[] = [
  { text: "Star: a file, shining white", colours: [STARLIGHT_COLOUR], shape: "dots" },
  {
    text: "Sun: the main entry point, a large glowing sun with a corona",
    colours: [SUN_COLOURS.surface, SUN_COLOURS.corona],
    shape: "dots",
  },
  { text: "Entry point: a larger white star", colours: [STARLIGHT_COLOUR], shape: "dots" },
  { text: "Test star: a smaller white star", colours: [STARLIGHT_COLOUR], shape: "dots" },
  {
    text: "Neighbour galaxy: faint white stars at the outskirts",
    colours: [STARLIGHT_COLOUR],
    shape: "dots",
    opacity: STAR_KIND_STYLE["neighbour-galaxy"].opacityWhenNothingSelected,
  },
  { text: "Planet: a white star orbiting the selected star, on a white line", colours: [STARLIGHT_COLOUR], shape: "dots" },
  { text: "Gold pulses: data flowing in from a file the selected star uses", colours: [uses], shape: "dots" },
  { text: "Blue pulses: data flowing out to a file that uses the selected star", colours: [usedBy], shape: "dots" },
  { text: "Gold and blue pulses: both ways (an import cycle)", colours: [uses, usedBy], shape: "dots" },
  { text: "Lit-up code lines: gold for import lines, blue for used exports", colours: [uses, usedBy], shape: "lines" },
  {
    text: "Branch: in a journey, each path of a split has its own colour and a label with its condition",
    colours: [...BRANCH_PATH_COLOURS],
    shape: "lines",
  },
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
  root.style.setProperty("--bg", SPACE_COLOUR);
}
