import { TIMES, TRACK_NAMES, departure, makeHistory } from "./night-model.js";
import { createTrainFigure, wireStops } from "./train-figure.js";

const byId = id => document.getElementById(id);
const pad = value => String(value).padStart(2, "0");
const wireColors = ["var(--wire-a)", "var(--wire-b)", "var(--wire-c)", "var(--wire-d)"];
const shortNames = { dispatch: "radio call", board: "board update", clearance: "signal" };
const replayUrl = "#read?figure=replay&world=0&day=65&agent=B&source=facilities%3Adraft&dept=facilities&raised=0";
const pairKey = (a, b) => [a, b].sort().join("~");
const trackOrder = { dispatch: 0, board: 1, clearance: 2 };
const byTime = (a, b) => a.index - b.index || trackOrder[a.track] - trackOrder[b.track];

function describe(entry) {
  return TIMES[entry.index] + " " + shortNames[entry.track] + " " + pad(entry.value);
}
function platformLabel(platform) {
  return platform === null ? "no cleared platform" : "platform " + pad(platform);
}

function explainFrame({entry, kind, proposal, platform}) {
  const number = pad(entry.value);
  const route = platform === null ? "Still waiting for clearance." : "Platform " + pad(platform) + " stays cleared.";
  switch (kind) {
    case "propose": return "Dispatch requests platform " + number + ". " + route;
    case "display": return "The board shows " + number + " to passengers. " + route;
    case "confirm": return "Signal " + number + " matches the radio request. Platform " + number + " is now cleared.";
    case "unlinked": return "Signal " + number + " matches the radio request, but this memory doesn't connect them. " + route;
    default: return (proposal ? "Signal " + number + " differs from the requested " + pad(proposal.value) + ". "
      : "Signal " + number + " arrives before any radio request. ") + route;
  }
}

export function initNightTrain() {
  const plot = byId("night-plot");
  const root = plot.closest(".night");
  const input = byId("night-input");
  for (let number = 1; number <= 9; number++) input.add(new Option("Platform " + pad(number), number));
  const omittedOption = new Option("No message", "");
  omittedOption.disabled = true;
  omittedOption.hidden = true;
  input.add(omittedOption);

  let original = makeHistory();
  let baseline = departure(original);
  // mode: "edit" changes one message; "memory" replays a subset of the log.
  // level (memory mode): "keep" forgets messages one by one; "connect" builds
  // the memory from connections, where a signal clears only a connected request.
  let mode = "edit", level = "keep", seed = 37, nextLink = 0;
  let selectedId = null, editValue;
  let forgotten = new Set();
  let links = [], pending = null, tested = false;
  const trials = new Map();
  const entry = id => original.find(record => record.id === id);
  const messages = () => original.filter(item => item.retained);
  const memoryLog = ids => original.map(item => ({ ...item, retained: item.retained && ids.includes(item.id) }));
  const lastTwo = () => messages().sort(byTime).slice(-2).map(item => item.id);
  // A link joins two messages; a link with no `to` keeps one message on its own.
  const keptIds = () => new Set(links.flatMap(link => link.to ? [link.from, link.to] : [link.from]));
  function linkName(link) {
    if (!link.to) return describe(entry(link.from)) + " on its own";
    const [a, b] = [entry(link.from), entry(link.to)].sort((x, y) => x.index - y.index);
    return describe(a) + " + " + describe(b);
  }
  const figure = createTrainFigure(plot, activateNode, removeLink);
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const replayPanel = byId("night-playback");
  let playback = null, stepTimer;

  function feedback(log, result) {
    const outcome = platformLabel(result.platform);
    const same = result.platform === baseline.platform;
    if (mode === "edit") {
      if (editValue === undefined) return null;
      const item = entry(selectedId), omitted = editValue === null;
      const label = TIMES[item.index] + " " + shortNames[item.track];
      const action = omitted ? "Omitting the " + label : "Changing the " + label + " from " + pad(item.value) + " to " + pad(editValue);
      return {
        key: "edit/" + item.id + "/" + editValue,
        finding: action + (same ? " kept the departure the same." : " changed the departure."),
        trial: describe(item) + (omitted ? " omitted" : " changed to " + pad(editValue)) + " → " + outcome
      };
    }

    if (!tested) return null;
    if (level === "keep") {
      const keptItems = log.filter(item => item.retained).sort(byTime), total = messages().length;
      let finding;
      if (!keptItems.length) finding = "With nothing in memory, the train has no clearance to leave.";
      else if (same && keptItems.length === 2) finding = "These 2 messages are all the train needs. The other " + (total - 2) + " can be forgotten.";
      else if (same) finding = "These " + keptItems.length + " messages still send the train to platform " + pad(result.platform) + ". Try forgetting more.";
      else if (result.platform === null) finding = "Nothing in this memory clears a platform before 22:05.";
      else finding = "This memory clears platform " + pad(result.platform) + " instead.";
      let name = keptItems.length ? keptItems.map(describe).join(" + ") : "Empty memory";
      if (keptItems.length === total) name = "Full log";
      else if (keptItems.length * 2 > total) name = "Full log without " + messages().filter(item => forgotten.has(item.id)).sort(byTime).map(describe).join(", ");
      return {
        key: "keep/" + keptItems.map(item => item.id).sort().join("/"),
        finding, solved: same && keptItems.length === 2,
        trial: name + " → " + outcome
      };
    }
    const kept = log.filter(item => item.retained).length;
    const via = "your connection from the " + (result.report ? TIMES[result.report.index] + " radio call to the " + TIMES[result.release.index] + " signal" : "");
    const missed = result.frames.filter(frame => frame.kind === "unlinked").at(-1);
    const missedNote = missed ? " The " + TIMES[missed.entry.index] + " signal matches the " + TIMES[missed.proposal.index] + " radio call, but they aren't connected." : "";
    let finding;
    if (!kept) finding = "With an empty memory, the train has no clearance to leave.";
    else if (result.platform === null) finding = (missed
      ? "No platform is cleared before 22:05." + missedNote
      : "No platform is cleared before 22:05. A signal clears a platform only through a connection to the radio call with the same number.");
    else if (same) finding = "These " + kept + " messages reproduce the original departure: " + via + " clears platform " + pad(result.platform) + ". Try omitting either message from the full log to see whether it mattered there.";
    else finding = "These " + kept + " messages clear platform " + pad(result.platform) + " instead, through " + via + "." + missedNote;
    return {
      key: "connect/" + links.map(link => link.to ? pairKey(link.from, link.to) : link.from).sort().join("/"),
      finding, solved: same && kept === 2,
      trial: (links.length ? links.map(linkName).join(", ") : "Empty memory") + " → " + outcome
    };
  }

  function remember(trial) {
    if (!trials.has(trial.key)) {
      const row = document.createElement("li");
      row.textContent = trial.trial;
      byId("night-trial-list").prepend(row);
      trials.set(trial.key, row);
      byId("night-trial-count").textContent = String(trials.size);
      byId("night-trials").hidden = false;
    }
  }

  function showLinks() {
    const chips = links.map(link => {
      const a = entry(link.from), b = link.to && entry(link.to);
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "wire-chip";
      chip.dataset.wire = link.id;
      if (b) {
        const [start, middle, end] = wireStops(a.track, b.track, link.color);
        chip.style.setProperty("--wire-swatch", "linear-gradient(to right," + start + "," + middle + "," + end + ")");
      } else {
        chip.classList.add("is-single");
        chip.style.setProperty("--wire-swatch", "var(--" + a.track + ")");
      }
      chip.textContent = linkName(link) + " ×";
      chip.setAttribute("aria-label", b
        ? "Remove connection between " + describe(a) + " and " + describe(b)
        : "Remove " + describe(a) + " from the memory");
      chip.title = chip.getAttribute("aria-label");
      return chip;
    });
    byId("night-wires").replaceChildren(...chips);
  }

  function showComparison(result, log) {
    const rows = [
      ["Full log", messages().length, baseline.platform],
      ["Last 2 messages", 2, departure(memoryLog(lastTwo())).platform],
      ["Your memory", log.filter(item => item.retained).length, result.platform],
    ];
    byId("night-compare-rows").replaceChildren(...rows.map(cells => {
      const row = document.createElement("tr");
      for (const [index, value] of cells.entries()) {
        const cell = document.createElement("td");
        cell.textContent = index < 2 ? String(value) : value === null ? "none" : pad(value);
        row.append(cell);
      }
      return row;
    }));
  }

  function render({ announce = "", save = false, instant = false } = {}) {
    const memory = mode === "memory";
    const connecting = memory && level === "connect";
    const keeping = memory && level === "keep";
    const endpoints = keptIds();
    const connected = new Set(links.filter(link => link.to).map(link => pairKey(link.from, link.to)));
    const log = original.map(item => {
      if (connecting) return { ...item, retained: endpoints.has(item.id) };
      if (keeping) return { ...item, retained: item.retained && !forgotten.has(item.id) };
      if (item.id !== selectedId || editValue === undefined) return item;
      return { ...item, value: editValue ?? item.value, retained: editValue !== null };
    });
    const result = departure(log, connecting ? (request, signal) => connected.has(pairKey(request, signal)) : undefined);
    const drawn = connecting ? links.filter(link => link.to).map(link => ({
      ...link,
      routed: tested && result.matches.some(({report, release}) =>
        (report.id === link.from && release.id === link.to) || (report.id === link.to && release.id === link.from))
    })) : [];
    figure.update({
      log, result, links: drawn, pending, selectedId: connecting ? pending : memory ? null : selectedId,
      singles: connecting ? links.filter(link => !link.to).map(link => link.from) : [],
      mode: connecting ? "connect" : keeping ? "keep" : "edit", instant, discovery: true
    });

    root.querySelectorAll("[data-train-mode]").forEach(button => {
      button.setAttribute("aria-pressed", String(button.dataset.trainMode === mode));
    });
    root.querySelectorAll("[data-level]").forEach(button => {
      button.setAttribute("aria-pressed", String(button.dataset.level === level));
    });
    const latestCall = original.filter(item => item.track === "dispatch" && item.retained).at(-1);
    byId("night-question").textContent = "The last radio call said " + pad(latestCall.value) + ". Why did the 22:05 train leave from platform " + pad(baseline.platform) + "?";
    const prompt = byId("night-prompt");
    if (!memory) prompt.textContent = "Pick a message to change its platform number or leave it out. Each try starts with the full log.";
    else if (keeping) prompt.textContent = "Click a message to forget it, and click again to bring it back. Then test the memory. Forget as many as you can while the train still leaves from platform " + pad(baseline.platform) + ".";
    else if (pending) prompt.textContent = "You picked the " + describe(entry(pending)) + ". Pick a second message to connect them, or keep this one on its own.";
    else prompt.textContent = "Pick two messages to connect them, or one to keep on its own. A signal clears a platform only when you connect it to the radio call it answers. Then test the memory using only the messages you kept.";

    byId("night-inspector").hidden = memory || selectedId === null;
    if (!memory && selectedId !== null) {
      const item = entry(selectedId);
      byId("night-stamp").textContent = TIMES[item.index] + " · " + TRACK_NAMES[item.track] + " · logged " + pad(item.value);
      input.value = editValue === null ? "" : String(editValue ?? item.value);
      byId("night-forget").textContent = editValue === null ? "Restore this message" : "Omit this message";
    }
    byId("night-memory").hidden = !memory;
    if (memory) {
      byId("night-count").textContent = log.filter(item => item.retained).length + " of " + messages().length + " messages kept";
      byId("night-all").hidden = byId("night-recent").hidden = !keeping;
      byId("night-test").disabled = connecting && pending !== null;
      byId("night-keep").hidden = !connecting || pending === null;
      byId("night-undo").hidden = !connecting;
      byId("night-undo").disabled = pending === null && links.length === 0;
      if (connecting) showLinks();
      else byId("night-wires").replaceChildren();
    }
    byId("night-reset").disabled = connecting ? !links.length && !pending && !tested
      : keeping ? !forgotten.size && !tested : selectedId === null;

    const trial = feedback(log, result);
    const displayed = trial ? result.platform : baseline.platform;
    byId("night-value-label").textContent = trial ? (displayed === null ? "No clearance" : "Replay platform") : "Original platform";
    byId("night-value").textContent = displayed === null ? "—" : pad(displayed);
    byId("night-feedback").hidden = !trial;
    byId("night-bridge").hidden = !trial;
    const solvedSimple = keeping && Boolean(trial?.solved);
    byId("night-success").hidden = !solvedSimple;
    if (solvedSimple) showComparison(result, log);
    if (trial) {
      byId("night-recorded").textContent = "Original " + platformLabel(baseline.platform);
      byId("night-rerun").textContent = result.platform === null ? "Replay · no cleared platform" : "Replay " + platformLabel(result.platform);
      byId("night-finding").textContent = trial.finding;
      const bridge = byId("night-bridge-link");
      byId("night-bridge-text").textContent = memory
        ? "In the paper, agents quote prices. Researchers replayed decisions with only the records a method selected and checked whether the prices matched."
        : "The paper tests agents’ prices by raising every earlier quote from one source together. You can replay that change for two agents.";
      bridge.href = memory ? "#read" : replayUrl;
      bridge.textContent = memory ? "Compare the agents’ memories" : "Try the agents’ replay";
      if (save) {
        remember(trial);
        announce = byId("night-recorded").textContent + ". " + byId("night-rerun").textContent + ". " + trial.finding;
      }
    }
    if (announce) byId("night-live").textContent = announce;
    return result;
  }

  function clearPlayback() {
    clearTimeout(stepTimer);
    playback = null;
    tested = false;
    replayPanel.hidden = true;
    delete replayPanel.dataset.phase;
    figure.setPlayback(null);
  }

  function showStep(index, autoplay) {
    clearTimeout(stepTimer);
    const {frames} = playback;
    const finished = index === frames.length;
    const frame = frames[finished ? index - 1 : index];
    playback.index = index;
    const wasFinished = tested;
    tested = finished;
    if (finished || wasFinished) render({save:finished});
    figure.setPlayback(frame ?? null, {
      final:finished, animate:!motion.matches && !finished, visited:frames.slice(0,index + 1)
    });
    replayPanel.hidden = false;
    replayPanel.dataset.phase = finished ? "finished" : autoplay ? "playing" : "review";
    const time = finished ? "22:05" : TIMES[frame.entry.index];
    const description = finished
      ? frame?.platform != null
        ? "Departure. The train leaves from platform " + pad(frame.platform) + "."
        : "Departure time. The train has no cleared platform."
      : explainFrame(frame);
    byId("night-step-time").textContent = time;
    byId("night-step-time").dateTime = time;
    byId("night-step-text").textContent = description;
    byId("night-step-position").textContent = (index + 1) + " / " + (frames.length + 1);
    byId("night-step-prev").disabled = index === 0;
    byId("night-step-next").disabled = finished;
    byId("night-live").textContent = time + ". " + description;
    if (!finished) {
      byId("night-value-label").textContent = frame.platform === null ? "Awaiting clearance" : "Cleared so far";
      byId("night-value").textContent = frame.platform === null ? "—" : pad(frame.platform);
      if (autoplay) stepTimer = setTimeout(() => showStep(index + 1, true), 950);
    }
  }

  byId("night-step-prev").onclick = () => showStep(playback.index - 1, false);
  byId("night-step-next").onclick = () => showStep(playback.index + 1, false);
  motion.addEventListener("change", () => {
    if (motion.matches && replayPanel.dataset.phase === "playing") showStep(playback.frames.length, false);
  });

  function activateNode(id) {
    const item = entry(id);
    if (!item || item.value === null) return;
    clearPlayback();
    if (mode === "edit") {
      if (selectedId !== id) editValue = undefined;
      selectedId = id;
      render({ announce: describe(item) + " selected. Change the number or omit the message." });
      input.focus({ preventScroll: true });
      return;
    }
    if (level === "keep") {
      if (forgotten.has(id)) forgotten.delete(id); else forgotten.add(id);
      render({ announce: describe(item) + (forgotten.has(id) ? " forgotten." : " kept.") });
      figure.focusNode(id);
      return;
    }
    if (pending === null) {
      pending = id;
      render({ announce: describe(item) + " selected. Pick a second message." });
    } else if (pending === id) {
      pending = null;
      render({ announce: "Connection cancelled." });
    } else {
      const from = pending;
      pending = null;
      const existing = links.find(link =>
        (link.from === from && link.to === id) || (link.from === id && link.to === from));
      if (existing) {
        render({ announce: "These messages are already connected." });
      } else {
        // A message kept on its own is now part of a connection.
        links = links.filter(link => link.to || (link.from !== from && link.from !== id));
        links.push({ id: "link-" + nextLink, from, to: id, color: wireColors[nextLink % wireColors.length] });
        nextLink++;
        tested = false;
        render({ announce: "Connected " + describe(entry(from)) + " and " + describe(item) + "." });
      }
    }
    figure.focusNode(id);
  }

  function removeLink(id) {
    const removed = links.find(link => link.id === id);
    if (!removed) return;
    clearPlayback();
    links = links.filter(link => link.id !== id);
    pending = null;
    tested = false;
    render({ announce: "Connection removed." });
    figure.focusNode(removed.from);
  }

  root.querySelectorAll("[data-train-mode]").forEach(button => {
    button.addEventListener("click", () => {
      clearPlayback();
      mode = button.dataset.trainMode;
      pending = null;
      render({ announce: button.textContent.trim() + " selected." });
    });
  });
  input.addEventListener("change", () => {
    const number = Number(input.value);
    editValue = number === entry(selectedId).value ? undefined : number;
    render({ save: true, announce: "Original message restored." });
  });
  byId("night-forget").addEventListener("click", () => {
    editValue = editValue === null ? undefined : null;
    render({ save: true, announce: "Original message restored." });
  });
  byId("night-keep").addEventListener("click", () => {
    const id = pending;
    if (id === null) return;
    clearPlayback();
    pending = null;
    if (keptIds().has(id)) {
      render({ announce: "This message is already in the memory." });
    } else {
      links.push({ id: "link-" + nextLink++, from: id, to: null });
      tested = false;
      render({ announce: describe(entry(id)) + " kept on its own." });
    }
    figure.focusNode(id);
  });
  function testMemory() {
    clearPlayback();
    playback = render();
    showStep(motion.matches ? playback.frames.length : 0, !motion.matches);
  }
  byId("night-test").addEventListener("click", testMemory);
  byId("night-all").addEventListener("click", () => {
    forgotten = new Set();
    testMemory();
  });
  byId("night-recent").addEventListener("click", () => {
    const recent = lastTwo();
    forgotten = new Set(messages().map(item => item.id).filter(id => !recent.includes(id)));
    testMemory();
  });
  function setLevel(next) {
    clearPlayback();
    level = next;
    pending = null;
    render({ announce: (next === "keep" ? "Simple" : "With connections") + " selected." });
  }
  root.querySelectorAll("[data-level]").forEach(button => {
    button.addEventListener("click", () => setLevel(button.dataset.level));
  });
  byId("night-level-up").addEventListener("click", () => {
    setLevel("connect");
    root.querySelector('[data-level="connect"]').focus({ preventScroll: true });
  });
  byId("night-wires").addEventListener("click", event => {
    const chip = event.target.closest("[data-wire]");
    if (chip) removeLink(chip.dataset.wire);
  });
  function cancelConnection() {
    const id = pending;
    pending = null;
    render({ announce: "Connection cancelled." });
    figure.focusNode(id);
  }
  byId("night-undo").addEventListener("click", () => {
    if (pending) cancelConnection();
    else if (links.length) removeLink(links.at(-1).id);
  });
  root.addEventListener("keydown", event => {
    if (event.key === "Escape" && pending !== null) {
      event.preventDefault();
      cancelConnection();
    }
  });
  byId("night-reset").addEventListener("click", () => {
    clearPlayback();
    if (mode === "edit") {
      selectedId = null;
      editValue = undefined;
    } else if (level === "keep") {
      forgotten = new Set();
      tested = false;
    } else {
      links = [];
      pending = null;
      tested = false;
    }
    render({ announce: "Trial reset.", instant: true });
    root.querySelector('[data-train-mode][aria-pressed="true"]').focus({ preventScroll: true });
  });
  byId("night-new").addEventListener("click", () => {
    clearPlayback();
    original = makeHistory(++seed);
    baseline = departure(original);
    selectedId = null;
    editValue = undefined;
    forgotten = new Set();
    links = [];
    pending = null;
    tested = false;
    nextLink = 0;
    trials.clear();
    byId("night-trial-list").replaceChildren();
    byId("night-trials").hidden = true;
    byId("night-trials").open = false;
    byId("night-trial-count").textContent = "0";
    render({ announce: "New history. The 22:05 train left from " + platformLabel(baseline.platform) + ".", instant: true });
  });

  render({ instant: true });
}
