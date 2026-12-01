import type { Behaviour } from "../galaxy.js";

export function createBehaviourList(element: HTMLElement, behaviours: Behaviour[]): void {
  element.hidden = behaviours.length === 0;
  const heading = document.createElement("h2");
  heading.textContent = "Behaviours";
  const list = document.createElement("ul");
  list.className = "behaviour-list";
  for (const behaviour of behaviours) list.append(behaviourItem(behaviour));
  element.append(heading, list);
}

function behaviourItem(behaviour: Behaviour): HTMLLIElement {
  const item = document.createElement("li");
  item.className = "behaviour";
  item.dataset.star = behaviour.star;
  const name = document.createElement("span");
  name.className = "behaviour-name";
  name.textContent = behaviour.name;
  const tests = document.createElement("span");
  tests.className = "behaviour-tests";
  tests.textContent = behaviour.tests.map((test) => `"${test}"`).join(", ");
  item.append(name, tests);
  return item;
}

export function listedBehaviours(element: HTMLElement): Array<{ name: string; tests: string }> {
  if (element.hidden) return [];
  return [...element.querySelectorAll(".behaviour")].map((item) => ({
    name: item.querySelector(".behaviour-name")?.textContent ?? "",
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
