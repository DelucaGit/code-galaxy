import type { Star, Step } from "../galaxy.js";
import type { CodeView } from "./code-view.js";

export type JourneyCodeFollower = {
  follow(step: Step | null): void;
  close(): void;
};

export function createJourneyCodeFollower(
  bar: HTMLElement,
  before: Element,
  { codeView, starOf, onToggle }: { codeView: CodeView; starOf(id: string): Star | undefined; onToggle(): void },
): JourneyCodeFollower {
  let open = false;
  let current: Step | null = null;
  const button = document.createElement("button");
  button.id = "journey-code";
  button.type = "button";
  button.className = "journey-code";
  button.textContent = "Code";
  button.ariaLabel = "Show the code of each step";
  button.addEventListener("click", () => setOpen(!open));
  bar.insertBefore(button, before);
  showPressed();

  function showPressed(): void {
    button.setAttribute("aria-pressed", String(open));
  }

  function showStep(): void {
    const star = current && starOf(current.returns ? current.to : current.from);
    if (!current || !star) {
      codeView.hide();
      return;
    }
    if (codeView.shownFile() !== star.id) codeView.show(star);
    codeView.highlightLines([{ start: current.line, end: current.line, tone: "uses" }]);
  }

  function setOpen(next: boolean): void {
    if (open === next) return;
    open = next;
    showPressed();
    if (open) showStep();
    else codeView.hide();
    onToggle();
  }

  return {
    follow(step) {
      current = step;
      if (open) showStep();
    },
    close: () => setOpen(false),
  };
}
