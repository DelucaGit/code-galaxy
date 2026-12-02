/**
 * The functions the view puts on the page's global object so the smoke test (test/view.smoke.test.ts)
 * can find things on screen and click or hover them like a user would. main.ts installs them all in
 * one place, once the galaxy is laid out; the smoke test reads them with
 * `globalThis as unknown as SmokeTestHooks` inside `page.evaluate`.
 *
 * Besides these, the view sets a few attributes on <body> as readiness and state signals, which the
 * smoke test also reads:
 * - `data-galaxy="ready"`: the layout has settled and the hooks below are installed.
 * - `data-bloom="on" | "off"`: whether the bloom glow is drawn (off for large galaxies).
 * - `data-visible-stars`: how many stars the visibility toggles currently show.
 * - `data-selected-star`: the id of the clicked star, or empty.
 *
 * The planet tooltip is `#planet-tip`: it shows the data flow while the pointer is on a planet or its line.
 *
 * The code view is `#code-view`: a `.code-header` ("path · kind") and one `.code-line` per line of the file,
 * each with a `.line-number` and a `.line-text` of Prism `.token` spans. Lit-up lines have `.is-highlighted`,
 * and their `data-tone` says their colour ("uses" gold, "used-by" blue).
 *
 * A star opened during a journey is `#journey-star`: a `.journey-star-name` and one `.journey-star-call` per call
 * folded inside the visit, in run order.
 *
 * This file uses no DOM types, so the Node-side test project can import it too.
 */

/** A point in page pixels, as the graph library's graph2ScreenCoords returns it. */
export type ScreenPoint = { x: number; y: number };

export type PlanetDirection = "uses" | "used-by" | "both";

export type PulseColour = "gold" | "blue";

export type PlanetLook = { planet: string; tag: string; lines: Array<{ line: string; pulses: string }> };

export type JourneyState = { behaviour: string; lineUp: string[]; settled: boolean };

export type JourneyStepState = { number: number; total: number; function: string; repeated?: true; returns?: true };

export type ArcState = "hidden" | "hinted" | "current" | "travelled";

export type OpenedStar = { star: string; foldedCalls: string[] };

export type JourneyArcLook = {
  state: ArcState;
  opacity: number;
  middleOnScreen: ScreenPoint;
  colour: string;
  branch: { path: number; condition: string } | null;
};

export interface JourneySmokeTestHooks {
  journey(): JourneyState | null;
  starsAwayFromTheirPlace(): string[];
  journeyStep(): JourneyStepState | null;
  journeyArcs(): JourneyArcLook[];
  journeyPulseOnScreen(): ScreenPoint | null;
  journeyTrailLost(): string | null;
  journeyStepData(): string | null;
  openedStar(): OpenedStar | null;
}

export interface SmokeTestHooks extends JourneySmokeTestHooks {
  /** Where a star is on screen, or null when no star has that id. */
  starOnScreen(id: string): ScreenPoint | null;
  planets(): Array<{ id: string; direction: PlanetDirection }>;
  planetLook(id: string): PlanetLook | null;
  /** Where a planet of the open solar system (by its star id) is on screen, or null when there is no such planet. */
  planetOnScreen(id: string): ScreenPoint | null;
  /** Where the middle of the (first) line from the selected star to a planet (by its star id) is on screen, or null. */
  planetLineMidpointOnScreen(id: string): ScreenPoint | null;
  planetLineMidpointsOnScreen(id: string): Array<{ pulses: PulseColour; point: ScreenPoint }>;
  /** Where the middle of a connection (by its index in the graph data) is on screen, along its curve when it is bent. */
  connectionMidpointOnScreen(index: number): ScreenPoint;
  /** How the graph draws a connection (by its index in the graph data): its line colour and how many particles run on it. */
  connectionLook(index: number): { colour: string; particles: number };
  planetLinePulsesStartAt(id: string): Array<{ pulses: PulseColour; startsAt: "star" | "planet" }>;
  /** The lines (1-based) lit up in the code view, in order, each with its tone; empty when none are. */
  highlightedCodeLines(): Array<{ line: number; tone: "uses" | "used-by" }>;
  /** The file the open code view shows and its lit-up lines (1-based), or null when the code view is closed. */
  codeViewShows(): { file: string; lines: number[] } | null;
  /** Each star's position in the 3D layout, by star id. */
  starPositions(): Record<string, [number, number, number]>;
  /** A star's drawn size in the 3D layout, or null when no star has that id. */
  starSize(id: string): number | null;
  /** A star's drawn size across on screen, in page pixels, or null when no star has that id. */
  starSizeOnScreen(id: string): number | null;
  starLook(id: string): { look: "starlight" | "sun"; colour: string; opacity: number } | null;
  /**
   * The point the camera orbits around (the orbit controls' target) and the id of the star it follows: the selected
   * star, else the main entry point; null when it follows none (no entry point and nothing selected).
   */
  orbitTarget(): { starId: string | null; x: number; y: number; z: number };
  loosePointsInScene(): number;
  listedBehaviours(): Array<{ name: string; steps: string; tests: string }>;
}

export function installSmokeTestHooks(hooks: SmokeTestHooks): void {
  Object.assign(globalThis, hooks);
}
