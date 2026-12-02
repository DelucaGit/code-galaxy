import type { Behaviour } from "../galaxy.js";

export type OpenedStar = { star: string; foldedCalls: string[] };

export type JourneyOpenedStar = {
  open(star: string, foldedCalls: string[]): void;
  close(): void;
  opened(): OpenedStar | null;
};

export function foldedCallsOfVisit(behaviour: Behaviour, star: string, current: number): string[] {
  const visits = [
    { star: behaviour.star, foldedCalls: behaviour.foldedCalls, stepIndex: -1 },
    ...behaviour.journey.flatMap((step, stepIndex) => (step.returns ? [] : [{ star: step.to, foldedCalls: step.foldedCalls, stepIndex }])),
  ];
  const visitsToStar = visits.filter((visit) => visit.star === star);
  const latestReached = visitsToStar.filter((visit) => visit.stepIndex <= current).at(-1);
  return (latestReached ?? visitsToStar[0])?.foldedCalls ?? [];
}

export function createJourneyOpenedStar(container: HTMLElement): JourneyOpenedStar {
  const panel = document.createElement("section");
  panel.id = "journey-star";
  panel.ariaLabel = "Opened star";
  panel.hidden = true;
  const name = document.createElement("div");
  name.className = "journey-star-name";
  const calls = document.createElement("ol");
  calls.className = "journey-star-calls";
  const nothingInside = document.createElement("div");
  nothingInside.className = "journey-star-empty";
  nothingInside.textContent = "No calls inside this star";
  panel.append(name, calls, nothingInside);
  container.append(panel);
  let opened: OpenedStar | null = null;

  return {
    open: (star, foldedCalls) => {
      opened = { star, foldedCalls: [...foldedCalls] };
      name.textContent = star;
      calls.replaceChildren(
        ...foldedCalls.map((call) => {
          const item = document.createElement("li");
          item.className = "journey-star-call";
          item.textContent = call;
          return item;
        }),
      );
      calls.hidden = foldedCalls.length === 0;
      nothingInside.hidden = foldedCalls.length > 0;
      panel.hidden = false;
    },
    close: () => {
      opened = null;
      panel.hidden = true;
    },
    opened: () => opened && { star: opened.star, foldedCalls: [...opened.foldedCalls] },
  };
}
