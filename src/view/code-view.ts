import type { LineRange, Star } from "../galaxy.js";
import { highlightedLines } from "./highlight.js";
import type { Direction } from "./solar-system.js";
import { STAR_KIND_STYLE } from "./star-kind-style.js";

export type CodeView = {
  /** Shows the star's header and fetches its source from the server's /source route. */
  show(star: Star): void;
  hide(): void;
  /**
   * Lights up these lines (1-based, inclusive) and scrolls the first range into view; an empty list clears it.
   * The tone is their connection's direction: gold for "uses", blue for "used-by".
   * Lines asked for before the code has loaded are lit up once it has.
   */
  highlightLines(ranges: LineRange[], tone?: Direction): void;
  /** The line numbers currently lit up, in order. */
  highlightedLines(): number[];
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
  let highlight: { ranges: LineRange[]; tone: Direction } = { ranges: [], tone: "uses" };
  /** Counts the stars shown, so a late answer for an earlier star is ignored. */
  let shown = 0;

  const applyHighlight = () => {
    const lit = new Set<number>();
    for (const range of highlight.ranges) for (let line = range.start; line <= range.end; line++) lit.add(line);
    lines.forEach((line, index) => line.classList.toggle("is-highlighted", lit.has(index + 1)));
    body.dataset.tone = highlight.tone;
    const first = highlight.ranges.length ? lines[Math.min(...highlight.ranges.map((range) => range.start)) - 1] : undefined;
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
      title.textContent = `${star.id} · ${STAR_KIND_STYLE[star.kind].label}`;
      title.title = star.id;
      highlight = { ranges: [], tone: "uses" };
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
      element.hidden = true;
    },
    highlightLines(ranges, tone = "uses") {
      highlight = { ranges, tone };
      applyHighlight();
    },
    highlightedLines() {
      return lines.flatMap((line, index) => (line.classList.contains("is-highlighted") ? [index + 1] : []));
    },
  };
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, ...children: Array<string | Node>): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.append(...children);
  return element;
}
