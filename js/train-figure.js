import { TIMES, TRACK_NAMES } from "./night-model.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const lanes = Object.keys(TRACK_NAMES);
const padPlatform = value => String(value).padStart(2, "0");
let figureCount = 0;

// The two ends identify the connected tracks; the center distinguishes overlapping connections.
const trackAccents = { dispatch: "var(--wire-a)", board: "var(--wire-b)", clearance: "var(--wire-c)" };
export function wireStops(from, to, accent) {
  const contrast = from === "board" || to === "board" ? "var(--wire-a)" : "var(--wire-b)";
  const middle = !accent || (from === to && accent === trackAccents[from]) ? contrast : accent;
  return ["var(--" + from + ")", middle, "var(--" + to + ")"];
}

function element(tag, attributes = {}, content) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  if (content !== undefined) node.textContent = content;
  return node;
}

function path(className) {
  return element("path", { class: className, fill: "none" });
}

function move(group, x, y) {
  group.style.transform = "translate(" + x + "px," + y + "px)";
}

function curveThrough(points, offset = 0) {
  let d = "M " + points[0].x + " " + (points[0].y + offset);
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], dx = (b.x - a.x) * .51;
    d += " C " + (a.x + dx) + " " + (a.y + offset) + " " + (b.x - dx) + " " + (b.y + offset) + " " + b.x + " " + (b.y + offset);
  }
  return d;
}

// Turn inside the inter-row space. A crossing through the middle row must
// stay between two time columns for the entire height of its message chips.
function connection(a, b, layout, variant) {
  const { baselines, spacing, left, compact } = layout;
  const fromRow = lanes.indexOf(a.entry.track), toRow = lanes.indexOf(b.entry.track);
  const fromY = baselines[fromRow], toY = baselines[toRow];
  const dx = b.x - a.x, direction = Math.sign(toRow - fromRow);
  const start = "M " + a.x + " " + a.y;
  const stagger = (variant - 2.5) * 1.3;
  if (Math.abs(toRow - fromRow) === 2) {
    const middle = (a.entry.index + b.entry.index) / 2;
    const halfColumn = Number.isInteger(middle) ? middle + (variant % 2 ? .5 : -.5) : middle;
    const freeSpace = Math.max(0, (spacing - (compact ? 28 : 34)) / 2 - 5);
    const offset = (variant - 2.5) / 2.5 * Math.min(7, freeSpace);
    const gutter = left + Math.max(.5, Math.min(TIMES.length - 1.5, halfColumn)) * spacing + offset;
    const early = (fromY + baselines[1]) / 2 + stagger;
    const late = (toY + baselines[1]) / 2 + stagger;
    const enter = baselines[1] - direction * 26, leave = baselines[1] + direction * 26;
    return start + " C " + a.x + " " + early + " " + gutter + " " + early + " " + gutter + " " + enter +
      " V " + leave + " C " + gutter + " " + late + " " + b.x + " " + late + " " + b.x + " " + b.y;
  }
  const side = fromRow === 2 ? -1 : fromRow === 0 ? 1 : (variant % 2 ? -1 : 1);
  const band = direction ? (fromY + toY) / 2 + stagger : fromY + side * (34 + stagger);
  if (!dx) {
    const bend = (a.entry.index === TIMES.length - 1 ? -1 : 1) * spacing * (.1 + variant * .018);
    return start + " C " + (a.x + bend) + " " + band + " " + (b.x + bend) + " " + band + " " + b.x + " " + b.y;
  }
  const turn = Math.sign(dx) * Math.min(Math.abs(dx) * .45, spacing * .74);
  return start + " C " + a.x + " " + band + " " + (a.x + turn * .5) + " " + band + " " + (a.x + turn) + " " + band +
    " H " + (b.x - turn) + " C " + (b.x - turn * .5) + " " + band + " " + b.x + " " + band + " " + b.x + " " + b.y;
}

function linkVariant(id) {
  let hash = 0;
  for (const character of String(id)) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  return hash % 6;
}

function outline(width, height, kind) {
  const x = width / 2, y = height / 2, c = kind === "clearance" ? 6 : 2.5;
  return "M " + (-x + c) + " " + (-y) + " H " + (x - c) + " L " + x + " " + (-y + c) + " V " + (y - c) + " L " + (x - c) + " " + y + " H " + (-x + c) + " L " + (-x) + " " + (y - c) + " V " + (-y + c) + " Z";
}

function describe(entry) {
  return TRACK_NAMES[entry.track] + ", " + TIMES[entry.index] + ", platform " + padPlatform(entry.value);
}

const actionVerbs = { propose: "Proposed", display: "Displayed", confirm: "Cleared", mismatch: "Unmatched", unlinked: "Not connected" };
const actionLabel = frame => actionVerbs[frame.kind] + " " + padPlatform(frame.entry.value);

// Reserve label space for the whole retained log so new events never shift earlier captions.
function planAnnotations(log, left, spacing, width, compact) {
  const labels = new Map(), tierCounts = [];
  for (const track of lanes) {
    const entries = log.filter(entry => entry.track === track && entry.retained && entry.value != null);
    const halfWidth = (track === "clearance" ? 44 : 39) - (compact ? 3 : 0);
    const ends = [];
    for (const entry of entries.sort((a, b) => a.index - b.index)) {
      const x = Math.max(halfWidth + 2, Math.min(width - halfWidth - 2, left + spacing * entry.index));
      let tier = ends.findIndex(end => end + 4 <= x - halfWidth);
      if (tier === -1) tier = ends.length;
      ends[tier] = x + halfWidth;
      labels.set(entry.id, { x, tier });
    }
    tierCounts.push(ends.length);
  }
  return { labels, tierCounts };
}

const symbols = {
  dispatch: "M 1 12 C 1 7 4 4 8 3 M 5 12 C 5 9 6 8 9 7 M 9 12 L 10 11 M 13 3 H 17 M 13 7 H 17",
  board: "M 1 2 H 17 V 13 H 1 Z M 4 6 H 8 M 11 6 H 14 M 4 9 H 8 M 11 9 H 14",
  clearance: "M 2 8 H 8 L 14 2 M 8 8 L 14 14 M 15 2 H 17 M 15 14 H 17"
};

export function createTrainFigure(svg, onNode, onRemove, onArrival = () => {}) {
  const prefix = "train-plot-" + (++figureCount);
  const description = element("desc", { id: prefix + "-description" },
    "Each number is the platform named in a message. Use arrow keys to move between messages. Press Enter or Space to select one.");
  const describedBy = [svg.getAttribute("aria-describedby"), description.id].filter(Boolean);
  svg.setAttribute("aria-describedby", describedBy.join(" "));
  svg.classList.add("train-figure");
  const defs = element("defs");
  const guides = element("g", { class: "train-guides", "aria-hidden": "true" });
  const rows = element("g", { class: "train-rows", "aria-hidden": "true" });
  const wires = element("g", { class: "train-connections" });
  const traces = element("g", { class: "tf-playback-traces", "aria-hidden": "true" });
  const captions = element("g", { class: "train-captions", "aria-hidden": "true" });
  const nodes = element("g", { class: "train-nodes" });
  const annotations = element("g", { class: "tf-replay-labels", "aria-hidden": "true" });
  svg.replaceChildren(description, defs, guides, rows, wires, traces, captions, nodes, annotations);

  const axis = path("tf-time-axis");
  const timeHeading = element("text", { class: "tf-axis-label" }, "Message time");
  guides.append(axis, timeHeading);
  const ticks = TIMES.map(time => {
    const rule = path("tf-grid");
    const label = element("text", { class: "tf-time", "text-anchor": "middle" }, time);
    guides.append(rule, label);
    return { rule, label };
  });
  const offsets = [-4, -1.7, 1.7, 4];
  const channels = new Map();
  for (const track of lanes) {
    const group = element("g", { class: "tf-channel", "data-track": track });
    const rail = path("tf-ribbon"), threads = offsets.map(() => path("tf-thread"));
    group.append(rail, ...threads);
    rows.append(group);
    const label = element("g", { class: "tf-channel-label", "data-track": track });
    const glyph = element("path", { class: "tf-source-icon", d: symbols[track] });
    const heading = element("text", { class: "tf-source-name" }, TRACK_NAMES[track]);
    label.append(glyph, heading);
    captions.append(label);
    channels.set(track, { rail, threads, label, glyph, heading });
  }

  const nodeElements = new Map(), edgeElements = new Map();
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  let state, lastWidth = 0, rovingId = null, gradientCount = 0;
  let playback = null, cursor = null, trace = null, traceGradient = null;

  function focusNode(id) {
    const target = nodeElements.get(id);
    if (!target) return;
    rovingId = id;
    for (const [key, node] of nodeElements) node.group.setAttribute("tabindex", key === id ? "0" : "-1");
    target.group.focus({ preventScroll: true });
  }

  function updateNode(point, compact, spacing, paired) {
    const entry = point.entry;
    let item = nodeElements.get(entry.id);
    if (!item) {
      const group = element("g", { class: "nt-node tf-node", "data-node": entry.id, "data-track": entry.track, role: "button" });
      const title = element("title");
      const hit = element("rect", { class: "tf-node-hit", y: "-22", height: "44" });
      const ring = path("tf-node-ring"), pair = path("tf-pair-ring"), stub = path("tf-pending-stub");
      const body = path("tf-node-body");
      const label = element("text", { class: "tf-node-value", "text-anchor": "middle", dy: ".34em" });
      group.append(title, hit, ring, pair, stub, body, label);
      nodes.append(group);
      item = { group, title, hit, ring, pair, stub, body, label };
      nodeElements.set(entry.id, item);
    }
    const { group, title, hit, ring, pair, stub, body, label } = item;
    const w = Math.min(compact ? 28 : 34, spacing - 5), h = compact ? 22 : 26;
    const hitWidth = Math.min(spacing, 46);
    hit.setAttribute("x", -hitWidth / 2);
    hit.setAttribute("width", hitWidth);
    const isPending = entry.id === state.pending;
    const alone = !paired && Boolean(state.singles?.includes(entry.id));
    const status = entry.retained ? "kept" : state.mode === "connect" ? "available to connect"
      : state.mode === "keep" ? "forgotten" : "omitted";
    const event = playback?.visited.get(entry.id);
    const message = describe(entry) + ", " + status + (paired ? ", connected" : "") + (alone ? " on its own" : "") + (isPending ? ", first endpoint" : "")
      + (event ? ", " + actionLabel(event) : "");
    group.setAttribute("aria-label", message);
    title.textContent = message;
    const isSelected = state.mode === "connect" ? isPending : entry.id === state.selectedId;
    group.setAttribute("aria-pressed", String(isSelected));
    group.setAttribute("tabindex", entry.id === rovingId ? "0" : "-1");
    group.classList.toggle("tf-omitted", !entry.retained);
    group.classList.toggle("tf-paired", paired);
    group.classList.toggle("tf-kept-alone", alone);
    group.classList.toggle("tf-selected", isSelected);
    group.classList.toggle("tf-pending", isPending);
    if (event) group.dataset.replayAction = event.kind;
    else delete group.dataset.replayAction;
    group.toggleAttribute("data-replay-current", !playback?.final && playback?.frame.entry.id === entry.id);
    ring.setAttribute("d", outline(w + 10, h + 10, entry.track));
    pair.setAttribute("d", outline(w + 5, h + 5, entry.track));
    const side = entry.track === "clearance" ? -1 : 1;
    stub.setAttribute("d", "M 0 " + side * (h / 2 + 1) + " v " + side * 8);
    body.setAttribute("d", outline(w, h, entry.track));
    label.textContent = padPlatform(entry.value);
    move(group, point.x, point.y);
  }

  function drawLink(link, from, to, layout, animate) {
    let edge = edgeElements.get(link.id);
    const fresh = !edge;
    if (fresh) {
      const group = element("g", { class: "tf-edge tf-manual", "data-link": link.id, role: "button", tabindex: "0" });
      const title = element("title"), casing = path("tf-edge-case"), hit = path("tf-edge-hit");
      const stroke = element("path", { class: "wire-stroke", pathLength: "1" });
      const gradient = element("linearGradient", { id: prefix + "-wire-" + gradientCount++, gradientUnits: "userSpaceOnUse" });
      for (const offset of ["5%", "50%", "95%"]) gradient.append(element("stop", { offset }));
      defs.append(gradient);
      group.style.setProperty("--tf-edge", "url(#" + gradient.id + ")");
      group.append(title, casing, stroke, hit);
      wires.append(group);
      edge = { group, title, casing, stroke, hit, gradient };
      edgeElements.set(link.id, edge);
    }
    const { group, title, casing, stroke, hit, gradient } = edge;
    const label = "Remove connection between " + describe(from.entry) + " and " + describe(to.entry);
    group.setAttribute("aria-label", label);
    title.textContent = label;
    edge.from = from.entry.id;
    gradient.setAttribute("x1", from.x); gradient.setAttribute("y1", from.y);
    gradient.setAttribute("x2", to.x); gradient.setAttribute("y2", to.y);
    wireStops(from.entry.track, to.entry.track, link.color).forEach((color, index) => {
      gradient.children[index].style.stopColor = color;
    });
    const d = connection(from, to, layout, linkVariant(link.id));
    if (edge.d !== d) {
      edge.d = d;
      for (const p of [casing, stroke, hit]) p.setAttribute("d", d);
    }
    if (fresh && animate && !motion.matches) {
      const frames = [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }];
      const timing = { duration: 460, easing: "cubic-bezier(.28,.03,.35,1)" };
      for (const p of [casing, stroke]) {
        p.setAttribute("pathLength", "1");
        p.style.strokeDasharray = "1 1";
        p.animate(frames, timing).id = "train-draw";
      }
    }
  }

  function paintPlayback(points, layout, plan, axisY, height, animate) {
    if (!playback) {
      cursor?.remove(); cursor = null;
      traces.replaceChildren(); trace = null;
      annotations.replaceChildren();
      return;
    }
    const { frame, visited, final } = playback;
    if (final) {
      cursor?.remove(); cursor = null;
    } else {
      const current = points.get(frame.entry.id);
      if (!cursor) {
        cursor = element("g", { class: "tf-replay-cursor" });
        cursor.append(element("rect", { class: "tf-cursor-strip", x: -7, width: 14 }), path("tf-cursor-line"), path("tf-cursor-tip"));
        guides.append(cursor);
      }
      const [strip, rule, tip] = cursor.children;
      strip.setAttribute("y", axisY); strip.setAttribute("height", height - axisY - 5);
      rule.setAttribute("d", "M 0 " + axisY + " V " + (height - 5));
      tip.setAttribute("d", "M -4 " + axisY + " h 8 l -4 5 z");
      cursor.dataset.index = frame.entry.index;
      move(cursor, current.x, 0);
    }

    // The model supplies the last confirmed pair at this point in time.
    // A board update or a mismatched signal never creates a new trace.
    const from = points.get(frame.report?.id), to = points.get(frame.release?.id);
    if (from?.entry.track === "dispatch" && to?.entry.track === "clearance") {
      const fresh = !trace || trace.dataset.from !== from.entry.id || trace.dataset.to !== to.entry.id;
      if (fresh) {
        trace = element("g", { class: "tf-confirmed-trace", "data-from": from.entry.id, "data-to": to.entry.id });
        trace.append(path("tf-trace-case"), path("tf-trace-line"));
        traces.replaceChildren(trace);
      }
      // Same request-to-signal gradient as a drawn connection.
      if (!traceGradient) {
        traceGradient = element("linearGradient", { id: prefix + "-trace", gradientUnits: "userSpaceOnUse" });
        for (const offset of ["5%", "50%", "95%"]) traceGradient.append(element("stop", { offset }));
        defs.append(traceGradient);
      }
      traceGradient.setAttribute("x1", from.x); traceGradient.setAttribute("y1", from.y);
      traceGradient.setAttribute("x2", to.x); traceGradient.setAttribute("y2", to.y);
      const link = state.links?.find(item => (item.from === from.entry.id && item.to === to.entry.id) || (item.from === to.entry.id && item.to === from.entry.id));
      wireStops(from.entry.track, to.entry.track, link?.color).forEach((color, index) => {
        traceGradient.children[index].style.stopColor = color;
      });
      trace.style.setProperty("--tf-trace", "url(#" + traceGradient.id + ")");
      const d = connection(from, to, layout, 3);
      for (const p of trace.children) {
        p.setAttribute("d", d);
        if (fresh && animate && frame.kind === "confirm") {
          p.setAttribute("pathLength", "1");
          p.style.strokeDasharray = "1 1";
          p.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], {
            duration: 520, easing: "cubic-bezier(.25,.05,.32,1)"
          }).id = "train-confirm";
        }
      }
    } else if (trace) { trace.remove(); trace = null; }

    const leaders = [], labels = [];
    for (const step of visited.values()) {
      const point = points.get(step.entry.id), position = plan.labels.get(step.entry.id);
      if (!point || !position) continue;
      const baseline = layout.baselines[lanes.indexOf(point.entry.track)];
      const labelY = baseline + 36 + position.tier * 17;
      const guide = path("tf-replay-leader");
      guide.setAttribute("d", "M " + point.x + " " + (point.y + (layout.compact ? 14 : 16)) + " L " + position.x + " " + (labelY - 11));
      const label = element("text", { class: "tf-replay-label", x: position.x, y: labelY, "text-anchor": "middle",
        "data-track": point.entry.track, "data-entry": point.entry.id }, actionLabel(step));
      leaders.push(guide); labels.push(label);
    }
    annotations.replaceChildren(...leaders, ...labels);
  }

  function render(animate, playbackMotion = false) {
    if (!state) return;
    const { log, links = [] } = state;
    const width = Math.max(230, Math.round(svg.getBoundingClientRect().width) || 880);
    const compact = width < 620;
    const left = compact ? 21 : width < 780 ? 138 : 157;
    const right = width - (compact ? 21 : 35);
    const spacing = (right - left) / (TIMES.length - 1);
    const staggerTicks = spacing < 35;
    const axisY = staggerTicks ? 27 : compact ? 18 : 24;
    const top = compact ? axisY + 51 : 70;
    const plan = playback ? planAnnotations(log, left, spacing, width, compact) : null;
    const baselines = [top];
    const labelFloor = row => plan?.tierCounts[row] ? 36 + (plan.tierCounts[row] - 1) * 17 : 0;
    for (let row = 1; row < lanes.length; row++) {
      const clearance = labelFloor(row - 1) + (compact ? 44 : 29);
      baselines.push(baselines[row - 1] + Math.max(73, clearance));
    }
    const height = baselines.at(-1) + Math.max(compact ? 26 : 35, labelFloor(lanes.length - 1) + 8);
    const x = index => Math.round((left + spacing * index) * 10) / 10;
    svg.setAttribute("viewBox", "0 0 " + width + " " + height);
    svg.dataset.compact = String(compact);
    svg.dataset.mode = state.mode;
    if (playback) svg.dataset.playback = playback.final ? "final" : "running";
    else delete svg.dataset.playback;
    svg.toggleAttribute("data-replay-motion", playbackMotion);
    svg.style.setProperty("--tf-height", height + "px");
    lastWidth = width;
    axis.setAttribute("d", "M " + left + " " + axisY + " H " + right);
    timeHeading.setAttribute("x", 0);
    timeHeading.setAttribute("y", axisY - 6);
    timeHeading.style.display = compact ? "none" : "";
    ticks.forEach(({ rule, label }, index) => {
      const xx = x(index);
      rule.setAttribute("d", "M " + xx + " " + axisY + " V " + (height - 7));
      label.setAttribute("x", xx);
      label.setAttribute("y", axisY - 5 - (staggerTicks && index % 2 === 0 ? 11 : 0));
      label.classList.toggle("tf-replay-time", !playback?.final && playback?.frame.entry.index === index);
    });

    const points = new Map();
    lanes.forEach((track, row) => {
      const channel = channels.get(track);
      const entries = log.filter(entry => entry.track === track && entry.value != null);
      const byTime = new Map(entries.map(entry => [entry.index, entry]));
      let level = 0;
      const stations = TIMES.map((_, index) => {
        const entry = byTime.get(index);
        if (entry) level = (5 - entry.value) * 2.25;
        const point = { x: x(index), y: Math.round((baselines[row] + level) * 10) / 10 };
        if (entry) points.set(entry.id, { ...point, entry });
        return point;
      });
      const line = [{ ...stations[0], x: compact ? 4 : left - 27 }, ...stations, { ...stations.at(-1), x: width - 4 }];
      channel.rail.setAttribute("d", curveThrough(line));
      channel.threads.forEach((thread, index) => thread.setAttribute("d", curveThrough(line, offsets[index])));
      move(channel.label, compact ? 3 : 0, compact ? baselines[row] - 27 : baselines[row] + 4);
      channel.glyph.setAttribute("transform", compact ? "translate(0 -9) scale(.68)" : "translate(0 -11)");
      channel.heading.setAttribute("x", compact ? 17 : 25);
    });

    const paired = new Set(), liveLinks = new Set();
    const layout = { baselines, left, spacing, compact };
    for (const link of links) {
      const from = points.get(link.from), to = points.get(link.to);
      if (!from || !to) continue;
      paired.add(link.from); paired.add(link.to);
      liveLinks.add(link.id);
      drawLink(link, from, to, layout, animate);
    }
    for (const [id, edge] of edgeElements) {
      if (liveLinks.has(id)) continue;
      edge.group.remove(); edge.gradient.remove();
      edgeElements.delete(id);
    }

    if (!points.has(rovingId)) rovingId = points.has(state.selectedId) ? state.selectedId : points.keys().next().value;
    for (const point of points.values()) updateNode(point, compact, spacing, paired.has(point.entry.id));
    for (const [id, item] of nodeElements) {
      if (!points.has(id)) { item.group.remove(); nodeElements.delete(id); }
    }
    paintPlayback(points, layout, plan, axisY, height, playbackMotion);
  }

  function removeLink(id) {
    const edge = edgeElements.get(id);
    const restoreFocus = edge?.group === document.activeElement;
    onRemove(id);
    if (restoreFocus && !edge.group.isConnected) focusNode(edge.from);
  }
  svg.addEventListener("click", event => {
    const node = event.target.closest("[data-node]"), link = event.target.closest("[data-link]");
    if (node) { focusNode(node.dataset.node); onNode(node.dataset.node); }
    else if (link) removeLink(link.dataset.link);
  });
  svg.addEventListener("keydown", event => {
    const node = event.target.closest("[data-node]"), link = event.target.closest("[data-link]");
    if (event.key === "Enter" || event.key === " ") {
      if (!node && !link) return;
      event.preventDefault();
      if (node) onNode(node.dataset.node); else removeLink(link.dataset.link);
      return;
    }
    if (!node || !state || !["ArrowUp","ArrowDown","ArrowLeft","ArrowRight","Home","End"].includes(event.key)) return;
    event.preventDefault();
    const available = state.log.filter(entry => entry.value != null);
    const entry = available.find(other => other.id === node.dataset.node);
    const row = lanes.indexOf(entry.track);
    let target;
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      const step = event.key === "ArrowUp" ? -1 : 1;
      for (let next = row + step; next >= 0 && next < lanes.length && !target; next += step) {
        const adjacent = available.filter(other => other.track === lanes[next]);
        adjacent.sort((a, b) => Math.abs(a.index - entry.index) - Math.abs(b.index - entry.index) || a.index - b.index);
        target = adjacent[0];
      }
    } else {
      const sameRow = available.filter(other => other.track === entry.track).sort((a,b) => a.index - b.index);
      if (event.key === "Home") target = sameRow[0];
      if (event.key === "End") target = sameRow.at(-1);
      if (event.key === "ArrowRight") target = sameRow.find(other => other.index > entry.index);
      if (event.key === "ArrowLeft") target = sameRow.findLast(other => other.index < entry.index);
    }
    if (target) focusNode(target.id);
  });
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(() => {
    const width = Math.max(230, Math.round(svg.getBoundingClientRect().width) || 880);
    if (width !== lastWidth) render(false);
  }).observe(svg);
  motion.addEventListener("change", () => {
    if (motion.matches) for (const animation of svg.getAnimations({ subtree: true })) animation.cancel();
  });
  return {
    update(next) {
      const animate = Boolean(state) && !next.instant && !motion.matches;
      if (next.selectedId !== state?.selectedId && !svg.contains(document.activeElement)) rovingId = next.selectedId;
      if (playback && (next.mode !== state.mode || Array.from(playback.visited.values()).some(step =>
        !next.log.some(entry => entry.id === step.entry.id && entry.retained && entry.value === step.entry.value)))) playback = null;
      state = next;
      render(animate);
      onArrival(next.result, "var(--train-selected)", animate);
      return false;
    },
    setPlayback(frame, { final = false, animate = true, visited } = {}) {
      if (!frame) {
        if (!playback) return;
        playback = null;
      } else {
        if (!state?.log.some(entry => entry.id === frame.entry.id && entry.retained)) return;
        const continuing = playback && !playback.final && frame.entry.index >= playback.frame.entry.index;
        const steps = visited || (continuing ? Array.from(playback.visited.values()) : []);
        const seen = new Map(steps.map(step => [step.entry.id, step]));
        seen.set(frame.entry.id, frame);
        playback = { frame, final, visited: seen };
      }
      render(false, Boolean(frame) && animate && !motion.matches);
    },
    focusNode
  };
}
