const FOODS = ["tacos", "pizza", "sushi", "ramen", "curry"];
const NOTE_NAMES = {
  vote: "Monday’s vote",
  chat: "Tuesday’s note",
  flyer: "Wednesday’s flyer",
  coupon: "Thursday’s coupon",
};
const MEMORY_NAMES = { recent: "most recent", similar: "most similar" };

// The agent orders what the team voted for on Monday. When the vote is missing
// from its memory, it orders the food in the note it was given.
function orderFrom(kept, foods) {
  return kept.includes("vote") ? foods.vote : foods[kept.at(-1)];
}

export function initLunch() {
  const root = document.querySelector(".lunch");
  const caption = document.getElementById("lunch-caption");
  const reset = document.getElementById("lunch-reset");
  const opening = caption.innerHTML;

  // The table header says which notes each memory keeps.
  const memories = Object.fromEntries([...root.querySelectorAll("[data-memory]")]
    .map(head => [head.dataset.memory, head.dataset.keeps.split(" ")]));
  const picks = Object.fromEntries([...root.querySelectorAll("tr[data-note] select")]
    .map(select => [select.closest("tr").dataset.note, select]));
  const defaults = {};
  for (const [note, select] of Object.entries(picks)) {
    defaults[note] = select.value;
    select.replaceChildren(...FOODS.map(food => new Option(food, food, false, food === defaults[note])));
  }

  const foods = () => Object.fromEntries(Object.entries(picks).map(([note, select]) => [note, select.value]));
  const orders = current => Object.fromEntries(Object.entries(memories)
    .map(([memory, kept]) => [memory, orderFrom(kept, current)]));

  function show() {
    const current = foods(), result = orders(current);
    for (const [note, select] of Object.entries(picks)) select.parentElement.dataset.food = current[note];
    for (const [memory, food] of Object.entries(result)) {
      const cell = root.querySelector('[data-order="' + memory + '"]');
      const pill = cell.querySelector(".lunch-food");
      if (pill.dataset.food !== food) {
        pill.dataset.food = pill.textContent = food;
        pill.classList.remove("is-new");
        void pill.offsetWidth;
        pill.classList.add("is-new");
      }
      if (memory === "full") continue;
      const same = food === result.full, verdict = cell.querySelector(".lunch-verdict");
      verdict.dataset.verdict = same ? "same" : "different";
      verdict.firstElementChild.textContent = same ? "✓" : "✗";
      verdict.lastElementChild.textContent = same ? "same" : "different";
    }
    reset.hidden = Object.keys(picks).every(note => current[note] === defaults[note]);
    return result;
  }

  function explain(note, before, after) {
    const sentences = [];
    if (after.full !== before.full) {
      sentences.push("You changed " + NOTE_NAMES[note] + " and the agent’s order changed to " + after.full + ".",
        "The order depends on this note. Causal memory kept it and still gives the same order.");
    } else {
      const followers = Object.keys(MEMORY_NAMES).filter(memory => after[memory] !== before[memory]);
      sentences.push("You changed " + NOTE_NAMES[note] + ". With its full history the agent still orders " + after.full + ".",
        "The order does not depend on this note.",
        followers.length ? "Only the " + MEMORY_NAMES[followers[0]] + " memory changed its order." : "No memory changed its order.");
    }
    const lucky = Object.keys(MEMORY_NAMES).filter(memory => after[memory] === after.full);
    if (lucky.length) {
      const names = lucky.map(memory => MEMORY_NAMES[memory]).join(" and ");
      sentences.push("The " + names + (lucky.length > 1 ? " memories match" : " memory matches")
        + " this time only because " + (lucky.length > 1 ? "their notes happen" : "its note happens") + " to name the same food.");
    }
    return sentences.join(" ");
  }

  let last = show();
  for (const [note, select] of Object.entries(picks)) {
    select.addEventListener("change", () => {
      const before = last;
      last = show();
      caption.textContent = explain(note, before, last);
    });
  }
  reset.addEventListener("click", () => {
    for (const [note, select] of Object.entries(picks)) select.value = defaults[note];
    last = show();
    caption.innerHTML = opening;
    picks.vote.focus({ preventScroll: true });
  });
}
