import { callsIntoAnotherStar, type Behaviour } from "../galaxy.js";

export function createBehaviourList(element: HTMLElement, behaviours: Behaviour[], onPick: (behaviour: Behaviour) => void): void {
  element.hidden = behaviours.length === 0;
  const heading = document.createElement("h2");
  heading.textContent = "Behaviours";
  const list = document.createElement("ul");
  list.className = "behaviour-list";
  for (const behaviour of behaviours) list.append(behaviourItem(behaviour, onPick));
  element.append(heading, list);
}

function behaviourItem(behaviour: Behaviour, onPick: (behaviour: Behaviour) => void): HTMLLIElement {
  const item = document.createElement("li");
  item.className = "behaviour";
  item.dataset.star = behaviour.star;
  const title = document.createElement("span");
  title.className = "behaviour-title";
  const name = document.createElement("span");
  name.className = "behaviour-name";
  name.textContent = behaviour.name;
  const steps = document.createElement("span");
  steps.className = "behaviour-steps";
  steps.textContent = stepCount(callsIntoAnotherStar(behaviour.journey));
  title.append(name, steps);
  const tests = document.createElement("span");
  tests.className = "behaviour-tests";
  tests.textContent = behaviour.tests.map((test) => `"${test}"`).join(", ");
  const pick = document.createElement("button");
  pick.type = "button";
  pick.className = "behaviour-pick";
  pick.append(title, tests);
  pick.addEventListener("click", () => onPick(behaviour));
  item.append(pick);
  return item;
}

function stepCount(steps: number): string {
  return steps === 1 ? "1 step" : `${steps} steps`;
}

export function listedBehaviours(element: HTMLElement): Array<{ name: string; steps: string; tests: string }> {
  if (element.hidden) return [];
  return [...element.querySelectorAll(".behaviour")].map((item) => ({
    name: item.querySelector(".behaviour-name")?.textContent ?? "",
    steps: item.querySelector(".behaviour-steps")?.textContent ?? "",
    tests: item.querySelector(".behaviour-tests")?.textContent ?? "",
  }));
}

const GAP_ABOVE_LEGEND = 24;

export function keepClearOfLegend(side: HTMLElement, legend: HTMLElement): void {
  const fit = () => {
    side.style.bottom = `${legend.offsetHeight + GAP_ABOVE_LEGEND}px`;
  };
  fit();
  new ResizeObserver(fit).observe(legend);
}
