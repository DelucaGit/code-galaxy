export type JourneyStepControls = {
  show(position: { number: number; total: number; hasPrevious: boolean; hasNext: boolean }): void;
  showNoSteps(): void;
};

export function createJourneyStepControls(
  bar: HTMLElement,
  before: Element,
  actions: { previous(): void; next(): void },
): JourneyStepControls {
  const previous = stepButton("journey-previous", "Previous step", "←", actions.previous);
  const counter = document.createElement("span");
  counter.className = "journey-counter";
  const next = stepButton("journey-next", "Next step", "→", actions.next);
  bar.insertBefore(previous, before);
  bar.insertBefore(counter, before);
  bar.insertBefore(next, before);

  return {
    show: ({ number, total, hasPrevious, hasNext }) => {
      counter.textContent = `Step ${number} of ${total}`;
      previous.disabled = !hasPrevious;
      next.disabled = !hasNext;
    },
    showNoSteps: () => {
      counter.textContent = "No steps";
      previous.disabled = true;
      next.disabled = true;
    },
  };
}

function stepButton(id: string, label: string, arrow: string, onClick: () => void): HTMLButtonElement {
  const button = document.createElement("button");
  button.id = id;
  button.type = "button";
  button.ariaLabel = label;
  button.textContent = arrow;
  button.addEventListener("click", onClick);
  return button;
}
