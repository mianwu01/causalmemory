import { $, FORWARD, METHODS, fmtTok } from "./common.js";

const methodList = new Intl.ListFormat("en", { style: "long", type: "conjunction" });

export function initPromptFit(bars) {
  const stops = $("#fit-stops"), amount = $("#fit-amount"), status = $("#fit-status");
  const rows = Array.from(bars.querySelectorAll("[data-m]"));
  let costs = new Map(), levels = [], allowance = 0;

  function paint(value) {
    allowance = value;
    const index = levels.indexOf(value);
    amount.textContent = fmtTok(value) + " tokens";
    stops.style.setProperty("--filled", index / Math.max(1, levels.length - 1) * 100 + "%");
    stops.querySelectorAll("button").forEach((button, i) => {
      button.setAttribute("aria-pressed", String(i === index));
      button.tabIndex = i === index ? 0 : -1;
      button.classList.toggle("reached", i <= index);
    });
    const fitting = FORWARD.filter(m => costs.get(m) <= value);
    for (const row of rows) {
      const fits = costs.get(row.dataset.m) <= value;
      row.classList.toggle("prompt-fits", fits);
      row.querySelector(".fit-note").textContent = fits ? "Fits this budget. " : "Over this budget. ";
    }
    const upcoming = fitting.length === 0;
    const threshold = upcoming ? levels[1] : value;
    const names = FORWARD.filter(m => costs.get(m) === threshold).map(m => METHODS[m]);
    const verb = names.length === 1 ? " fits" : " fit";
    const detail = methodList.format(names) + verb + (upcoming ? " first at " + fmtTok(threshold) + " tokens." : " at this stop.");
    status.firstElementChild.textContent = fitting.length + " of " + FORWARD.length + " fit";
    status.lastElementChild.textContent = detail;
  }

  stops.addEventListener("click", event => {
    const button = event.target.closest("button");
    if (button) paint(Number(button.value));
  });
  stops.addEventListener("keydown", event => {
    const index = levels.indexOf(allowance);
    const target = {ArrowLeft:index-1, ArrowRight:index+1, Home:0, End:levels.length-1}[event.key];
    if (target === undefined) return;
    event.preventDefault();
    const next = Math.min(levels.length-1, Math.max(0, target));
    paint(levels[next]);
    stops.children[next].focus();
  });
  status.append(document.createElement("strong"), document.createElement("span"));
  return function update(methods) {
    const next = new Map(FORWARD.map(m => [m, methods[m].history_tokens]));
    if (FORWARD.every(m => next.get(m) === costs.get(m))) return;
    costs = next;
    levels = [...new Set([0, ...costs.values()])].sort((a, b) => a-b);
    allowance = levels.filter(value => value <= allowance).at(-1);
    stops.style.setProperty("--steps", levels.length);
    const focused = stops.contains(document.activeElement);
    stops.replaceChildren(...levels.map(value => {
      const button = document.createElement("button");
      button.type = "button"; button.value = value;
      button.textContent = fmtTok(value); button.title = fmtTok(value) + " history tokens";
      button.setAttribute("aria-label", button.title);
      return button;
    }));
    paint(allowance);
    if (focused) stops.children[levels.indexOf(allowance)].focus({preventScroll:true});
  };
}
