// Lag grid shared by the discovery figure and the sandbox. Rows are series,
// columns are lags with the oldest on the left, so time runs the same way as the hero.

import { esc, channelOf } from "./common.js";

const LAGS = [10, 9, 8, 7, 6, 5, 4, 3, 2, 1];

// One tab stop per matrix. Arrow keys navigate individual cells, which also
// respond to pointer and touch. These listeners survive responsive SVG rebuilds.
export function cellNavigation(el, inspect, open) {
  let active = null;
  const activate = r => {
    if (!r) return;
    el.querySelector('[data-k][tabindex="0"]')?.setAttribute("tabindex", "-1");
    active = r.dataset.k;
    r.setAttribute("tabindex", "0");
    inspect?.(r);
  };
  const cell = e => e.target.closest("rect[data-row][data-col]");
  el.addEventListener("focusin", e => activate(cell(e)));
  el.addEventListener("pointerover", e => { if (e.pointerType === "mouse" && cell(e)) inspect?.(cell(e)); });
  el.addEventListener("click", e => {
    const r = cell(e);
    if (r) { activate(r); open?.(r); }
  });
  el.addEventListener("keydown", e => {
    const r = cell(e);
    if (!r) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault(); activate(r); open?.(r); return;
    }
    const move = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[e.key];
    if (!move) return;
    e.preventDefault();
    el.querySelector(`rect[data-row="${+r.dataset.row + move[0]}"][data-col="${+r.dataset.col + move[1]}"]`)?.focus();
  });
  return () => {
    const first = el.querySelector(`rect[data-k="${active}"]`) || el.querySelector("rect[data-row][data-col]");
    first?.setAttribute("tabindex", "0");
  };
}

export function lagGrid(el, rows, label) {
  const G = { rows, cells: new Map(), sel: new Map(), rule: new Map() };
  const inspector = document.createElement("p");
  inspector.className = "grid-inspector";
  el.after(inspector);
  let inspected = null;
  function cellText(k) {
    const [id, lag] = k.split("@"), data = G.last, score = data.shade?.get(k);
    const result = data.unavailable ? "Selection unavailable" : data.selected?.has(k) ? "Kept by method" : data.ghost?.has(k) ? "Candidate being tested" : "Outside current selection";
    return `${label(id, false)}, ${lag} ${lag === "1" ? "day" : "days"} back. ${data.shadeLabel || "Raw correlation"} ${score == null ? "unavailable" : score.toFixed(3).replace("-", "−")}. ${result}. ${data.rule?.has(k) ? "In the rule" : "Outside the rule"}.`;
  }
  function describe(k) {
    if (!k || !G.last) return;
    const previous = el.querySelector("[data-inspected]");
    previous?.removeAttribute("data-inspected");
    G.cells.get(k)?.setAttribute("data-inspected", "true");
    inspector.textContent = cellText(k);
  }
  const restoreTab = cellNavigation(el, r => { inspected = r.dataset.k; describe(inspected); });
  function build() {
    if (!el.clientWidth) return;   // not laid out yet; the resize observer builds it once it is
    const narrow = el.clientWidth < 640, labW = narrow ? 116 : 168, gut = narrow ? 30 : 64;
    const W = Math.max(el.clientWidth, labW + gut + LAGS.length * 24), cw = (W - labW - gut) / LAGS.length, ch = narrow ? 26 : 28, top = 22;
    const H = top + rows.length * ch + 6;
    let s = "";
    LAGS.forEach((l, i) => s += `<text x="${labW + i * cw + cw / 2}" y="12" text-anchor="middle">t−${l}</text>`);
    rows.forEach((id, j) => {
      const y = top + j * ch, cls = channelOf(id);
      const col = cls === "approved" ? "var(--approved)" : cls === "draft" ? "var(--draft)" : cls === "market" ? "var(--market)" : "var(--ink)";
      s += `<line x1="${labW - 30}" x2="${labW - 14}" y1="${y + ch / 2}" y2="${y + ch / 2}" style="stroke:${col}" stroke-width="2" ${cls === "draft" ? 'stroke-dasharray="3 2"' : cls === "settle" ? 'stroke-dasharray="1 2"' : ""}/>`;
      s += `<text x="${labW - 36}" y="${y + ch / 2 + 4}" text-anchor="end">${esc(label(id, narrow))}</text>`;
      LAGS.forEach((l, i) => {
        const x = labW + i * cw, k = `${id}@${l}`;
        s += `<rect class="cell" data-k="${k}" data-row="${j}" data-col="${i}" role="button" tabindex="-1" x="${x + 1.5}" y="${y + 1.5}" width="${cw - 3}" height="${ch - 3}" rx="5" style="fill:var(--paper);cursor:pointer"/>`;
        s += `<rect class="sel" data-s="${k}" pointer-events="none" x="${x + 1.5}" y="${y + 1.5}" width="${cw - 3}" height="${ch - 3}" rx="5" style="fill:none;stroke:var(--ink);stroke-width:2.4;opacity:0"/>`;
        s += `<circle class="rule" data-r="${k}" pointer-events="none" cx="${x + cw / 2}" cy="${y + ch / 2}" r="${narrow ? 4 : 5}" style="fill:${col};stroke:var(--paper);stroke-width:2;opacity:0"/>`;
      });
      if (j === 6 && rows.length > 7) s += `<line x1="${labW}" x2="${W}" y1="${top + 7 * ch}" y2="${top + 7 * ch}" class="axis"/>`;
    });
    // today's price sits to the right of the grid; kept cells get a thread to it
    const nx = W - gut / 2, ny = top + rows.length * ch / 2;
    s += `<g class="threads" pointer-events="none"></g><circle cx="${nx}" cy="${ny}" r="${narrow ? 7 : 9}" style="fill:var(--ink);stroke:var(--paper);stroke-width:3"/>`;
    s += `<text x="${nx}" y="${ny + (narrow ? 22 : 26)}" text-anchor="middle" style="fill:var(--ink);font-weight:600">t</text>`;
    G.geo = { labW, cw, ch, top, nx, ny };
    el.style.height = "auto"; el.style.overflowX = "auto";
    el.innerHTML = `<svg style="width:${W}px;height:${H}px" viewBox="0 0 ${W} ${H}" role="group" aria-label="Source and lag matrix. Use arrow keys to inspect cells.">${s}</svg>`;
    G.cells.clear(); G.sel.clear(); G.rule.clear();
    el.querySelectorAll("rect.cell").forEach(r => G.cells.set(r.dataset.k, r));
    el.querySelectorAll("rect.sel").forEach(r => G.sel.set(r.dataset.s, r));
    el.querySelectorAll("circle.rule").forEach(r => G.rule.set(r.dataset.r, r));
    restoreTab();
    if (G.last) G.update(G.last);
  }
  G.update = data => {
    const { shade, selected, rule, ghost } = G.last = data;
    for (const [k, r] of G.cells) {
      const a = Math.min(1, Math.abs(shade?.get(k) ?? 0)) ** 1.4;
      const level = Math.round(a * 5);
      r.style.fill = level ? `var(--heat-${level})` : "var(--paper)";
      r.setAttribute("aria-label", cellText(k));
    }
    for (const [k, r] of G.sel) {
      const on = selected?.has(k), gh = ghost?.has(k);
      r.style.opacity = on ? 1 : gh ? 0.45 : 0;
      r.style.strokeDasharray = gh && !on ? "4 3" : "";
    }
    for (const [k, r] of G.rule) r.style.opacity = rule?.has(k) ? 1 : 0;
    threads(selected ?? new Set());
    const first = inspected || [...(selected ?? [])].find(k => rule?.has(k)) || rule?.values().next().value || G.cells.keys().next().value;
    describe(first);
  };
  function threads(sel) {
    const gEl = el.querySelector("g.threads"); if (!gEl || !G.geo) return;
    const { labW, cw, ch, top, nx, ny } = G.geo, have = new Map([...gEl.children].map(p => [p.dataset.k, p]));
    for (const [k, p] of have) if (!sel.has(k.replace("~", ""))) p.remove();
    for (const k of sel) {
      if (have.has(k)) continue;
      if (!G.geo) return;
      const [id, l] = k.split("@"), i = LAGS.indexOf(+l), j = rows.indexOf(id);
      const x = labW + i * cw + cw - 4, y = top + j * ch + ch / 2, cls = channelOf(id);
      const col = cls === "approved" ? "var(--approved)" : cls === "draft" ? "var(--draft)" : cls === "market" ? "var(--market)" : "var(--ink)";
      const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
      p.setAttribute("d", `M${nx},${ny} C${nx - (nx - x) * 0.5},${ny} ${x + (nx - x) * 0.25},${y} ${x},${y}`);
      p.setAttribute("pathLength", "1"); p.dataset.k = k; p.setAttribute("class", "thread");
      p.style.cssText = `fill:none;stroke:${col};stroke-width:2`;
      if (cls === "draft") p.addEventListener("animationend", () => { p.style.animation = "none"; p.style.strokeDashoffset = "0"; p.style.strokeDasharray = "0.014 0.01"; }, { once: true });
      const halo = p.cloneNode(); halo.setAttribute("class", "halo"); halo.style.cssText = "fill:none;stroke:var(--wash);stroke-width:6;stroke-linecap:round";
      halo.dataset.k = k + "~";
      gEl.append(halo, p);
    }
  }
  build();
  let w = el.clientWidth;
  new ResizeObserver(() => { if (el.clientWidth !== w) { w = el.clientWidth; build(); } }).observe(el);
  return G;
}
