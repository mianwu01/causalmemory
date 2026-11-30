import { RNG } from "./sim.js";
import { createTrainFigure, wireStops } from "./train-figure.js";

const TRACKS = ["dispatch", "board", "clearance"];
const NAMES = { dispatch: "Dispatch radio", board: "Station board", clearance: "Clearance" };
const TIMES = ["21:04", "21:09", "21:18", "21:22", "21:36", "21:40", "21:51", "22:03"];
const PAD = value => String(value).padStart(2, "0");
const initial = {
  dispatch: [2, 3, null, 5, 6, null, 4, 3],
  board: [2, null, 3, 5, 6, 6, null, 8],
  clearance: [null, 1, null, 0, null, 1, null, 0]
};
const key = (track, index) => track + "-" + index;

function makeLog(entries) {
  return TRACKS.flatMap(track => entries[track].map((value, index) => ({
    track, index, value, retained: value !== null, id: key(track, index)
  })));
}

function generateLog(seed) {
  const rng = new RNG(seed);
  let platform = rng.int(1, 9);
  const entries = { dispatch: [], board: [], clearance: [] };
  for (let i = 0; i < TIMES.length; i++) {
    if (rng.u() < .65) platform = rng.int(1, 9);
    entries.dispatch.push(i === 0 || rng.u() < .72 ? platform : null);
    entries.board.push(i === 0 || rng.u() < .76 ? (rng.u() < .73 ? platform : rng.int(1,9)) : null);
    entries.clearance.push(i === 2 ? 1 : rng.u() < .54 ? Number(rng.u() < .38) : null);
  }
  return makeLog(entries);
}

// Removing a message makes it unavailable to the rule, just as it would be in an empty slot.
export function readPlatform(log, source) {
  const retained = log.filter(e => e.retained && e.value !== null);
  const release = retained.filter(e => e.track === "clearance" && e.value === 1).at(-1);
  const report = release && retained.filter(e => e.track === source && e.index <= release.index).at(-1);
  return { release, report, platform: report?.value ?? null };
}

const $ = id => document.getElementById(id);
const WIRE_COLORS = ["var(--wire-a)", "var(--wire-b)", "var(--wire-c)", "var(--wire-d)"];
const shortLabel = e => e.track === "clearance"
  ? (e.value === 1 ? "Release" : "Check")
  : (e.track === "dispatch" ? "Radio " : "Board ") + PAD(e.value);

// Only a retained platform report available by the time of an actual release can set a departure.
function routeFromPair(a, b, retainedOnly = true) {
  const release = a.track === "clearance" ? a : b;
  const report = release === a ? b : a;
  if (release.track !== "clearance" || release.value !== 1 || report.track === "clearance" ||
      report.value === null || (retainedOnly && (!release.retained || !report.retained)) || report.index > release.index) return null;
  return { release, report, platform: report.value };
}

export function initNightTrain() {
  let log = makeLog(initial), original = makeLog(initial);
  let source = "dispatch", mode = "connect", selectedId = key("dispatch",4);
  let pending = null, seed = 37, nextLink = 0, activeId = null, savedMemory = null;
  let links = [], resumeConnect = false, announcementAtArrival = "";
  const get = id => log.find(e => e.id === id);
  const selected = () => get(selectedId);
  const plot = $("night-plot");
  const figure = createTrainFigure(plot, activateNode, removeLink, presentDecision);
  const output = $("night-value");
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  motion.addEventListener("change", () => {
    if (motion.matches) output.getAnimations().forEach(animation => animation.cancel());
  });
  const plotName = id => {
    const item = get(id);
    return TIMES[item.index] + " " + shortLabel(item);
  };

  function decision() {
    const active = links.find(link => link.id === activeId);
    const manual = active && routeFromPair(get(active.from), get(active.to));
    return manual ? { ...manual, linkId:active.id } : readPlatform(log,source);
  }

  function editor() {
    const record = selected(), exists = record.value !== null;
    $("night-stamp").textContent = TIMES[record.index] + " · " + NAMES[record.track];
    const box = $("night-edit");
    const kind = exists ? (record.track === "clearance" ? "signal" : "platform") : "add";
    if (box.dataset.kind !== kind) {
      box.dataset.kind = kind;
      if (kind === "add") box.innerHTML = '<button type="button" data-add>Add message</button>';
      else {
        const options = kind === "signal" ? [[0,"Check"],[1,"Release"]]
          : Array.from({length:9},(_,i)=>[i+1,"Platform "+PAD(i+1)]);
        const input = document.createElement("select");
        input.id = "night-input";
        input.setAttribute("aria-label",kind === "signal" ? "Clearance signal" : "Platform in this message");
        for (const [value, text] of options) input.add(new Option(text,value));
        box.replaceChildren(input);
      }
    }
    if (exists) $("night-input").value = record.value;
    $("night-forget").hidden = !exists;
    $("night-forget").textContent = record.retained ? "Forget" : "Restore";
  }

  function showLinks() {
    const host = $("night-wires");
    const existing = new Map(Array.from(host.children,b=>[b.dataset.wire,b]));
    for (const link of links) {
      let chip = existing.get(link.id);
      if (chip) existing.delete(link.id);
      else {
        chip = document.createElement("button");
        chip.type = "button";
        chip.className = "wire-chip";
        chip.dataset.wire = link.id;
        const [start,middle,end] = wireStops(get(link.from).track,get(link.to).track,link.color);
        chip.style.setProperty("--wire-swatch","linear-gradient(to right,"+start+" 5%,"+middle+" 50%,"+end+" 95%)");
        host.append(chip);
      }
      const routed = link.routed && routeFromPair(get(link.from), get(link.to), false);
      const separator = routed ? " → " : " · ";
      const desc = plotName(link.from) + separator + plotName(link.to);
      const retained = get(link.from).retained && get(link.to).retained;
      chip.textContent = shortLabel(get(link.from)) + separator + shortLabel(get(link.to)) + " ×";
      chip.classList.toggle("is-muted",!retained);
      const action = routed ? "Remove route from " + plotName(link.from) + " to " + plotName(link.to)
        : "Remove comparison between " + plotName(link.from) + " and " + plotName(link.to);
      chip.setAttribute("aria-label", action);
      chip.title = desc + (routed ? " · Remove route" : " · Remove comparison");
    }
    for (const chip of existing.values()) chip.remove();
    host.hidden = !links.length;
  }

  function announceDecision(next) {
    if (!announcementAtArrival) return;
    $("night-live").textContent = announcementAtArrival + " Platform " + next + ".";
    announcementAtArrival = "";
  }

  function presentDecision(result, color, animate) {
    const next = result.platform === null ? "—" : PAD(result.platform);
    output.style.color = color;
    if (output.textContent !== next) {
      output.getAnimations().forEach(animation => animation.cancel());
      output.textContent = next;
      if (animate && !motion.matches)
        output.animate([{opacity:.2,transform:"translateY(.2em)"},{opacity:1,transform:"translateY(0)"}],{duration:230,easing:"ease-out"});
    }
    $("night-decision").setAttribute("aria-label","Platform "+next+". Open routing rule");
    announceDecision(next);
  }

  function render(announcement, instant = false) {
    const result = decision();
    const activeLinks = links.filter(link => get(link.from).retained && get(link.to).retained)
      .map(link => ({ ...link, routed: Boolean(link.routed && routeFromPair(get(link.from), get(link.to))) }));
    if (announcement) announcementAtArrival = announcement;
    const inFlight = figure.update({log,result,source,links:activeLinks,pending,selectedId,mode,instant});
    $("night-auto").hidden = !result.linkId;
    const summary = $("night-manual-summary");
    summary.hidden = !result.linkId;
    if (result.linkId) summary.textContent = plotName(result.report.id) + " → " + plotName(result.release.id);
    $("night-source").value = source;
    $("night-source").closest("label").hidden = Boolean(result.linkId);
    $("night-inspector").hidden = mode !== "edit";
    if (mode === "edit") editor();
    document.querySelectorAll("[data-train-mode]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.trainMode===mode)));
    const hint = $("night-prompt");
    if (resumeConnect) hint.textContent = pending ? plotName(pending) + " · add or restore this message" : "Add or restore this message to start a connection.";
    else if (mode === "edit") hint.textContent = "Choose a message to edit.";
    else if (pending) hint.textContent = plotName(pending) + " · choose a second message";
    else hint.textContent = "Connect two messages. Link a platform to a release to reroute the train.";
    $("night-undo").disabled = !links.length && !pending;
    $("night-trim").disabled = !savedMemory && !result.report;
    $("night-trim").textContent = savedMemory ? "Restore memory" : "Keep deciding pair";
    const dirty = links.length || savedMemory || source !== "dispatch" ||
      log.some((row,i)=>row.value!==original[i].value||row.retained!==original[i].retained);
    $("night-reset").hidden = !dirty;
    showLinks();
    if (inFlight && announcement) $("night-live").textContent = announcement;
    else if (!inFlight) announceDecision(output.textContent);
  }

  function removeLink(id) {
    const link = links.find(w=>w.id===id);
    if (!link) return;
    links = links.filter(w=>w.id!==id);
    if (activeId === id) {
      const previous = links.slice().reverse().find(w=>w.routed && routeFromPair(get(w.from),get(w.to)));
      activeId = previous?.id ?? null;
    }
    pending = null;
    render("Connection removed.");
  }

  function activateNode(id) {
    const item = get(id);
    selectedId = id;
    if (mode === "connect" && !item.retained) {
      resumeConnect = true; mode = "edit";
      render(TIMES[item.index]+" "+NAMES[item.track]+".");
    } else if (mode === "edit") {
      resumeConnect = false; pending = null;
      render(TIMES[item.index]+" "+NAMES[item.track]+".");
    } else if (pending === null) {
      pending = id;
      render(plotName(id)+" selected. Choose a second message.");
    } else if (pending === id) {
      pending = null;
      render("First endpoint cleared.");
    } else {
      const first = pending;
      pending = null;
      const same = links.find(w=>(w.from===first&&w.to===id)||(w.from===id&&w.to===first));
      if (same) {
        removeLink(same.id);
      } else {
        const pair = routeFromPair(get(first),item);
        const link = { id:"link-"+nextLink, from:pair?.report.id ?? first, to:pair?.release.id ?? id,
          color:WIRE_COLORS[nextLink%WIRE_COLORS.length], routed:Boolean(pair) };
        nextLink++;
        links.push(link);
        if (pair) activeId = link.id;
        render(pair ? "New route to departure." : "Comparison pinned.");
      }
    }
    figure.focusNode(id);
  }

  function restoreMemory() {
    if (!savedMemory) return;
    log.forEach((record,i)=>{record.retained=savedMemory[i];});
    savedMemory = null;
  }
  function resetTrace() {
    log = original.map(record=>({...record}));
    links = []; nextLink = 0; pending = null; activeId = null; savedMemory = null; resumeConnect = false; source = "dispatch";
    selectedId = readPlatform(log,source).report.id;
  }
  document.querySelectorAll("[data-train-mode]").forEach(b=>b.onclick=()=>{
    mode = b.dataset.trainMode; pending = null; resumeConnect = false; render();
  });
  plot.closest(".night").addEventListener("keydown",e=>{
    if (e.key === "Escape" && pending) {
      e.preventDefault(); pending=null;
      if (resumeConnect) { resumeConnect=false; mode="connect"; }
      render("Connection cancelled.");
    }
  });
  $("night-edit").onchange=e=>{
    const record=selected();
    record.value=Number(e.target.value);
    render("Message changed.");
  };
  $("night-edit").onclick=e=>{
    if (!e.target.closest("[data-add]")) return;
    const record=selected(); savedMemory=null; record.value=1; record.retained=true;
    if (resumeConnect) { resumeConnect=false; mode="connect"; activateNode(record.id); return; }
    render("Message added."); $("night-input").focus();
  };
  $("night-forget").onclick=()=>{
    const record=selected(); savedMemory=null; record.retained=!record.retained;
    if (resumeConnect && record.retained) { resumeConnect=false; mode="connect"; activateNode(record.id); return; }
    render(record.retained?"Message restored.":"Message forgotten.");
  };
  $("night-wires").onclick=e=>{
    const chip=e.target.closest("[data-wire]");
    if (chip) { removeLink(chip.dataset.wire); figure.focusNode(selectedId); }
  };
  $("night-undo").onclick=()=>{
    if (pending) {
      pending=null;
      if (resumeConnect) { resumeConnect=false; mode="connect"; }
      render("First endpoint cleared.");
    }
    else if (links.length) removeLink(links.at(-1).id);
  };
  $("night-trim").onclick=()=>{
    if (savedMemory) restoreMemory();
    else {
      const r=decision();
      savedMemory=log.map(e=>e.retained);
      log.forEach(e=>{e.retained=e===r.release || e===r.report;});
    }
    pending=null; render(savedMemory?"Deciding pair retained.":"Memory restored.");
  };
  $("night-source").onchange=e=>{
    restoreMemory(); source=e.target.value; activeId=null; pending=null; render("Routing policy changed.");
  };
  $("night-auto").onclick=()=>{
    restoreMemory(); activeId=null; pending=null; render("Automatic route restored.");
  };
  $("night-decision").onclick=()=>{
    const rule=$("night-rule"); rule.hidden=!rule.hidden;
    $("night-decision").setAttribute("aria-expanded",String(!rule.hidden));
  };
  $("night-new").onclick=()=>{
    original=generateLog(++seed);resetTrace();render("New history.", true);
  };
  $("night-reset").onclick=()=>{ resetTrace();render("Edits reset.", true); };
  render();
}
