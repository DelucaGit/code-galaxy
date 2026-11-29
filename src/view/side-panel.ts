import type { Planet, Star } from "../galaxy.js";

/** One connection as the side panel lists it: the star at the other end and the names that flow across. */
export type PanelConnection = { id: string; kind: Star["kind"]; names: string[] };

export type SidePanel = {
  show(star: Star, uses: PanelConnection[], usedBy: PanelConnection[]): void;
  hide(): void;
  /** Highlights a planet's row (index into the star's planets), or none; scrolls it into view when asked. */
  highlightPlanet(index: number | null, scrollIntoView?: boolean): void;
};

export const PLANET_COLOURS: Record<Planet["kind"], string> = {
  function: "#7ee0a8",
  component: "#ff9ad5",
  type: "#9ab0ff",
  class: "#ffb36b",
  variable: "#d0d4e8",
  enum: "#ffe17a",
  import: "#b49cff",
};

const KIND_TEXT: Record<Star["kind"], string> = {
  star: "star",
  "entry-point": "entry point",
  "test-star": "test star",
  "neighbour-galaxy": "neighbour galaxy",
};

/**
 * The side panel for a clicked star. Everything is written with textContent,
 * so file names and types are never interpreted as HTML.
 */
export function createSidePanel(
  element: HTMLElement,
  handlers: {
    nameOf: (id: string) => string;
    onNavigate: (id: string) => void;
    onPlanetHover: (index: number | null) => void;
    onClose: () => void;
  },
): SidePanel {
  const body = el("div");
  const close = el("button", "x", "×");
  close.type = "button";
  close.setAttribute("aria-label", "Close");
  close.addEventListener("click", handlers.onClose);
  element.append(close, body);

  body.addEventListener("pointerover", (event) => {
    const row = (event.target as HTMLElement).closest<HTMLElement>("[data-planet]");
    handlers.onPlanetHover(row ? Number(row.dataset.planet) : null);
  });
  body.addEventListener("pointerleave", () => handlers.onPlanetHover(null));

  const connectionList = (connections: PanelConnection[]) => {
    if (connections.length === 0) return [el("div", "sub", "None")];
    return connections.map((connection) => {
      const item = el("div", "item");
      const anchor = el("a", "nav", handlers.nameOf(connection.id));
      anchor.href = "#";
      anchor.title = connection.id;
      anchor.dataset.id = connection.id;
      anchor.addEventListener("click", (event) => {
        event.preventDefault();
        handlers.onNavigate(connection.id);
      });
      item.append(anchor, " ", el("span", "sub", KIND_TEXT[connection.kind]));
      for (const name of connection.names) item.append(el("br"), el("code", undefined, name));
      return item;
    });
  };

  return {
    show(star, uses, usedBy) {
      const planets = star.planets.length
        ? star.planets.map((planet, index) => {
            const row = el("div", "chip");
            row.dataset.planet = String(index);
            row.style.borderLeftColor = PLANET_COLOURS[planet.kind];
            row.append(el("code", undefined, planet.name), el("span", "k", planet.kind));
            if (planet.type) row.append(el("br"), el("code", undefined, planet.type));
            return row;
          })
        : [el("div", "sub", "No planets")];
      const isNeighbourGalaxy = star.kind === "neighbour-galaxy";
      body.replaceChildren(
        el("h2", undefined, handlers.nameOf(star.id)),
        el("div", "sub path", isNeighbourGalaxy ? "package" : star.id),
        el("span", "tag", KIND_TEXT[star.kind]),
        el("h3", undefined, isNeighbourGalaxy ? "Used from it" : "Planets"),
        ...planets,
        el("h3", undefined, "Uses"),
        ...connectionList(uses),
        el("h3", undefined, "Used by"),
        ...connectionList(usedBy),
        ...(star.alsoUses.length
          ? [el("h3", undefined, "Also uses"), ...star.alsoUses.map((file) => el("div", undefined, el("code", undefined, file)))]
          : []),
      );
      element.hidden = false;
      element.scrollTop = 0;
    },
    hide() {
      element.hidden = true;
    },
    highlightPlanet(index, scrollIntoView = false) {
      for (const row of body.querySelectorAll<HTMLElement>("[data-planet]")) {
        const on = index !== null && row.dataset.planet === String(index);
        row.classList.toggle("hl", on);
        if (on && scrollIntoView) row.scrollIntoView({ block: "nearest" });
      }
    },
  };
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, ...children: Array<string | Node>): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.append(...children);
  return element;
}
