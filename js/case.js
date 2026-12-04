import { $, DEPT_LABEL, MARKET, SOURCES, esc, envName, money, sourceLabel, unitOf } from "./common.js";

const AGENTS = ["A", "B"];
const formatValue = (source, value) => source === MARKET ? value.toFixed(2) : money(value);
const signed = (value, format) => (value < 0 ? "−" : value > 0 ? "+" : "") + format(Math.abs(value));

function replayResult(decision, source, department) {
  const replay = decision.interventions.by_source[source];
  const before = unitOf(decision.methods.full.parsed, department);
  const after = unitOf(replay?.parsed, department);
  const valid = decision.interventions.valid && replay?.valid && before !== null && after !== null;
  const control = decision.interventions.control;
  const reason = !control.valid ? "Invalid control reply" : control.changed ? "Control changed the decision" : "Incomplete source replays";
  return { before, after, replay, valid, reason, change: valid ? after - before : null };
}

// A method can keep an input for another department. Match both its prompt
// record and the recovered edge to the particular price being compared.
function recoveredInputs(deployment, decision, source, department) {
  const days = new Set(deployment.recovered.pcmci_plus.edges
    .filter(edge => edge.var === source && edge.target === department + ":unit")
    .map(edge => decision.t - edge.lag));
  return decision.methods.pcmci_plus.record_ix.map(i => deployment.records[i])
    .filter(record => record.source === source && days.has(record.t))
    .sort((a, b) => a.t - b.t);
}

function outcome(agent, focused, raised, result) {
  const display = raised ? result.valid ? result.after : null : result.before;
  const changed = raised && result.valid && result.change !== 0;
  const note = !raised ? "Logged price" : !result.valid ? result.reason
    : result.change === 0 ? "Unchanged" : signed(result.change, money);
  const before = raised && result.before !== null
    ? `<span class="replay-before">$${money(result.before)} <span aria-hidden="true">→</span></span>` : "";
  const price = display === null ? "—" : "$" + money(display);
  const label = `Agent ${agent}. ${raised ? "Source raised" : "As logged"}: ${price}. ${note}. Inspect recovered inputs.`;
  return `<button type="button" class="outcome" data-case-agent="${agent}" aria-pressed="${focused}" aria-label="${esc(label)}">
    <span class="replay-agent">Agent ${agent}</span><span class="replay-prices">${before}<strong class="metric">${price}</strong></span>
    <span class="delta-note${changed ? " changed" : ""}">${esc(note)}</span></button>`;
}

function renderEvidence(data, state, records, outcomes) {
  const rows = AGENTS.map(agent => {
    const r = outcomes[agent];
    return `<tr><th scope="row">Agent ${agent}</th><td>${records[agent].length ? "Moves" : "Holds"}</td><td>${r.before === null ? "—" : money(r.before)}</td><td>${r.valid ? money(r.after) : esc(r.reason)}</td></tr>`;
  }).join("");
  const replies = AGENTS.map(agent => {
    const r = outcomes[agent], c = data.decisions[agent];
    const lines = records[agent].map(record => record.text);
    return `<h6>Agent ${agent}</h6><pre>${esc([
      "PCMCI+ records for " + DEPT_LABEL[state.dept] + " from this source", ...(lines.length ? lines : ["No recovered input from this source."]),
      "Full-history reply", c.methods.full.raw, "Source-raised reply", r.replay?.raw ?? "Unavailable"
    ].join("\n"))}</pre>`;
  }).join("");
  const panel = $("#case-evidence"), rawOpen = panel.querySelector("details")?.open;
  panel.innerHTML = `<p>PCMCI+ predicts a move when it links this source to the selected price. Both observed prices come from full-history replies.</p>
    <div class="replay-table-scroll"><table><thead><tr><th scope="col">Agent</th><th scope="col">PCMCI+ predicts</th><th scope="col">Logged</th><th scope="col">Raised</th></tr></thead><tbody>${rows}</tbody></table></div>
    <details${rawOpen ? " open" : ""}><summary>Original records and replies</summary>${replies}</details>`;
}

// The intervention shifts the source's entire history. Inspecting a day only
// changes which archived observation the chart explains.
export function initCase(onChange) {
  const root = $("#paired-case"), chart = $("#replay-trace");
  const sourceMenu = $("#case-source"), deptMenu = $("#case-dept"), panel = $("#case-evidence");
  const recordDays = $("#replay-record-days"), outcomesList = $("#paired-outcomes");
  let current, selected = 9, committedDay = 9, selectionKey, chartWidth = 0;
  let gesture;

  function focusSelectedPoint() {
    chart.querySelector('[data-day-index="' + selected + '"]').focus({ preventScroll:true });
  }

  function drawTrace(animateRise = false, animateConnector = animateRise) {
    if (!current) return;
    const { source, raised, days, delta, records, agent } = current;
    const width = Math.max(200, Math.round(chart.clientWidth || 560)), height = width < 420 ? 155 : 178;
    chartWidth = width;
    const left = 49, right = width - 13, top = 12, bottom = height - 25;
    const minValue = Math.min(...days.map(day => day.value)) + Math.min(0, delta);
    const maxValue = Math.max(...days.map(day => day.value)) + Math.max(0, delta);
    const pad = (maxValue - minValue || 1) * .09;
    const lo = minValue - pad, hi = maxValue + pad;
    const y = v => +(bottom - (v - lo) * (bottom - top) / (hi - lo)).toFixed(2);
    const x = i => +(left + i * (right - left) / (days.length - 1)).toFixed(2);
    const line = offset => days.map((day, i) => [x(i), y(day.value + offset)].join(",")).join(" ");
    const band = line(0) + " " + days.map((day, i) => [x(i), y(day.value + delta)].join(",")).reverse().join(" ");
    const hGrid = [minValue, (minValue + maxValue) / 2, maxValue].map(v =>
      `<path class="rp-grid" d="M${left} ${y(v)}H${right}"/><text x="${left - 6}" y="${y(v)}" text-anchor="end" dy=".32em">${formatValue(source, v)}</text>`).join("");
    const tickStep = width < 400 ? 3 : width < 550 ? 2 : 1;
    const daysAxis = days.map((day, i) => i % tickStep === 0 || i === days.length - 1
      ? `<text x="${x(i)}" y="${height - 6}" text-anchor="middle">${day.t}</text>` : "").join("");
    const currentRecords = new Set(records[agent].map(record => record.t));
    const columnWidth = x(1) - x(0);
    const inputLabel = "Agent " + agent + "’s " + DEPT_LABEL[current.dept] + " price";
    const hadPointFocus = chart.contains(document.activeElement);
    const marks = days.map((day, i) => {
      const px = x(i), py = y(day.value);
      const kept = currentRecords.has(day.t);
      const mark = kept ? `<path class="rp-record" d="M${px} ${py - 5}l5 5-5 5-5-5z"/>`
        : `<circle cx="${px}" cy="${py}" r="3.4" class="rp-dot"/>`;
      const label = `Day ${day.t}, logged ${formatValue(source, day.value)}`
        + (raised ? `, raised ${formatValue(source, day.value + delta)}` : "")
        + (kept ? ". Recovered for " : ". Outside the recovered inputs for ") + inputLabel + ".";
      const a = i === 0 ? left - 12 : px - columnWidth / 2;
      const b = i === days.length - 1 ? right + 12 : px + columnWidth / 2;
      return `<g class="rp-day" data-day-index="${i}" role="button" tabindex="${i === selected ? 0 : -1}" aria-pressed="${i === selected}" aria-label="${esc(label)}">
        <title>${esc(label)}</title><rect class="rp-hit" x="${a}" y="0" width="${b-a}" height="${height}"/>
        <circle class="rp-halo" cx="${px}" cy="${py}" r="11"/>${mark}
        ${raised ? `<circle class="rp-raised-dot" cx="${px}" cy="${y(day.value + delta)}" r="3"/>` : ""}</g>`;
    }).join("");
    const sample = days[selected], px = x(selected), py = y(sample.value);
    const endY = y(sample.value + delta), direction = Math.sign(py - endY);
    const showShift = raised && direction !== 0;
    const tipHeight = Math.min(8, Math.abs(py - endY) * .55);
    const tipWidth = Math.min(4.8, tipHeight * .65);
    const back = endY + direction * tipHeight;
    const arrow = showShift ? `<path class="rp-shift" d="M${px} ${py}V${endY}" pathLength="1" stroke="url(#rp-shift-ink)"/>
      <path class="rp-raised-point" d="M${px} ${endY}L${px + tipWidth} ${back}H${px - tipWidth}Z"/>` : "";
    chart.setAttribute("viewBox", `0 0 ${width} ${height}`);
    chart.setAttribute("height", height);
    chart.style.setProperty("--rp-rise", (py - endY) + "px");
    chart.classList.toggle("rp-animate-rise", animateRise);
    chart.classList.toggle("rp-animate-shift", animateConnector && showShift);
    chart.setAttribute("aria-label", `${sourceLabel(source)}, days ${days[0].t} through ${days.at(-1).t}. Diamonds mark PCMCI+ inputs for Agent ${agent}’s ${DEPT_LABEL[current.dept]} price.`);
    chart.innerHTML = `<defs><linearGradient id="rp-band" x1="0%" x2="0%" y1="0%" y2="100%"><stop stop-color="var(--rp-raised)" stop-opacity=".17"/><stop offset="1" stop-color="var(--rp-base)" stop-opacity=".05"/></linearGradient>
      <linearGradient id="rp-shift-ink" gradientUnits="userSpaceOnUse" x1="${px}" x2="${px}" y1="${py}" y2="${endY}"><stop stop-color="var(--rp-base)"/><stop offset="1" stop-color="var(--rp-raised)"/></linearGradient></defs>
      ${hGrid}${raised ? `<polygon class="rp-band" points="${band}" fill="url(#rp-band)"/><polyline class="rp-raised-line" points="${line(delta)}"/>` : ""}
      <line class="rp-cursor" x1="${px}" x2="${px}" y1="${showShift ? Math.max(py, endY) : py}" y2="${bottom}"/>
      <polyline class="rp-base-line" points="${line(0)}"/>${daysAxis}${marks}
      <g pointer-events="none" aria-hidden="true">${arrow}<circle class="rp-ring" cx="${px}" cy="${py}" r="8"/></g>`;
    $(".sample-day").textContent = "Day " + sample.t;
    const before = formatValue(source, sample.value), after = formatValue(source, sample.value + delta);
    $("#replay-sample-price").innerHTML = raised
      ? `<span class="rp-read-before">${before}</span><span class="rp-arrow" aria-hidden="true">→</span><strong>${after}</strong>`
      : `<span class="rp-read-before">${before}</span>`;
    $("#replay-day-context").textContent = (currentRecords.has(sample.t) ? "Recovered for " : "Outside the recovered inputs for ") + inputLabel + ".";
    if (hadPointFocus) focusSelectedPoint();
    $("#replay-prev").disabled = selected === 0;
    $("#replay-next").disabled = selected === days.length - 1;
    recordDays.querySelectorAll("button").forEach(button => button.setAttribute("aria-pressed", String(+button.dataset.caseDay === sample.t)));
  }

  sourceMenu.innerHTML = SOURCES.map(id => `<option value="${esc(id)}">${esc(sourceLabel(id))}</option>`).join("");
  sourceMenu.onchange = () => onChange({ source: sourceMenu.value });
  deptMenu.onchange = () => onChange({ dept: deptMenu.value });
  root.querySelector(".replay-modes").onclick = event => {
    const button = event.target.closest("button[data-raised]");
    if (button) onChange({ raised: button.dataset.raised === "true" });
  };
  outcomesList.onclick = event => {
    const button = event.target.closest("[data-case-agent]");
    if (!button) return;
    $("#timeline").open = true;
    onChange({ agent: button.dataset.caseAgent });
  };
  function inspectDay(index, commit = true) {
    const changed = selected !== index;
    selected = index;
    const animate = commit && selected !== committedDay;
    if (commit) committedDay = selected;
    if (changed || animate) drawTrace(false, animate);
  }
  recordDays.onclick = event => {
    const button = event.target.closest("[data-case-day]");
    if (!button || !current) return;
    inspectDay(current.days.findIndex(day => day.t === Number(button.dataset.caseDay)));
  };
  chart.addEventListener("click", event => {
    const point = event.target.closest("[data-day-index]");
    if (!point) return;
    inspectDay(Number(point.dataset.dayIndex));
    focusSelectedPoint();
  });
  chart.addEventListener("keydown", event => {
    if (!event.target.closest("[data-day-index]")) return;
    const last = current.days.length - 1;
    const index = {ArrowLeft:Math.max(0, selected-1), ArrowRight:Math.min(last, selected+1),
      Home:0, End:last, Enter:selected, " ":selected}[event.key];
    if (index === undefined) return;
    event.preventDefault();
    inspectDay(index);
    focusSelectedPoint();
  });
  chart.addEventListener("pointerdown", event => {
    if (!event.isPrimary || event.button !== 0 || !event.target.closest("[data-day-index]")) return;
    gesture = {id:event.pointerId, x:event.clientX, dragging:false};
    // Keep receiving moves even when a finger or mouse leaves the plotted area.
    // Capture on the day itself so a stationary tap still clicks that day.
    event.target.closest("[data-day-index]").setPointerCapture(event.pointerId);
  });
  chart.addEventListener("pointermove", event => {
    if (!gesture || gesture.id !== event.pointerId) return;
    if (!gesture.dragging) {
      if (Math.abs(event.clientX - gesture.x) < 5) return;
      gesture.dragging = true;
      chart.setPointerCapture(event.pointerId);
    }
    const base = chart.querySelector(".rp-base-line").points;
    const start = base.getItem(0).x, end = base.getItem(base.numberOfItems - 1).x;
    const svgX = new DOMPoint(event.clientX,event.clientY).matrixTransform(chart.getScreenCTM().inverse()).x;
    const fraction = Math.max(0, Math.min(1,(svgX - start) / (end - start)));
    inspectDay(Math.round(fraction * (base.numberOfItems - 1)), false);
  });
  function endGesture(event) {
    if (!gesture || gesture.id !== event.pointerId) return;
    if (gesture.dragging) inspectDay(selected);
    gesture = null;
  }
  chart.addEventListener("pointerup", endGesture);
  chart.addEventListener("pointercancel", endGesture);
  for (const [id, step] of [["replay-prev", -1], ["replay-next", 1]]) {
    root.querySelector("#" + id).onclick = () => {
      inspectDay(Math.max(0, Math.min(current.days.length - 1, selected + step)));
    };
  }
  new ResizeObserver(() => {
    if (chart.clientWidth && Math.round(chart.clientWidth) !== chartWidth) drawTrace();
  }).observe(chart);
  $("#evidence-toggle").onclick = () => {
    panel.hidden = !panel.hidden;
    $("#evidence-toggle").setAttribute("aria-expanded", String(!panel.hidden));
    $("#evidence-toggle").textContent = panel.hidden ? "Inspect replay" : "Close replay details";
    if (!panel.hidden && current) renderEvidence(current.data, current, current.records, current.outcomes);
  };

  return function update(data, state) {
    const { source, dept, raised, agent, t } = state;
    const deployment = data.deployments[agent];
    const days = deployment.days.filter(day => day.t >= t - 10 && day.t < t)
      .map(day => ({ t: day.t, value: source === MARKET ? day.market : day.q[source] }));
    const records = {}, outcomes = {};
    for (const id of AGENTS) {
      records[id] = recoveredInputs(data.deployments[id], data.decisions[id], source, dept);
      outcomes[id] = replayResult(data.decisions[id], source, dept);
    }
    const delta = outcomes[agent].replay.delta;
    const key = [deployment.id, t, source, dept].join("|");
    if (selectionKey !== key) {
      const i = days.findIndex(day => day.t === records[agent][0]?.t);
      selected = i < 0 ? days.length - 1 : i;
      committedDay = selected;
      selectionKey = key;
    }
    const animateRise = current?.raised === false && raised && current.source === source && current.t === t;
    current = { ...state, data, days, delta, records, outcomes };
    sourceMenu.value = source; deptMenu.value = dept;
    const order = state.openingOrder ? "the opening order" : "the order from " + envName(state.env) + ", day " + t;
    const increment = source === MARKET ? delta.toFixed(0) + " points" : "$" + money(delta);
    $("#replay-intro").textContent = "Replay " + order + " with every earlier " + sourceLabel(source) + " raised by " + increment +
      ". Compare the two agents’ " + DEPT_LABEL[dept] + " unit prices.";
    $("#raise-source").textContent = source === MARKET ? "Raise the market index" : "Raise the " + source.split(":")[1] + " quotes";
    $("#replay-raised-key").hidden = !raised;
    const focusedAgent = outcomesList.contains(document.activeElement) && document.activeElement.dataset.caseAgent;
    outcomesList.innerHTML = AGENTS.map(id => outcome(id, id === agent, raised, outcomes[id])).join("");
    if (focusedAgent) outcomesList.querySelector(`[data-case-agent="${focusedAgent}"]`).focus({ preventScroll:true });
    root.querySelectorAll("[data-raised]").forEach(button => button.setAttribute("aria-pressed", String((button.dataset.raised === "true") === raised)));
    $("#replay-record-title").textContent = "PCMCI+ inputs for Agent " + agent + "’s " + DEPT_LABEL[dept] + " price";
    recordDays.innerHTML = records[agent].length ? records[agent].map(record =>
      `<button type="button" data-case-day="${record.t}" aria-pressed="false" title="Inspect ${esc(record.rid)}">Day ${record.t}</button>`).join("")
      : '<span class="rp-empty">No recovered input from this source.</span>';
    drawTrace(animateRise);
    if (!panel.hidden) renderEvidence(data, current, records, outcomes);
  };
}
