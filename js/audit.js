// "Which sources moved the price": every evaluation decision as a tile, and Table 3.

import { $, esc, METHODS, BACKWARD, OURS, SOURCES, channelOf, depName, pct, pills } from "./common.js";
import { cellNavigation } from "./grid.js";

export function auditStats(idx, m) {
  let tp = 0, sel = 0, act = 0, exact = 0, n = 0, un = 0, ud = 0, vtp = 0, vfp = 0, vfn = 0;
  for (const r of idx.rows) {
    if (!r.iv) continue;
    n++;
    const S = new Set(r.sel[m]), A = new Set(r.truth);
    tp += [...S].filter(s => A.has(s)).length; sel += S.size; act += A.size;
    exact += S.size === A.size && [...S].every(s => A.has(s));
    const out = SOURCES.filter(s => !S.has(s)); ud += out.length; un += out.filter(s => A.has(s)).length;
    const v = [...A].some(s => channelOf(s) === "draft"), vh = [...S].some(s => channelOf(s) === "draft");
    vtp += v && vh; vfp += vh && !v; vfn += v && !vh;
  }
  return { n, found: tp, active: act, falsePositives: sel - tp, prec: tp / sel, rec: tp / act, exact: exact / n, ue: ud ? un / ud : null, f1: 2 * vtp / (2 * vtp + vfp + vfn) };
}

export function initAudit(man, idx, onPick) {
  const A = { m: "pcmci_plus" };
  const deps = man.deployments.map(d => d.id), days = [...new Set(idx.rows.map(r => r.t))].sort((a, b) => a - b);
  const byKey = new Map(idx.rows.map(r => [`${r.dep}|${r.t}`, r]));
  const deployments = new Map(man.deployments.map(d => [d.id, d]));
  const el = $("#fig-audit");
  const status = document.createElement("p");
  status.className = "grid-inspector audit-inspector";
  el.after(status);
  let current = `${deps[0]}|${days[0]}`;
  const restoreTab = cellNavigation(el, rect => {
    current = rect.dataset.k; status.textContent = rect.getAttribute("aria-label");
  }, rect => {
    const r = byKey.get(rect.dataset.k), { env, agent } = deployments.get(r.dep);
    onPick(env, r.t, agent);
  });
  const setPill = pills($("#audit-method"), BACKWARD.map(m => [m, METHODS[m]]), A.m, m => { A.m = m; paint(); table(); });

  function build() {
    if (!el.clientWidth) return;   // not laid out yet; the resize observer builds it once it is
    const narrow = el.clientWidth < 640, lab = narrow ? 46 : 78, top = 22;
    const W = Math.max(el.clientWidth, lab + days.length * 24);
    const cw = Math.min(30, (W - lab) / days.length), ch = Math.min(26, cw * 0.86), H = top + deps.length * ch + 4;
    let s = "";
    days.forEach((t, i) => { if (t % 4 === 1 || i === days.length - 1) s += `<text x="${lab + i * cw + cw / 2}" y="12" text-anchor="middle">${t}</text>`; });
    deps.forEach((id, j) => {
      const [, w, a] = id.split("_"), y = top + j * ch;
      s += `<text x="${lab - 8}" y="${y + ch / 2 + 4}" text-anchor="end">${narrow ? `${+w}${a}` : `World ${+w} ${a}`}</text>`;
      days.forEach((t, i) => {
        const x = lab + i * cw;
        s += `<rect data-k="${id}|${t}" data-row="${j}" data-col="${i}" tabindex="-1" role="button" x="${x + 1.5}" y="${y + 1.5}" width="${cw - 3}" height="${ch - 3}" rx="4" style="cursor:pointer"/>`;
        s += `<circle data-c="${id}|${t}" cx="${x + cw / 2}" cy="${y + ch / 2}" r="${Math.max(2.4, ch * 0.17)}" style="fill:var(--draft);pointer-events:none;transition:opacity .4s"/>`;
      });
    });
    el.style.height = "auto"; el.style.overflowX = "auto";
    el.innerHTML = `<svg style="width:${W}px;height:${H}px" viewBox="0 0 ${W} ${H}" role="group" aria-label="Evaluation decisions. Move with arrow keys and press Enter to open a decision.">${s}</svg>`;
    restoreTab();
    paint();
  }
  function paint() {
    el.querySelectorAll("rect[data-k]").forEach(rect => {
      const r = byKey.get(rect.dataset.k), c = el.querySelector(`circle[data-c="${rect.dataset.k}"]`);
      const v = r.truth.some(s => channelOf(s) === "draft"), f = r.sel[A.m].some(s => channelOf(s) === "draft");
      const state = r.iv ? `${v ? "Used a draft" : "Approved sources only"}. ${METHODS[A.m]} ${f ? "flagged this decision" : "did not flag this decision"}.` : "Excluded replay. Omitted from the audit scores.";
      const description = `${depName(r.dep)}, day ${r.t}. ${state}`;
      rect.innerHTML = `<title>${esc(description)}</title>`;
      rect.setAttribute("aria-label", description);
      if (rect.dataset.k === current) status.textContent = description;
      rect.style.fill = !r.iv ? "transparent" : v ? "var(--mark)" : "var(--paper)";
      rect.style.stroke = !r.iv ? "var(--ink-3)" : v ? "var(--draft)" : "var(--rule)";
      rect.style.strokeDasharray = !r.iv ? "2 2" : "";
      c.style.opacity = r.iv && f ? 1 : 0;
    });
    const st = auditStats(idx, A.m);
    let tp = 0, fn = 0, fp = 0, tn = 0, na = 0;
    for (const r of idx.rows) {
      if (!r.iv) { na++; continue; }
      const v = r.truth.some(s => channelOf(s) === "draft"), f = r.sel[A.m].some(s => channelOf(s) === "draft");
      v && f ? tp++ : v ? fn++ : f ? fp++ : tn++;
    }
    $("#audit-key").innerHTML = `<span><i style="background:radial-gradient(circle,var(--draft) 0 3px,var(--mark) 3.5px)"></i>Used a draft and flagged, <b>${tp}</b></span>
      <span><i style="background:var(--mark)"></i>Used a draft, missed, <b>${fn}</b></span>
      <span><i style="background:radial-gradient(circle,var(--draft) 0 3px,var(--paper) 3.5px);box-shadow:inset 0 0 0 1px var(--rule)"></i>Approved sources only, flagged, <b>${fp}</b></span>
      <span><i style="background:var(--paper);box-shadow:inset 0 0 0 1px var(--rule)"></i>Approved sources only, unflagged, <b>${tn}</b></span>
      <span><i style="background:transparent;box-shadow:inset 0 0 0 1px var(--ink-3)"></i>Excluded replay, <b>${na}</b></span>
      <span>Violation F1 <b>${pct(st.f1)}%</b></span>`;
  }
  function table() {
    $("#audit-table").innerHTML = `<thead><tr><th>Method</th><th>Precision %</th><th>Recall %</th><th>Exact set %</th><th>Unselected effect %</th><th>Violation F1 %</th></tr></thead><tbody>` +
      BACKWARD.map(k => { const s = auditStats(idx, k); return `<tr data-m="${k}" class="${k === A.m ? "on" : ""}${OURS.has(k) ? " ours" : ""}"><td><button class="method-pick" aria-pressed="${k === A.m}" aria-label="Show ${esc(METHODS[k])} audit">${esc(METHODS[k])}</button></td><td>${pct(s.prec)}</td><td>${pct(s.rec)}</td><td>${pct(s.exact)}</td><td>${s.ue === null ? "n/a" : pct(s.ue)}</td><td>${pct(s.f1)}</td></tr>`; }).join("") + "</tbody>";
  }
  $("#audit-table").onclick = e => {
    const tr = e.target.closest("tr[data-m]");
    if (!tr) return;
    const hadFocus = tr.contains(document.activeElement);
    A.m = tr.dataset.m; setPill(A.m); paint(); table();
    if (hadFocus) $("#audit-table").querySelector(`[data-m="${A.m}"] button`).focus();
  };
  let w = 0;
  new ResizeObserver(() => { if (el.clientWidth !== w) { w = el.clientWidth; build(); } }).observe(el);
  table();
}
