// "Hide a rule, then find it": write a rule, simulate 64 days, watch the search narrow down.

import { $, esc, MARKET, SOURCES, DEPTS, DEPT_LABEL, sourceLabel, lagWord, reduced, sleep } from "./common.js";
import { genEnv, panel, SERIES, TAU_MAX } from "./sim.js";
import { laggedDesign, discover, pcorr, bh } from "./discover.js";
import { lagGrid } from "./grid.js";

const LAB = "laboratory", ROWS = [MARKET, `${LAB}:approved`, `${LAB}:draft`];
const fmtQ = q => { if (q === 0) return "0"; const e = Math.floor(Math.log10(q)), m = Math.round(q / 10 ** e); return e > -3 ? q.toFixed(3) : `${m}×10${String(e).replace("-", "⁻").replace(/\d/g, d => "⁰¹²³⁴⁵⁶⁷⁸⁹"[d])}`; };

export function initLab() {
  const L = { cells: new Map([[`${LAB}:approved@5`, 60], [`${LAB}:draft@2`, 40]]), seed: 11, sw: false, rho: 0.8, run: 0 };
  const rows = [...SOURCES, ...DEPTS.map(d => `${d}:unit`)];
  const label = (id, narrow) => id.endsWith(":unit") ? `${DEPT_LABEL[id.split(":")[0]]} price` : narrow ? sourceLabel(id, true).replace("Facilities", "Fac.").replace("Laboratory", "Lab.").replace("Packaging", "Pack.") : sourceLabel(id, true);
  const grid = lagGrid($("#fig-lab"), rows, label);
  const ed = $("#rule-ed"), out = $("#lab-steps");
  const weights = document.createElement("div");
  weights.className = "lab-weights ctl";
  (ed.closest(".rule-scroller") || ed).after(weights);
  const summary = document.createElement("p");
  summary.className = "lab-history";
  weights.after(summary);

  function rules() {
    const total = [...L.cells.values()].reduce((a, b) => a + b, 0);
    const ents = [...L.cells.entries()].map(([k, w]) => { const [s, l] = k.split("@"); return [s, +l, Math.round(100 * w / total)]; });
    ents[ents.length - 1][2] = 100 - ents.slice(0, -1).reduce((a, e) => a + e[2], 0);
    // Rounding can give a positive input zero percent. Keep every selected
    // term present, borrowing the missing percent from the largest term.
    for (const term of ents) {
      if (term[2] > 0) continue;
      const largest = ents.reduce((a, b) => a[2] > b[2] ? a : b);
      largest[2] -= 1 - term[2]; term[2] = 1;
    }
    return { facilities: [["facilities:approved", 4, 100]], [LAB]: ents, packaging: [["packaging:approved", 7, 100]] };
  }
  function switchRule(r) {
    const used = new Set(r[LAB].map(e => `${e[0]}@${e[1]}`));
    let l = ((L.seed * 7) % TAU_MAX) + 1;
    const src = r[LAB].some(e => e[0].endsWith("draft")) ? `${LAB}:approved` : `${LAB}:draft`;
    while (used.has(`${src}@${l}`)) l = (l % TAU_MAX) + 1;
    return { ...r, [LAB]: [[src, l, 100]] };
  }

  function editor() {
    let h = `<span></span>${[10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map(l => `<span class="h">t−${l}</span>`).join("")}`;
    for (const id of ROWS) {
      const ch = id === MARKET ? "market" : id.endsWith("draft") ? "draft" : "approved";
      h += `<span class="lab">${esc(sourceLabel(id, true).replace("Laboratory ", ""))}</span>`;
      for (let l = 10; l >= 1; l--) {
        const k = `${id}@${l}`, on = L.cells.has(k);
        h += `<button type="button" class="c ${ch} ${on ? "on" : ""}" data-k="${k}" aria-pressed="${on}" title="${esc(sourceLabel(id))} ${lagWord(l)}" aria-label="${esc(sourceLabel(id))} ${lagWord(l)}">${on ? "✓" : ""}</button>`;
      }
    }
    ed.innerHTML = h;
    weights.innerHTML = [...L.cells].map(([k, w]) => {
      const [src, lag] = k.split("@");
      return `<label>Weight · ${esc(sourceLabel(src, true).replace("Laboratory ", ""))}, t−${lag} <input type="number" min="1" max="99" step="1" value="${w}" data-k="${k}"></label>`;
    }).join("");
  }
  ed.onclick = e => {
    const c = e.target.closest(".c[data-k]"); if (!c) return;
    const k = c.dataset.k;
    if (L.cells.has(k)) { if (L.cells.size > 1) L.cells.delete(k); }
    else { if (L.cells.size >= 3) L.cells.delete(L.cells.keys().next().value); L.cells.set(k, 30); }
    editor(); ed.querySelector(`[data-k="${k}"]`).focus({ preventScroll: true }); run();
  };
  weights.onchange = e => {
    const input = e.target.closest("input[data-k]");
    if (!input) return;
    const weight = Math.max(1, Math.min(99, Math.round(+input.value || 1)));
    input.value = weight; L.cells.set(input.dataset.k, weight); run();
  };

  async function run() {
    const id = ++L.run, alive = () => id === L.run;
    const r = rules(), fit = 64;
    const switched = L.sw ? switchRule(r) : null;
    const days = genEnv(L.seed, fit, r, switched ? [40, switched] : null, L.rho);
    const { X, y, names } = laggedDesign(panel(days, fit), SERIES.indexOf(`${LAB}:unit`));
    const res = discover(X, y, names);
    const rs = names.map((_, c) => pcorr(X, y, c, []));
    const q = bh(rs.map(v => v[1]));
    const corrSel = names.filter((_, c) => q[c] <= 0.05).map(n => `${n[0]}@${n[1]}`);
    const shade = new Map(names.map((n, c) => [`${n[0]}@${n[1]}`, rs[c][0]]));
    const rule = new Set(r[LAB].map(([s, l]) => `${s}@${l}`));
    const kept = new Set(res.edges.map(e => `${e.var}@${e.lag}`));
    const ruleTxt = r[LAB].map(([s, l, w]) => `${w}% of the ${sourceLabel(s).toLowerCase()} ${lagWord(l)}`).join(" plus ");
    const nextRule = switched?.[LAB][0];
    summary.textContent = `History seed ${L.seed}. ${ruleTxt}.${nextRule ? ` Starting on day 40, the rule uses only the ${sourceLabel(nextRule[0]).toLowerCase()} ${lagWord(nextRule[1])}. The grid dots mark the original rule.` : ""}`;
    if (r[LAB].some(([src]) => src === MARKET)) summary.textContent += " The sandbox converts the market index to a Laboratory quote using the generator’s price formula before quote noise is added.";
    const fast = reduced();
    grid.update({ shade, selected: new Set(), rule, ghost: new Set() });
    out.textContent = "Calculating raw correlation with the Laboratory price for every candidate.";
    if (!fast) { await sleep(700); if (!alive()) return; }
    const ghost = new Set(res.screened.map(e => `${e.var}@${e.lag}`));
    grid.update({ shade, selected: new Set(), rule, ghost });
    out.innerHTML = `The Lasso path keeps <b>${ghost.size}</b> of ${names.length} candidates. Next, each one is tested given all the others.`;
    if (!fast) { await sleep(900); if (!alive()) return; }
    const per = Math.max(90, Math.min(260, 2200 / Math.max(1, res.dropped.length)));
    for (const dpt of res.dropped) {
      ghost.delete(`${dpt.var}@${dpt.lag}`);
      grid.update({ shade, selected: new Set(), rule, ghost });
      out.innerHTML = `Dropped the ${esc(label(dpt.var, false).toLowerCase())} ${lagWord(dpt.lag)} (q = ${fmtQ(dpt.q)}). <b>${ghost.size}</b> left.`;
      if (!fast) { await sleep(per); if (!alive()) return; }
    }
    grid.update({ shade, selected: kept, rule, ghost: new Set() });
    const hit = [...kept].filter(k => rule.has(k)).length, corrHit = corrSel.filter(k => rule.has(k)).length;
    let txt = kept.size
      ? `Discovery kept <b>${kept.size}</b> ${kept.size === 1 ? "cell" : "cells"}, ${hit === kept.size ? (hit === 1 ? "and it is in your rule" : "all in your rule") : `${hit} of them in your rule`}${hit < rule.size ? `. It missed ${rule.size - hit}` : ""}.`
      : "Discovery kept nothing.";
    txt += ` Marginal association would keep <b>${corrSel.length}</b> cells, ${corrHit} of them in your rule.`;
    if (nextRule) {
      const newHit = kept.has(`${nextRule[0]}@${nextRule[1]}`);
      txt += ` These counts use the original rule. The full-period fit ${newHit ? "also recovered" : "missed"} the day-40 rule's term.`;
    }
    out.innerHTML = txt;
  }

  $("#lab-run").onclick = run;
  $("#lab-reseed").onclick = () => { L.seed += 1; run(); };
  $("#lab-switch").onchange = e => { L.sw = e.target.checked; run(); };
  $("#lab-rho").oninput = e => { L.rho = +e.target.value; $("#lab-rho-out").textContent = L.rho.toFixed(2); };
  $("#lab-rho").onchange = run;
  editor();
  return { start: run };
}
