import type { Star } from "../galaxy.js";
import { highlightedLines } from "./highlight.js";
import type { Direction, TonedLineRange } from "./solar-system.js";
import { STAR_KIND_STYLE } from "./star-kind-style.js";

export type CodeView = {
  /** Shows the star's header and fetches its source from the server's /source route. */
  show(star: Star): void;
  hide(): void;
  /**
   * Lights up these lines (1-based, inclusive), each range in its own tone (its connection's direction: gold for
   * "uses", blue for "used-by"), and scrolls the first lit line into view; an empty list clears it.
   * A line in ranges of both tones takes the first one's. Lines asked for before the code has loaded are lit up once it has.
   */
  highlightLines(ranges: TonedLineRange[]): void;
  /** The lines currently lit up, in order, with their tone. */
  highlightedLines(): Array<{ line: number; tone: Direction }>;
  shownFile(): string | null;
};

/**
 * The code view (`#code-view`, beside the galaxy): a slim "path · kind" header with the close button, and the selected star's
 * whole file, read-only, one element per line with its line number and syntax highlighting.
 * Everything is written with textContent, so code and file names are never interpreted as HTML.
 */
export function createCodeView(element: HTMLElement, handlers: { onClose: () => void }): CodeView {
  const title = el("span", "code-title");
  const close = el("button", "x", "×");
  close.type = "button";
  close.setAttribute("aria-label", "Close");
  close.addEventListener("click", handlers.onClose);
  const body = el("div", "code-body");
  element.append(el("header", "code-header", title, close), body);

  let lines: HTMLElement[] = [];
  let highlight: TonedLineRange[] = [];
  /** Counts the stars shown, so a late answer for an earlier star is ignored. */
  let shown = 0;
  let shownFile: string | null = null;

  const applyHighlight = () => {
    const lit = new Map<number, Direction>();
    for (const range of highlight) {
      for (let line = range.start; line <= range.end; line++) if (!lit.has(line)) lit.set(line, range.tone);
    }
    lines.forEach((line, index) => {
      const tone = lit.get(index + 1);
      line.classList.toggle("is-highlighted", tone !== undefined);
      if (tone) line.dataset.tone = tone;
      else delete line.dataset.tone;
    });
    const first = lit.size ? lines[Math.min(...lit.keys()) - 1] : undefined;
    if (first) body.scrollTop = Math.max(0, first.offsetTop - body.clientHeight / 3);
  };

  const showMessage = (text: string) => {
    lines = [];
    body.replaceChildren(el("div", "code-message", text));
  };

  const showCode = (text: string, path: string) => {
    lines = highlightedLines(text, path).map((pieces, index) => {
      const code = el("span", "line-text");
      for (const piece of pieces) code.append(piece.classes.length ? el("span", piece.classes.join(" "), piece.text) : piece.text);
      return el("div", "code-line", el("span", "line-number", String(index + 1)), code);
    });
    body.replaceChildren(el("div", "code", ...lines));
    body.scrollTop = 0;
    applyHighlight();
  };

  return {
    show(star) {
      const current = ++shown;
      shownFile = star.id;
      title.textContent = `${star.id} · ${STAR_KIND_STYLE[star.kind].label}`;
      title.title = star.id;
      highlight = [];
      showMessage("Loading the code…");
      element.hidden = false;
      fetch(`source?star=${encodeURIComponent(star.id)}`)
        .then(async (response) => {
          if (!response.ok) throw new Error(String(response.status));
          const text = await response.text();
          if (current === shown) showCode(text, star.id);
        })
        .catch(() => {
          if (current === shown) showMessage("Could not load the code of this file.");
        });
    },
    hide() {
      shown++;
      shownFile = null;
      element.hidden = true;
    },
    highlightLines(ranges) {
      highlight = ranges;
      applyHighlight();
    },
    shownFile: () => shownFile,
    highlightedLines() {
      return lines.flatMap((line, index) =>
        line.classList.contains("is-highlighted") ? [{ line: index + 1, tone: line.dataset.tone as Direction }] : [],
      );
    },
  };
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, ...children: Array<string | Node>): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.append(...children);
  return element;
}
