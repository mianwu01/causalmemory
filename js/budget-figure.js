import { METHODS, esc, fmtTok, pct } from "./common.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const meanTokens = v => v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function initBudgetFigure(sweep, idx) {
  const figure = document.getElementById("budget-explorer");
  const plot = figure.querySelector("#fig-budget");
  const slider = figure.querySelector("#budget-slider");
  const capMenu = figure.querySelector(".budget-data select");
  const selectors = [figure.querySelector("#budget-first"), figure.querySelector("#budget-second")];
  const methods = Object.keys(sweep.methods), caps = [0, ...sweep.budgets];
  const count = idx.rows.length, tokenField = idx.fields.indexOf("history_tokens");
  const coverage = new Map(methods.map(name => {
    const frequencies = new Map();
    for (const row of idx.rows) {
      const cost = row.m[name][tokenField];
      if (Number.isFinite(cost)) frequencies.set(cost, (frequencies.get(cost) || 0) + 1);
    }
    let total = 0;
    const steps = [...frequencies].sort(([a], [b]) => a - b).map(([cost, n]) => ({cost, fit: total += n}));
    return [name, {steps, fits: caps.map(cap => steps.findLast(s => s.cost <= cap)?.fit ?? 0)}];
  }));
  figure.querySelector(".budget-fit-total").textContent = fmtTok(count);
  const samples = new Map(methods.map(name => {
    const s = sweep.methods[name];
    // Zero is an input on the instrument. The archive has no row at that cap.
    return [name, [null, ...sweep.budgets.map((cap,i) => ({cap, count:s.n[i], fidelity:s.fidelity[i], tokens:s.tokens[i]}))]];
  }));
  const groups = ["budget-series-a", "budget-series-b"];
  let index = 0, axis = "coverage", selected = ["grace", "pcmci_plus"], graph = null;
  slider.max = String(caps.length - 1);
  figure.querySelector(".budget-limits span:last-child").textContent = fmtTok(caps.at(-1)) + " tokens";
  capMenu.innerHTML = caps.map(cap => `<option value="${cap}">${fmtTok(cap)} tokens</option>`).join("");
  const options = methods.map(name => `<option value="${esc(name)}">${esc(METHODS[name])}</option>`).join("");
  selectors.forEach((el,lane) => {
    el.innerHTML = options;
    el.value = selected[lane];
    el.onchange = () => {
      if (el.value === selected[1 - lane]) {
        selected[1 - lane] = selected[lane];
        selectors[1 - lane].value = selected[1 - lane];
      }
      selected[lane] = el.value;
      draw(); showSelection();
    };
  });

  function cells(name, withBar = false) {
    const point = samples.get(name)[index];
    const fit = coverage.get(name).fits[index];
    const bar = withBar ? `<span class="budget-fit-track" aria-hidden="true"><b style="transform:scaleX(${fit / count})"></b></span>` : "";
    const fidelity = !point ? "—" : point.fidelity === null ? "Unreported" : pct(point.fidelity) + "%";
    const tokens = !point ? "—" : point.tokens === null ? "Unreported" : meanTokens(point.tokens);
    return `<td data-metric="Prompts that fit">${fit} / ${count}${bar}</td><td data-metric="Fidelity">${fidelity}</td><td data-metric="Mean tokens read">${tokens}</td><td data-metric="Sweep decisions">${point ? point.count : "—"}</td>`;
  }

  function showSelection() {
    const cap = caps[index];
    slider.value = String(index);
    slider.setAttribute("aria-valuetext", `${fmtTok(cap)} history tokens${index || axis === "coverage" ? "" : ", fidelity unmeasured"}`);
    capMenu.value = String(cap);
    figure.querySelector("#budget-output").textContent = `${fmtTok(cap)} tokens`;
    const missing = selected.filter(n => samples.get(n)[index]?.fidelity === null);
    let note = index === 0
      ? `The archive begins at ${fmtTok(caps[1])} tokens and contains no zero-budget run.`
      : missing.length
        ? `At the ${fmtTok(cap)}-token cap, the archive gives a decision count for ${missing.map(n => METHODS[n]).join(" and ")} and leaves fidelity and mean tokens unreported.`
        : `At the ${fmtTok(cap)}-token cap, ${selected.map(n => {
          const p = samples.get(n)[index];
          return `${METHODS[n]} matched ${Math.round(p.fidelity * p.count)} of ${p.count} decisions`;
        }).join(" and ")}.`;
    if (axis === "coverage") {
      const fits = selected.map(n => coverage.get(n).fits[index]);
      note = fits[0] === fits[1]
        ? `${fits[0]} of ${count} archived prompts fit for each method.`
        : selected.map((n, i) => `${METHODS[n]} fits ${fits[i]} of ${count}`).join(" and ") + " archived prompts.";
      if (!index) {
        const first = selected.map(n => ({name: METHODS[n], cost: coverage.get(n).steps[0]?.cost}))
          .filter(s => Number.isFinite(s.cost)).sort((a, b) => a.cost - b.cost);
        if (first.length) note += " The first prompts fit at " + first.map(s => `${fmtTok(s.cost)} tokens for ${s.name}`).join(" and ") + ".";
      }
    } else if (axis === "actual" && index > 0) {
      for (const name of selected) {
        const p = samples.get(name)[index];
        if (p.tokens === null || p.fidelity === null) continue;
        const count = samples.get(name).filter(q => q && q.tokens === p.tokens && q.fidelity === p.fidelity).length;
        if (count > 1) note += ` For ${METHODS[name]}, ${count} measured budgets coincide at this point.`;
      }
    }
    figure.querySelector("#cap-budget").textContent = note;
    figure.querySelector(".budget-readings tbody").innerHTML = selected.map((n,i) =>
      `<tr class="${groups[i]}"><th scope="row"><i aria-hidden="true"></i>${esc(METHODS[n])}</th>${cells(n,true)}</tr>`).join("");
    figure.querySelector(".budget-data tbody").innerHTML = methods.map(n =>
      `<tr><th scope="row">${esc(METHODS[n])}</th>${cells(n)}</tr>`).join("");
    if (!graph) return;
    if (axis !== "actual") {
      plot.querySelector(".budget-cursor").style.transform = `translateX(${graph.capX(index)}px)`;
      plot.querySelector(".budget-reveal").style.width = Math.max(0, graph.capX(index) - graph.capX(0)) + "px";
    }
    plot.querySelectorAll("[data-budget-indices]").forEach(node => {
      const positions = node.dataset.budgetIndices.split(",").map(Number);
      const on = positions.includes(index);
      node.classList.toggle("is-current", on);
      node.classList.toggle("is-future", axis !== "actual" && positions[0] > index);
      node.setAttribute("aria-pressed", String(on));
    });
  }

  function setIndex(value) {
    if (value < 0 || value >= caps.length || !Number.isInteger(value)) return;
    index = value;
    showSelection();
  }
  slider.oninput = () => setIndex(+slider.value);
  capMenu.onchange = () => setIndex(caps.indexOf(+capMenu.value));
  figure.querySelector(".budget-axis").onchange = e => {
    axis = e.target.value;
    const questions = {
      coverage: ["How many prompts fit?", "A token is a small piece of text. Move the budget slider to see how many of the 384 recorded inputs fit."],
      cap: ["How often does the agent make the same decision?", "Choose a budget. The graph shows how often each method reproduced the decision made with the full history."],
      actual: ["How much history did the agent actually read?", "Compare matching decisions against the average number of tokens the method used. A method can use less than its budget."]
    };
    const [title, explanation] = questions[axis];
    figure.querySelector("#budget-title").textContent = title;
    figure.querySelector("#budget-explanation").textContent = explanation;
    draw(); showSelection();
  };

  function draw() {
    const W = plot.clientWidth;
    if (!W) return;
    const narrow = W < 520, H = narrow ? 218 : 260;
    const left = narrow ? 40 : 48, right = W - (narrow ? 20 : 30);
    const top = 25, bottom = H - 45;
    // Give each public cap its own tick. Within each interval a recorded
    // prompt cost has a linear position, including between zero and 128.
    const capX = i => left + i * (right - left) / (caps.length - 1);
    const costX = cost => {
      const i = caps.findIndex(cap => cap >= cost);
      return i <= 0 ? left : capX(i - 1 + (cost - caps[i - 1]) / (caps[i] - caps[i - 1]));
    };
    const valid = [...samples.values()].flat().filter(p => p && p.tokens > 0 && p.fidelity !== null);
    const lo = Math.log(Math.min(...valid.map(p => p.tokens)) * .88);
    const hi = Math.log(Math.max(...valid.map(p => p.tokens)) * 1.16);
    const meanX = v => left + (Math.log(v) - lo) / (hi - lo) * (right - left);
    const y = f => bottom - f * (bottom - top);
    graph = { capX };
    const out = [];
    const label = axis === "actual" ? "Mean history tokens read (log scale)" : "History budget (tokens, doubling from 128)";
    const measure = axis === "coverage" ? `% of prompts that fit (n = ${count})` : "Decision fidelity";
    out.push(`<text x="${left}" y="12" class="budget-axis-label">${measure}</text>`);
    for (const f of [0, .25, .5, .75, 1]) {
      out.push(`<line class="budget-gridline" x1="${left}" x2="${right}" y1="${y(f)}" y2="${y(f)}"/><text class="budget-tick" x="${left - 7}" y="${y(f) + 4}" text-anchor="end">${f * 100}%</text>`);
    }
    const ticks = axis === "actual"
      ? (narrow ? [128, 1024, 8192, 32768] : [128, 512, 2048, 8192, 32768]).map(v => [v, meanX(v)])
      : caps.map((cap,i) => [cap, capX(i)]).filter((_,i) => !narrow || i === 0 || i === 3 || i === 6 || i === caps.length - 1);
    for (const [v,px] of ticks) out.push(`<text class="budget-tick" x="${px}" y="${bottom + 19}" text-anchor="${v === caps.at(-1) ? "end" : "middle"}">${fmtTok(v)}</text>`);
    out.push(`<text class="budget-axis-label" x="${(right + left) / 2}" y="${H - 2}" text-anchor="middle">${label}</text>`);
    if (axis !== "actual") {
      out.push(`<defs><clipPath id="budget-curve-window" clipPathUnits="userSpaceOnUse"><rect class="budget-reveal" x="${left}" y="${top - 6}" height="${bottom - top + 12}" style="width:${capX(index) - left}px"/></clipPath></defs>`);
      out.push(`<line class="budget-cursor" x1="0" x2="0" y1="${top - 3}" y2="${bottom + 4}" style="transform:translateX(${capX(index)}px)"/>`);
    }
    const markers = [], firstLaneNodes = new Set();
    selected.forEach((name,lane) => {
      out.push(`<g class="${groups[lane]}">`);
      const points = samples.get(name), {steps, fits} = coverage.get(name), nodes = new Map();
      function addNode(px, py, i) {
        const key = px + "," + py;
        if (!nodes.has(key)) nodes.set(key, {px, py, indices: []});
        nodes.get(key).indices.push(i);
      }
      const paths = [];
      if (axis === "coverage") {
        let d = `M${left},${y(fits[0] / count)}`;
        for (const {cost, fit} of steps) {
          if (cost <= 0 || cost > caps.at(-1)) continue;
          d += `H${costX(cost)}V${y(fit / count)}`;
        }
        paths.push(d + `H${right}`);
        caps.forEach((cap,i) => addNode(capX(i), y(fits[i] / count), i));
      } else {
        let d = "";
        points.forEach((p,i) => {
          if (!p || p.fidelity === null || p.tokens === null) {
            if (d) paths.push(d);
            d = ""; return;
          }
          const px = axis === "cap" ? capX(i) : meanX(p.tokens), py = y(p.fidelity);
          d += (d ? "L" : "M") + px + "," + py;
          addNode(px, py, i);
        });
        if (d) paths.push(d);
      }
      for (const d of paths) {
        if (axis !== "actual") out.push(`<path class="budget-line budget-context" d="${d}"/>`);
        out.push(`<path class="budget-line" d="${d}"${axis === "actual" ? "" : ' clip-path="url(#budget-curve-window)"'}/>`);
      }
      out.push("</g>");
      markers.push(`<g class="${groups[lane]}">`);
      for (const [key, {px,py,indices}] of nodes) {
        const i = indices[0], p = points[i];
        const capsLabel = indices.length === 1 ? `${fmtTok(caps[i])}-token cap` : `caps ${indices.map(k => fmtTok(caps[k])).join(", ")}`;
        const value = axis === "coverage" ? `${fits[i]} of ${count} prompts fit (${pct(fits[i] / count)}%)`
          : `${pct(p.fidelity)}% fidelity, ${meanTokens(p.tokens)} mean tokens, ${p.count} decisions`;
        const title = `${METHODS[name]}, ${capsLabel}, ${value}`;
        const radius = firstLaneNodes.has(key) ? 3.1 : 5.1;
        const shape = lane === 0 ? '<circle class="budget-point" r="5.2"/>' : `<path class="budget-point" d="M0 ${-radius} ${radius} 0 0 ${radius} ${-radius} 0Z"/>`;
        if (lane === 0) firstLaneNodes.add(key);
        markers.push(`<g class="budget-node" data-budget-indices="${indices}" data-method="${name}" role="button" tabindex="0" aria-label="${esc(title)}" transform="translate(${px},${py})"><title>${esc(title)}</title><circle class="budget-hit" r="12"/><circle class="budget-ring" r="8"/>${shape}</g>`);
      }
      markers.push("</g>");
    });
    out.push(...markers);
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    svg.setAttribute("role", "group");
    svg.setAttribute("aria-label", `${measure} by ${label} for ${selected.map(n=>METHODS[n]).join(" and ")}. Select a point to inspect its budget.`);
    svg.style.height = H + "px";
    svg.innerHTML = out.join("");
    plot.replaceChildren(svg);
  }

  function selectNode(node) {
    if (!node) return;
    const indices = node.dataset.budgetIndices.split(",").map(Number);
    setIndex(indices.includes(index) ? index : indices[0]);
  }
  plot.onclick = e => selectNode(e.target.closest("[data-budget-indices]"));
  plot.onkeydown = e => {
    const node = e.target.closest("[data-budget-indices]");
    if (node && (e.key === " " || e.key === "Enter")) { e.preventDefault(); selectNode(node); }
  };
  let width = -1;
  new ResizeObserver(() => {
    if (width === plot.clientWidth) return;
    width = plot.clientWidth; draw(); showSelection();
  }).observe(plot);
  draw(); showSelection();
}
