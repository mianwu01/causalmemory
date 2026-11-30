const SVG_NS = "http://www.w3.org/2000/svg";
const lanes = ["dispatch", "board", "clearance"];
const names = { dispatch: "Dispatch radio", board: "Station board", clearance: "Clearance" };
const times = ["21:04", "21:09", "21:18", "21:22", "21:36", "21:40", "21:51", "22:03"];
const padPlatform = value => String(value).padStart(2, "0");
let figureCount = 0;

// The two ends identify the connected tracks; the center distinguishes overlapping routes.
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
    const gutter = left + Math.max(.5, Math.min(6.5, halfColumn)) * spacing + offset;
    const early = (fromY + baselines[1]) / 2 + stagger;
    const late = (toY + baselines[1]) / 2 + stagger;
    const enter = baselines[1] - direction * 26, leave = baselines[1] + direction * 26;
    return start + " C " + a.x + " " + early + " " + gutter + " " + early + " " + gutter + " " + enter +
      " V " + leave + " C " + gutter + " " + late + " " + b.x + " " + late + " " + b.x + " " + b.y;
  }
  const side = fromRow === 2 ? -1 : fromRow === 0 ? 1 : (variant % 2 ? -1 : 1);
  const band = direction ? (fromY + toY) / 2 + stagger : fromY + side * (34 + stagger);
  if (!dx) {
    const bend = (a.entry.index === 7 ? -1 : 1) * spacing * (.1 + variant * .018);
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
  const value = entry.value === null ? "empty slot" : entry.track === "clearance"
    ? (entry.value === 1 ? "release" : "routine check") : "platform " + padPlatform(entry.value);
  return names[entry.track] + ", " + times[entry.index] + ", " + value + (entry.value !== null && !entry.retained ? ", forgotten" : "");
}

const symbols = {
  dispatch: "M 1 12 C 1 7 4 4 8 3 M 5 12 C 5 9 6 8 9 7 M 9 12 L 10 11 M 13 3 H 17 M 13 7 H 17",
  board: "M 1 2 H 17 V 13 H 1 Z M 4 6 H 8 M 11 6 H 14 M 4 9 H 8 M 11 9 H 14",
  clearance: "M 2 8 H 8 L 14 2 M 8 8 L 14 14 M 15 2 H 17 M 15 14 H 17"
};

export function createTrainFigure(svg, onNode, onLink, onArrival = () => {}) {
  const prefix = "train-plot-" + (++figureCount);
  svg.classList.add("train-figure");
  const defs = element("defs");
  const description = element("desc", {}, "Eight event times run from left to right. The highlighted connection joins the platform report to its release. Earlier releases have faint connections. Use the arrow keys to move between events, then Enter or Space to choose one.");
  const guides = element("g", { class: "train-guides", "aria-hidden": "true" });
  const rows = element("g", { class: "train-rows", "aria-hidden": "true" });
  const historic = element("g", { class: "train-history", "aria-hidden": "true" });
  const active = element("g", { class: "train-current", "aria-hidden": "true" });
  const manual = element("g", { class: "train-connections" });
  const nodes = element("g", { class: "train-nodes" });
  const captions = element("g", { class: "train-captions", "aria-hidden": "true" });
  svg.replaceChildren(description, defs, guides, rows, historic, active, manual, captions, nodes);

  let gradientCount = 0;
  function makeGradient() {
    const gradient = element("linearGradient", { id: prefix + "-wire-" + gradientCount++, gradientUnits: "userSpaceOnUse" });
    for (const offset of ["5%", "50%", "95%"]) gradient.append(element("stop", { offset }));
    defs.append(gradient);
    return gradient;
  }
  function updateGradient(gradient, from, to, colors) {
    gradient.setAttribute("x1", from.x); gradient.setAttribute("y1", from.y);
    gradient.setAttribute("x2", to.x);   gradient.setAttribute("y2", to.y);
    colors.forEach((color,i) => { gradient.children[i].style.stopColor = color; });
  }
  const tailGradient = makeGradient();
  const guideBase = path("tf-time-axis");
  const timeHeading = element("text", { class: "tf-axis-label" }, "Message time");
  guides.append(guideBase, timeHeading);
  const ticks = times.map(time => {
    const tick = element("g"), rule = path("tf-grid"), label = element("text", { class: "tf-time", "text-anchor": "middle" }, time);
    tick.append(rule, label); guides.append(tick);
    return { tick, rule, label };
  });
  const channelElements = new Map();
  for (const track of lanes) {
    const group = element("g", { class: "tf-channel", "data-track": track });
    const rail = path("tf-ribbon"), threads = [-4, -1.7, 1.7, 4].map(() => path("tf-thread"));
    group.append(rail, ...threads); rows.append(group);
    const label = element("g", { class: "tf-channel-label", "data-track": track });
    const glyph = element("path", { class: "tf-source-icon", d: symbols[track] });
    const heading = element("text", { class: "tf-source-name" }, names[track]);
    const count = element("text", { class: "tf-source-count" });
    label.append(glyph, heading, count); captions.append(label);
    channelElements.set(track, { rail, threads, label, glyph, heading, count });
  }
  const tail = path("tf-output-tail"), arrow = path("tf-output-arrow");
  active.append(tail, arrow);
  const nodeElements = new Map(), edgeElements = new Map();
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  let state, lastWidth = 0, rovingId = null;
  let decisionKey, arrival = null;

  function markComparisons() {
    const endpoints = new Set();
    for (const edge of edgeElements.values()) {
      if (edge.comparison && !edge.drawing) {
        endpoints.add(edge.from); endpoints.add(edge.to);
      }
    }
    for (const [id, item] of nodeElements) item.group.classList.toggle("tf-paired", endpoints.has(id));
  }

  function focusNode(id) {
    const target = nodeElements.get(id);
    if (!target) return;
    rovingId = id;
    for (const [key, node] of nodeElements) node.group.setAttribute("tabindex", key === id ? "0" : "-1");
    target.group.focus({ preventScroll: true });
  }

  function updateNode(point, compact, spacing, activeIds) {
    const entry = point.entry;
    let item = nodeElements.get(entry.id);
    if (!item) {
      const group = element("g", { class: "nt-node tf-node", "data-node": entry.id, "data-track": entry.track, role: "button" });
      const title = element("title"), hit = element("rect", { class: "tf-node-hit", y: "-21", height: "42" });
      const ring = path("tf-node-ring"), pair = path("tf-pair-ring"), stub = path("tf-pending-stub");
      const body = path("tf-node-body"), slash = path("tf-forgotten-mark");
      const label = element("text", { class: "tf-node-value", "text-anchor": "middle", dy: ".34em" });
      group.append(title, hit, ring, pair, stub, body, label, slash); nodes.append(group);
      item = { group, title, hit, ring, pair, stub, body, label, slash };
      nodeElements.set(entry.id, item);
    }
    const { group, title, hit, ring, pair, stub, body, label, slash } = item;
    const empty = entry.value === null, forgotten = !empty && !entry.retained;
    const signal = entry.track === "clearance", small = spacing < 49;
    const value = empty ? "+" : signal ? (entry.value ? (small ? "R" : "Release") : (small ? "C" : "Check")) : padPlatform(entry.value);
    const w = empty ? 12 : signal ? (small ? 26 : entry.value ? 56 : 47) : compact ? 28 : 34;
    const h = empty ? 12 : compact ? 22 : 26;
    const hitWidth = Math.min(spacing - 1, Math.max(43, w + 5));
    hit.setAttribute("x", -hitWidth / 2); hit.setAttribute("width", hitWidth);
    const labelText = describe(entry);
    group.setAttribute("aria-label", labelText); title.textContent = labelText;
    group.setAttribute("aria-pressed", String(entry.id === state.selectedId));
    group.setAttribute("tabindex", entry.id === rovingId ? "0" : "-1");
    group.classList.toggle("tf-empty", empty); group.classList.toggle("tf-forgotten", forgotten);
    group.classList.toggle("tf-used", activeIds.has(entry.id));
    group.classList.toggle("tf-selected", entry.id === state.selectedId);
    group.classList.toggle("tf-pending", entry.id === state.pending);
    ring.setAttribute("d", outline(w + 9, h + 9, signal ? "clearance" : entry.track));
    pair.setAttribute("d", outline(w + 5, h + 5, entry.track));
    const stubSide = signal ? -1 : 1;
    stub.setAttribute("d", "M 0 " + stubSide * (h / 2 + 1) + " v " + stubSide * 8);
    body.setAttribute("d", outline(w, h, empty ? "empty" : entry.track));
    slash.setAttribute("d", "M " + (-w / 2 + 1) + " " + (h / 2) + " L " + (w / 2 - 1) + " " + (-h / 2));
    label.textContent = value;
    move(group, point.x, point.y);
  }

  function drawEdge(key, parent, from, to, d, kind, isActive, link, animate, reroute = false) {
    let edge = edgeElements.get(key);
    const fresh = !edge;
    if (fresh) {
      const group = element("g", { class: "tf-edge tf-" + kind });
      const casing = path("tf-edge-case");
      const stroke = element("path", { class: "wire-stroke", pathLength: "1" });
      group.append(casing, stroke);
      if (kind === "manual") {
        group.setAttribute("data-link", link.id);
        group.setAttribute("role", "button"); group.setAttribute("tabindex", "0");
        const title = element("title"), hit = path("tf-edge-hit");
        group.prepend(title); group.append(hit);
      } else if (kind === "prior") {
        group.setAttribute("data-history", key);
      }
      const gradient = makeGradient();
      group.style.setProperty("--tf-edge", "url(#" + gradient.id + ")");
      parent.append(group); edge = { group, stroke, gradient, d: "" }; edgeElements.set(key, edge);
    }
    edge.group.toggleAttribute("data-active", isActive);
    const comparison = kind === "manual" && link.routed === false && !isActive;
    const changedKind = !fresh && edge.comparison !== comparison;
    edge.comparison = comparison;
    edge.from = from.entry.id; edge.to = to.entry.id;
    if (kind === "manual") edge.group.dataset.kind = comparison ? "comparison" : "route";
    if (isActive) edge.group.setAttribute("data-rule", "active");
    else edge.group.removeAttribute("data-rule");
    updateGradient(edge.gradient, from, to, wireStops(from.entry.track, to.entry.track, link?.color));
    const changed = edge.d !== d;
    if (changed) {
      edge.d = d;
      for (const p of edge.group.querySelectorAll("path")) p.setAttribute("d", d);
    }
    if (animate && (fresh || changedKind || reroute) && !motion.matches) {
      edge.drawing?.cancel();
      // Stop at the release's visible boundary. The remainder of the path
      // sits underneath the chip and would add a pause before the result.
      const hiddenEnd = Math.min(.32, (svg.dataset.compact === "true" ? 11 : 13) / Math.max(1, edge.stroke.getTotalLength()));
      const frames = comparison ? [
        { strokeDasharray: "0 1 0 1", strokeDashoffset: "0" },
        { strokeDasharray: ".5 0 .5 1", strokeDashoffset: "0" }
      ] : [
        { strokeDasharray: "1 1", strokeDashoffset: "1" },
        { strokeDasharray: "1 1", strokeDashoffset: String(hiddenEnd) }
      ];
      const drawing = edge.stroke.animate(frames, { duration: comparison ? 250 : kind === "manual" ? 530 : 380, easing: "cubic-bezier(.28,.03,.35,1)" });
      drawing.id = "train-draw";
      edge.drawing = drawing;
      drawing.onfinish = () => {
        if (edge.drawing !== drawing) return;
        edge.drawing = null;
        if (comparison) markComparisons();
        if (arrival?.drawing === drawing) arrival.finish();
      };
    }
    return edge;
  }

  function render(animate, replace = false) {
    if (!state) return;
    const { log, result, links = [], source = result.report?.track || "dispatch" } = state;
    const width = Math.max(230, Math.round(svg.getBoundingClientRect().width) || 880);
    const compact = width < 620;
    const left = compact ? 19 : width < 780 ? 138 : 157;
    const right = width - (compact ? 19 : 35), spacing = (right - left) / 7;
    const baselines = compact ? [65, 140, 215] : [70, 143, 216];
    const axisY = compact ? 18 : 24, floor = 248, height = 259;
    const x = i => Math.round((left + spacing * i) * 10) / 10;
    svg.setAttribute("viewBox", "0 0 " + width + " " + height);
    svg.setAttribute("data-compact", String(compact)); svg.setAttribute("data-mode", state.mode || "inspect");
    svg.style.setProperty("--tf-height", height + "px");
    lastWidth = width;
    guideBase.setAttribute("d", "M " + left + " " + axisY + " H " + right);
    timeHeading.setAttribute("x", "0"); timeHeading.setAttribute("y", axisY - 6);
    timeHeading.style.display = compact ? "none" : "";
    ticks.forEach(({ tick, rule, label }, i) => {
      const xx = x(i);
      const relevant = result.report?.index === i || result.release?.index === i;
      tick.classList.toggle("tf-time-used", relevant);
      rule.setAttribute("d", "M " + xx + " " + axisY + " V " + (floor - 4));
      label.setAttribute("x", xx); label.setAttribute("y", axisY - 6);
      label.style.display = spacing < 39 && i % 2 === 1 && i !== 7 ? "none" : "";
    });
    const points = new Map();
    lanes.forEach((track, j) => {
      const channel = channelElements.get(track);
      const entries = log.filter(entry => entry.track === track).sort((a, b) => a.index - b.index);
      let level = 0;
      const values = entries.map(entry => {
        if (entry.retained && entry.value !== null) level = track === "clearance" ? (entry.value ? -6 : 5) : (5 - entry.value) * 2.65;
        const point = { x: x(entry.index), y: Math.round((baselines[j] + level) * 10) / 10, entry };
        points.set(entry.id, point); return point;
      });
      if (values.length) {
        const line = [{ ...values[0], x: compact ? 4 : left - 27 }, ...values, { ...values.at(-1), x: width - 4 }];
        channel.rail.setAttribute("d", curveThrough(line));
        channel.threads.forEach((thread, i) => thread.setAttribute("d", curveThrough(line, [-4, -1.7, 1.7, 4][i])));
      }
      move(channel.label, compact ? 3 : 0, compact ? baselines[j] - 25 : baselines[j] + 4);
      channel.glyph.setAttribute("transform", compact ? "translate(0 -9) scale(.68)" : "translate(0 -11)");
      channel.heading.setAttribute("x", compact ? 17 : 25); channel.heading.setAttribute("y", "0");
      channel.count.setAttribute("x", 80);
      channel.count.setAttribute("y", 0);
      channel.count.textContent = compact && track === "clearance" && spacing < 49 ? "R release · C check" : "";
    });
    const activeIds = new Set([result.report?.id, result.release?.id].filter(Boolean));
    const validKeys = new Set();
    const usedLink = links.find(link => link.id === result.linkId) || links.find(link =>
      link.routed !== false && ((link.from === result.report?.id && link.to === result.release?.id) ||
      (link.to === result.report?.id && link.from === result.release?.id)));
    const usedColor = result.linkId && usedLink ? usedLink.color : "#9061f9";
    const release = points.get(result.release?.id), report = points.get(result.report?.id);
    const key = [result.linkId || "auto", report?.entry.id, release?.entry.id, result.platform].join("/");
    const reroute = replace || key !== decisionKey;
    if (reroute) {
      decisionKey = key;
      arrival?.drawing.cancel(); arrival = null;
    }
    let decidingEdge;
    const layout = { baselines, left, spacing, compact };
    const reports = log.filter(entry => entry.track === source && entry.retained && entry.value !== null).sort((a, b) => a.index - b.index);
    for (const earlier of log.filter(entry => entry.track === "clearance" && entry.retained && entry.value === 1 && entry.index < (result.release?.index ?? -1))) {
      const priorReport = reports.filter(entry => entry.index <= earlier.index).at(-1);
      if (!priorReport) continue;
      const key = "prior:" + priorReport.id + ":" + earlier.id;
      validKeys.add(key);
      const from = points.get(priorReport.id), to = points.get(earlier.id);
      drawEdge(key, historic, from, to, connection(from, to, layout, 2), "prior", false, null, animate);
    }
    if (release && report && !usedLink) {
      const key = "rule:" + report.entry.id + ":" + release.entry.id;
      validKeys.add(key);
      decidingEdge = drawEdge(key, active, report, release, connection(report, release, layout, 3), "derived", true, null, animate, reroute);
    }
    for (const link of links) {
      const from = points.get(link.from), to = points.get(link.to);
      if (!from || !to) continue;
      const key = "manual:" + link.id;
      validKeys.add(key);
      const edge = drawEdge(key, manual, from, to, connection(from, to, layout, linkVariant(link.id)), "manual", link === usedLink, link, animate, link === usedLink && reroute);
      if (link === usedLink) decidingEdge = edge;
      const label = edge.comparison ? "Remove comparison between " + describe(from.entry) + " and " + describe(to.entry)
        : "Remove route from " + describe(from.entry) + " to " + describe(to.entry);
      edge.group.setAttribute("aria-label", label); edge.group.querySelector("title").textContent = label;
    }
    for (const [key, edge] of edgeElements) {
      if (!validKeys.has(key)) { edge.drawing?.cancel(); edge.group.remove(); edge.gradient.remove(); edgeElements.delete(key); }
    }
    function showExit() {
      tail.style.display = arrow.style.display = release && report ? "" : "none";
      if (!release || !report) return;
      const end = width - 5, corner = Math.min(13, (end - release.x) / 2), y = release.y;
      const d = "M " + release.x + " " + y + " V " + (floor - 8) + " Q " + release.x + " " + floor + " " + (release.x + corner) + " " + floor + " H " + end;
      tail.setAttribute("d", d); arrow.setAttribute("d", "M " + (end - 5) + " " + (floor - 3) + " L " + end + " " + floor + " L " + (end - 5) + " " + (floor + 3));
      updateGradient(tailGradient, release, { x:end, y:floor }, ["var(--clearance)", "var(--wire-a)", usedColor]);
      tail.style.stroke = "url(#" + tailGradient.id + ")";
      arrow.style.stroke = usedColor;
    }
    if (reroute && decidingEdge?.drawing && animate && !motion.matches) {
      arrival = { drawing: decidingEdge.drawing, finish() {
        arrival = null;
        // Read current geometry in case the chart resized during the draw.
        render(false);
        onArrival(state.result, usedColor, true);
      } };
    } else if (!arrival) {
      showExit();
      if (reroute) onArrival(result, usedColor, animate && !motion.matches);
    }
    if (!points.has(rovingId)) rovingId = state.selectedId || log[0]?.id;
    for (const point of points.values()) updateNode(point, compact, spacing, activeIds);
    for (const [id, item] of nodeElements) if (!points.has(id)) { item.group.remove(); nodeElements.delete(id); }
    markComparisons();
  }

  svg.addEventListener("click", event => {
    const node = event.target.closest("[data-node]"), link = event.target.closest("[data-link]");
    if (node) { focusNode(node.dataset.node); onNode(node.dataset.node); }
    else if (link) onLink(link.dataset.link);
  });
  svg.addEventListener("keydown", event => {
    const node = event.target.closest("[data-node]"), link = event.target.closest("[data-link]");
    if (event.key === "Enter" || event.key === " ") {
      if (!node && !link) return;
      event.preventDefault();
      if (node) onNode(node.dataset.node); else onLink(link.dataset.link);
      return;
    }
    if (!node || !state) return;
    const entry = state.log.find(entry => entry.id === node.dataset.node);
    const row = lanes.indexOf(entry.track), column = entry.index;
    const destinations = { ArrowLeft: [row, Math.max(0, column - 1)], ArrowRight: [row, Math.min(7, column + 1)], ArrowUp: [Math.max(0, row - 1), column], ArrowDown: [Math.min(2, row + 1), column], Home: [row, 0], End: [row, 7] };
    const destination = destinations[event.key];
    if (!destination) return;
    event.preventDefault();
    focusNode(state.log.find(other => other.track === lanes[destination[0]] && other.index === destination[1])?.id);
  });
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(() => {
    const width = Math.max(230, Math.round(svg.getBoundingClientRect().width) || 880);
    if (width !== lastWidth) render(false);
  }).observe(svg);
  motion.addEventListener("change", () => {
    if (!motion.matches) return;
    for (const edge of edgeElements.values()) {
      edge.drawing?.cancel();
      edge.drawing = null;
    }
    if (arrival) arrival.finish(); else markComparisons();
  });
  return {
    update(next) {
      const hadState = Boolean(state);
      if (next.selectedId !== state?.selectedId && !svg.contains(document.activeElement)) rovingId = next.selectedId;
      state = next; render(hadState && !next.instant, next.instant);
      return Boolean(arrival);
    },
    focusNode
  };
}
