// The ledger figure for "Two agents, one order". It borrows the Night train
// drawing language: one rail per source, a chip per record, a wire from each
// record an agent uses to that agent's price.

const SVG_NS = "http://www.w3.org/2000/svg";
const OFFSETS = [-4, -1.7, 1.7, 4];
const ROWS = ["approved", "draft"];
const ROW_NAMES = { approved: "Approved quotes", draft: "Draft quotes" };
const GLYPHS = {
  approved: "M 3 1.5 H 11.5 L 15 5 V 14.5 H 3 Z M 6 9.2 L 8.2 11.4 L 12 7",
  draft: "M 3 1.5 H 11.5 L 15 5 V 14.5 H 3 Z M 6 8 H 12 M 6 11 H 10",
};
const money = cents => (cents / 100).toFixed(2);
const signed = cents => (cents > 0 ? "+" : cents < 0 ? "−" : "") + money(Math.abs(cents));

function el(tag, attributes = {}, content) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  if (content !== undefined) node.textContent = content;
  return node;
}
const path = className => el("path", { class: className, fill: "none" });

function outline(width, height, cut) {
  const x = width / 2, y = height / 2, c = cut;
  return "M " + (-x + c) + " " + (-y) + " H " + (x - c) + " L " + x + " " + (-y + c) + " V " + (y - c) + " L " + (x - c) + " " + y +
    " H " + (-x + c) + " L " + (-x) + " " + (y - c) + " V " + (-y + c) + " Z";
}

export function createPairFigure(svg, onAgent, onQuote) {
  svg.classList.add("train-figure", "pair-figure");
  const defs = el("defs");
  const guides = el("g", { class: "train-guides", "aria-hidden": "true" });
  const rails = el("g", { class: "train-rows", "aria-hidden": "true" });
  const wires = el("g", { class: "pair-wires", "aria-hidden": "true" });
  const captions = el("g", { class: "train-captions", "aria-hidden": "true" });
  const chips = el("g", { class: "train-nodes", "aria-hidden": "true" });
  const marks = el("g", { class: "pair-marks", "aria-hidden": "true" });
  const prices = el("g", { class: "pair-prices" });
  svg.replaceChildren(defs, guides, rails, wires, captions, chips, marks, prices);

  const axis = path("tf-time-axis"), today = path("pair-today");
  const heading = el("text", { class: "tf-axis-label" }, "Quote day");
  const todayDay = el("text", { class: "tf-time pair-now" }), todayNote = el("text", { class: "pair-ago" }, "the order");
  guides.append(axis, today, heading, todayDay, todayNote);

  const channels = new Map();
  for (const row of ROWS) {
    const group = el("g", { class: "tf-channel", "data-track": row });
    const rail = path("tf-ribbon"), threads = OFFSETS.map(() => path("tf-thread"));
    group.append(rail, ...threads);
    rails.append(group);
    const label = el("g", { class: "tf-channel-label", "data-track": row });
    const glyph = el("path", { class: "tf-source-icon", d: GLYPHS[row] });
    if (row === "draft") glyph.setAttribute("stroke-dasharray", "2.4 1.8");
    const name = el("text", { class: "tf-source-name" }, ROW_NAMES[row]);
    const flag = el("text", { class: "pair-flag" }, row === "draft" ? "off limits" : "");
    label.append(glyph, name, flag);
    captions.append(label);
    channels.set(row, { rail, threads, label, glyph, name, flag });
  }

  const ticks = [], chipElements = new Map(), wireElements = new Map(), priceElements = new Map();
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  let state = null, lastWidth = 0, gradientCount = 0;

  function chip(key, row) {
    let item = chipElements.get(key);
    if (!item) {
      const group = el("g", { class: "tf-node pair-chip", "data-track": row, "data-quote": key });
      const ring = path("tf-pair-ring"), body = path("tf-node-body");
      const label = el("text", { class: "tf-node-value", "text-anchor": "middle", dy: ".34em" });
      group.append(ring, body, label);
      chips.append(group);
      item = { group, ring, body, label };
      chipElements.set(key, item);
    }
    return item;
  }

  function showCloud(item, series, width, height) {
    if (!item.cloud) {
      const group = el("g", { class: "pair-cloud" }), axis = path("pair-cloud-axis");
      const points = series.rawX.map(() => el("circle", { r: 1.55 }));
      const score = el("text", { class: "pair-score", "text-anchor": "middle" });
      const title = el("title");
      group.append(axis, ...points, score);
      item.group.prepend(title);
      item.group.append(group);
      item.cloud = { points, axis, score, title };
    }
    const { points, axis, score, title } = item.cloud;
    const adjusted = state.view === "adjusted", scored = state.view === "score";
    const xs = adjusted ? series.adjustedX : series.rawX, ys = adjusted ? series.adjustedY : series.rawY;
    const halfW = width / 2 - 4, halfH = (height - (scored ? 13 : 0)) / 2 - 4;
    const midY = scored ? -5 : 0;
    axis.setAttribute("d", "M " + (-halfW) + " " + midY + " h " + (2 * halfW));
    points.forEach((point, i) => {
      const x = xs[i] * halfW / state.evidence.xExtent;
      const y = midY - ys[i] * halfH / state.evidence.yExtent;
      point.style.transform = "translate(" + x.toFixed(2) + "px," + y.toFixed(2) + "px)";
    });
    score.textContent = scored ? "r " + series.r.toFixed(2) : "";
    score.setAttribute("y", height / 2 - 3);
    title.textContent = item.group.getAttribute("aria-label");
  }

  function wire(key, row) {
    let item = wireElements.get(key);
    if (!item) {
      const group = el("g", { class: "tf-edge pair-wire", "data-track": row });
      const ghost = path("pair-ghost"), casing = path("tf-edge-case");
      const stroke = el("path", { class: "wire-stroke", fill: "none" });
      const gradient = el("linearGradient", { id: "pair-wire-" + gradientCount++, gradientUnits: "userSpaceOnUse" });
      for (const offset of ["4%", "55%", "96%"]) gradient.append(el("stop", { offset }));
      gradient.children[0].style.stopColor = row === "draft" ? "var(--board)" : "var(--dispatch)";
      gradient.children[1].style.stopColor = "var(--wire-b)";
      gradient.children[2].style.stopColor = "var(--train-selected)";
      defs.append(gradient);
      group.style.setProperty("--tf-edge", "url(#" + gradient.id + ")");
      group.append(ghost, casing, stroke);
      wires.append(group);
      const weight = el("text", { class: "pair-weight", "data-track": row });
      marks.append(weight);
      item = { group, ghost, casing, stroke, gradient, weight };
      wireElements.set(key, item);
    }
    return item;
  }

  function price(agent) {
    let item = priceElements.get(agent);
    if (!item) {
      const group = el("g", { class: "pair-price", role: "button", tabindex: "0", "data-agent": agent });
      const body = el("rect", { rx: "5" });
      const value = el("text", { class: "pair-price-value", "text-anchor": "middle", dy: ".35em" });
      const name = el("text", { class: "pair-price-name", "text-anchor": "middle" });
      const who = el("tspan", {}, "Agent " + agent), change = el("tspan", { class: "pair-price-change", dx: "7" });
      name.append(who, change);
      group.append(body, value, name);
      prices.append(group);
      item = { group, body, value, name, change, shown: null };
      priceElements.set(agent, item);
    }
    return item;
  }

  function showPrice(item, cents, animate) {
    cancelAnimationFrame(item.frame);
    const from = item.shown;
    item.shown = cents;
    if (cents === null) { item.value.textContent = "—"; return; }
    if (!animate || from === null || from === cents) { item.value.textContent = money(cents); return; }
    const began = performance.now();
    const step = now => {
      const k = Math.min(1, (now - began) / 320), eased = 1 - (1 - k) ** 3;
      item.value.textContent = money(Math.round(from + (cents - from) * eased));
      if (k < 1) item.frame = requestAnimationFrame(step);
    };
    item.frame = requestAnimationFrame(step);
  }

  function render(animate) {
    if (!state) return;
    const { days, today: todayNumber, values, logged, kept, agents, raised } = state;
    const n = days.length;
    const width = Math.max(260, Math.round(svg.getBoundingClientRect().width) || 900);
    const compact = width < 900;
    lastWidth = width;

    // In a narrow chart the row names sit above and below their tracks,
    // leaving the width available for dates, values and the two outcomes.
    const dots = Boolean(state.view);
    const left = compact ? 36 : (width < 1000 ? 172 : 184) + (dots ? 21 : 0);
    const last = width - (compact ? 154 : 204);
    const spacing = (last - left) / Math.max(1, n - 1);
    const axisAt = 38, chipH = dots ? 52 : 30, nodeH = 30, nodeW = 80;
    const rowV = { approved: (compact ? 100 : axisAt + 46) + (dots ? 12 : 0), draft: (compact ? 216 : axisAt + 168) + (dots ? 16 : 0) };
    const mid = (rowV.approved + rowV.draft) / 2;
    const priceU = width - 58, todayU = last + (priceU - nodeW / 2 - last) * .56;
    const height = rowV.draft + (compact ? 50 : 44) + (dots ? 10 : 0);
    const chipW = Math.min(dots ? 82 : 62, spacing - 9);
    const u = index => left + spacing * index;
    const at = (x, y) => (Math.round(x * 10) / 10) + " " + (Math.round(y * 10) / 10);
    const move = (group, x, y) => { group.style.transform = "translate(" + x + "px," + y + "px)"; };

    svg.setAttribute("viewBox", "0 0 " + width + " " + height);
    svg.dataset.layout = compact ? "compact" : "wide";
    svg.dataset.raised = String(raised);
    svg.dataset.view = state.view || "values";
    svg.dataset.compare = String(state.compare);
    svg.dataset.idle = String(Boolean(state.idle));
    svg.style.setProperty("--tf-height", height + "px");

    // Day labels and guides.
    while (ticks.length < n) {
      const rule = path("tf-grid");
      const day = el("text", { class: "tf-time" }), ago = el("text", { class: "pair-ago" });
      guides.append(rule, day, ago);
      ticks.push({ rule, day, ago });
    }
    heading.style.display = compact ? "none" : "";
    heading.textContent = dots ? "Before each order" : "Quote day";
    heading.setAttribute("x", 0); heading.setAttribute("y", axisAt - 18);
    axis.setAttribute("d", "M " + left + " " + axisAt + " H " + (priceU + nodeW / 2));
    ticks.forEach(({ rule, day, ago }, index) => {
      const lag = todayNumber - days[index];
      day.textContent = dots ? "−" + lag + (lag === 1 ? " day" : " days") : "day " + days[index];
      ago.textContent = dots ? "" : lag === 1 ? "yesterday" : spacing >= 84 ? lag + " days ago" : lag + " ago";
      rule.setAttribute("d", "M " + u(index) + " " + axisAt + " V " + (height - 7));
      day.setAttribute("text-anchor", "middle"); ago.setAttribute("text-anchor", "middle");
      day.setAttribute("x", u(index)); day.setAttribute("y", axisAt - 18);
      ago.setAttribute("x", u(index)); ago.setAttribute("y", axisAt - 5);
    });
    todayDay.textContent = "day " + todayNumber;
    today.setAttribute("d", "M " + todayU + " " + (axisAt - 30) + " V " + (height - 7));
    for (const label of [todayDay, todayNote]) { label.setAttribute("text-anchor", "middle"); label.setAttribute("x", priceU); }
    todayDay.setAttribute("y", axisAt - 18); todayNote.setAttribute("y", axisAt - 5);

    // Each rail rises and falls with its quotes, so a shared market shows as two rails moving together.
    const all = ROWS.flatMap(row => logged[row]);
    const centre = all.reduce((sum, value) => sum + value, 0) / all.length;
    const level = value => (centre - value) / 100 * 5;
    const position = new Map();
    for (const row of ROWS) {
      const channel = channels.get(row);
      const stations = values[row].map((value, index) => ({ u: u(index), v: rowV[row] + level(value) }));
      stations.forEach((point, index) => position.set(row + "@" + days[index], point));
      const line = [{ u: stations[0].u - Math.min(27, chipW / 2 + 2), v: stations[0].v }, ...stations,
        { u: todayU - 7, v: stations.at(-1).v }];
      const curve = shift => {
        let d = "M " + at(line[0].u, line[0].v + shift);
        for (let i = 1; i < line.length; i++) {
          const a = line[i - 1], b = line[i], reach = (b.u - a.u) * .51;
          d += " C " + at(a.u + reach, a.v + shift) + " " + at(b.u - reach, b.v + shift) + " " + at(b.u, b.v + shift);
        }
        return d;
      };
      channel.rail.setAttribute("d", curve(0));
      channel.threads.forEach((thread, index) => thread.setAttribute("d", curve(OFFSETS[index])));
      const labelY = compact ? rowV[row] + (row === "approved" ? -33 : 35) * (dots ? 1.35 : 1) : rowV[row] + 4;
      channel.label.style.transform = "translate(0px," + labelY + "px)";
      channel.glyph.setAttribute("transform", "translate(0 -11)");
      channel.name.setAttribute("x", 25); channel.name.setAttribute("y", 0);
      channel.flag.setAttribute("x", compact ? 114 : 25); channel.flag.setAttribute("y", compact ? 0 : 17);
    }

    // Chips: solid when the memory keeps the record, dashed when it lets it go.
    const active = agents.find(agent => agent.active);
    const used = new Set(active.terms.map(term => term.row + "@" + term.day));
    svg.dataset.editing = String(state.editing);
    chips.setAttribute("aria-hidden", String(!state.editing && !dots));
    for (const row of ROWS) {
      values[row].forEach((value, index) => {
        const key = row + "@" + days[index], item = chip(key, row), point = position.get(key);
        item.body.setAttribute("d", outline(chipW, chipH, row === "draft" ? 6 : 2.5));
        item.ring.setAttribute("d", outline(chipW + 6, chipH + 6, row === "draft" ? 7.5 : 3.5));
        item.label.textContent = money(value);
        if (state.editing) {
          item.group.setAttribute("role", "button");
          item.group.setAttribute("tabindex", "0");
          item.group.setAttribute("aria-pressed", String(used.has(key)));
          item.group.setAttribute("aria-label", "Day " + days[index] + ", " + row + " quote, " + money(value));
        } else {
          for (const attr of ["role", "tabindex", "aria-pressed", "aria-label"]) item.group.removeAttribute(attr);
        }
        if (dots) {
          const series = state.evidence.slots.get(key);
          item.group.setAttribute("role", "img");
          item.group.setAttribute("aria-label", row + " quote, " + (todayNumber - days[index]) + " days before each order. " +
            (state.view === "adjusted" ? "Other linked quotes held fixed. " : "Correlation " + series.r.toFixed(2) + ". ") +
            (state.view === "raw" ? "" : kept.has(key) ? "Retained." : "Outside the selection."));
          showCloud(item, series, chipW, chipH);
        } else if (item.cloud) item.cloud.title.textContent = "";
        if (!state.scan) item.group.classList.remove("pair-returned", "pair-scanning");
        item.group.classList.toggle("tf-omitted", !kept.has(key));
        item.group.classList.toggle("pair-candidate", Boolean(state.candidates?.has(key)));
        item.group.classList.toggle("tf-paired", used.has(key));
        item.group.classList.toggle("pair-raised", value !== logged[row][index]);
        move(item.group, point.u, point.v);
      });
    }

    // Wires: every record in an agent's rule runs to that agent's price.
    const live = new Set();
    agents.forEach((agent, order) => {
      const side = order === 0 ? -1 : 1;
      const nodeV = mid + side * 22;
      // Order the two lanes so wires from the upper rail stay above wires from the lower one.
      const lanes = agent.terms.map((term, index) => ({ term, index, rank: term.row === "approved" ? -term.day : term.day,
        tier: term.row === "approved" ? 0 : 1 })).sort((a, b) => a.tier - b.tier || a.rank - b.rank);
      lanes.forEach((lane, slot) => {
        const { term } = lane;
        const from = position.get(term.row + "@" + term.day);
        if (!from) return;
        const spread = lanes.length > 1 ? (slot / (lanes.length - 1) - .5) * 10 : 0;
        const band = mid + side * 22 + spread;
        const direction = Math.sign(band - from.v) || 1;
        const start = { u: from.u, v: from.v + direction * chipH / 2 };
        const end = { u: priceU - nodeW / 2, v: band };
        const turn = Math.min(spacing * .74, (end.u - start.u) * .45);
        const d = "M " + at(start.u, start.v) + " C " + at(start.u, band) + " " + at(start.u + turn * .5, band) + " " + at(start.u + turn, band) +
          " L " + at(end.u, end.v);
        const key = agent.id + "/" + term.row + "@" + term.day, item = wire(key, term.row);
        live.add(key);
        item.gradient.setAttribute("x1", start.u); item.gradient.setAttribute("y1", start.v);
        item.gradient.setAttribute("x2", end.u); item.gradient.setAttribute("y2", end.v);
        for (const line of [item.ghost, item.casing, item.stroke]) line.setAttribute("d", d);
        const wasActive = item.group.classList.contains("is-active");
        item.group.classList.toggle("is-active", agent.active);
        if (agent.active && !wasActive && animate && !motion.matches) {
          for (const line of [item.casing, item.stroke]) {
            line.setAttribute("pathLength", "1");
            line.style.strokeDasharray = "1 1";
            line.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: 460, easing: "cubic-bezier(.28,.03,.35,1)" }).id = "pair-draw";
          }
        }
        item.weight.textContent = agent.average ? (lanes.length === 1 ? "100%" : "1/" + lanes.length) : term.weight + "%";
        item.weight.style.display = agent.active ? "" : "none";
        item.weight.setAttribute("text-anchor", "end");
        item.weight.setAttribute("x", from.u - 7); item.weight.setAttribute("y", start.v + (direction > 0 ? 17 : -8));
      });

      const item = price(agent.id);
      item.body.setAttribute("x", -nodeW / 2); item.body.setAttribute("y", -nodeH / 2);
      item.body.setAttribute("width", nodeW); item.body.setAttribute("height", nodeH);
      item.group.classList.toggle("is-active", agent.active);
      item.group.setAttribute("aria-pressed", String(agent.active));
      const change = raised && agent.price !== null ? (agent.delta ? signed(agent.delta) : "no change") : "";
      item.change.textContent = change;
      item.change.classList.toggle("is-moved", Boolean(raised && agent.delta));
      item.name.setAttribute("x", 0);
      item.name.setAttribute("y", side > 0 ? nodeH / 2 + 15 : -nodeH / 2 - 7);
      item.group.setAttribute("aria-label", "Agent " + agent.id + (agent.price === null ? ", no price yet" : ", price " + money(agent.price)) + (change ? ", " + change : "") +
        (agent.active ? ", shown" : ". Show this agent"));
      showPrice(item, agent.price, animate && !motion.matches);
      move(item.group, priceU, nodeV);
    });
    for (const [key, item] of wireElements) {
      if (live.has(key)) continue;
      item.group.remove(); item.gradient.remove(); item.weight.remove();
      wireElements.delete(key);
    }
  }

  function activate(node) {
    if (node.dataset.agent) onAgent(node.dataset.agent);
    else if (state.editing && node.dataset.quote) onQuote(node.dataset.quote);
  }
  svg.addEventListener("click", event => {
    const node = event.target.closest('[role="button"]');
    if (node) activate(node);
  });
  svg.addEventListener("keydown", event => {
    const node = event.target.closest('[role="button"]');
    if (!node || (event.key !== "Enter" && event.key !== " ")) return;
    event.preventDefault();
    activate(node);
  });
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(() => {
    const width = Math.max(260, Math.round(svg.getBoundingClientRect().width) || 900);
    if (width !== lastWidth) render(false);
  }).observe(svg);
  motion.addEventListener("change", () => {
    if (motion.matches) for (const animation of svg.getAnimations({ subtree: true })) animation.cancel();
  });

  return {
    showReturned(order, count) {
      const shown = new Set(order.slice(0, count));
      for (const [key, item] of chipElements) {
        item.group.classList.toggle("pair-returned", shown.has(key));
        item.group.classList.toggle("pair-scanning", count < order.length && key === order[count - 1]);
      }
    },
    update(next) {
      const animate = Boolean(state) && !next.instant;
      state = next;
      render(animate);
    },
  };
}
