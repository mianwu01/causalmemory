// "Reading the threads off the logs": what each discovery method keeps on the real logs.

import { $, dep, DEPTS, DEPT_LABEL, SOURCES, METHODS, sourceLabel, envName, pills } from "./common.js";
import { lagGrid } from "./grid.js";

export function initFind(man, onAgentChange) {
  const F = { env: null, agent: "B", dept: "facilities", method: "pcmci_plus", prefix: null, timer: null, seq: 0 };
  const rows = [...SOURCES, ...DEPTS.map(d => `${d}:unit`)];
  const label = (id, narrow) => id.endsWith(":unit") ? `${DEPT_LABEL[id.split(":")[0]]} price` : narrow ? sourceLabel(id, true).replace("Facilities", "Fac.").replace("Laboratory", "Lab.").replace("Packaging", "Pack.") : sourceLabel(id, true);
  const grid = lagGrid($("#fig-grid"), rows, label);
  pills($("#find-method"), ["correlation", "sparse_regression", "pcmci_plus", "grace"].map(m => [m, METHODS[m]]), F.method, m => { F.method = m; stop(); render(); });
  const setAgent = pills($("#find-agent"), [["A", "Agent A"], ["B", "Agent B"]], F.agent, a => {
    F.agent = a; stop(); render(); onAgentChange?.(a);
  });
  const setDept = pills($("#find-dept"), DEPTS.map(d => [d, DEPT_LABEL[d]]), F.dept, d => { F.dept = d; render(); });
  const days = $("#find-days"), play = $("#find-play");

  async function render() {
    const seq = ++F.seq;
    const d = await dep(`${F.env}_${F.agent}`);
    if (seq !== F.seq) return;
    const target = `${F.dept}:unit`;
    const keys = Object.keys(d.prefix_fits).map(Number).sort((a, b) => a - b);
    days.max = keys.length - 1;
    if (F.prefix === null) F.prefix = keys.length - 1;
    days.value = F.prefix;
    const prefixed = F.method === "correlation", N = prefixed ? keys[F.prefix] : man.fit_days[1];
    $("#find-prefix").hidden = !prefixed;
    $("#find-days-out").textContent = N;
    days.setAttribute("aria-valuetext", `${N} days of logs`);
    const fit = prefixed ? d.prefix_fits[N].correlation : d.recovered[F.method].edges;
    const selected = new Set((fit ?? []).filter(e => e.target === target).map(e => `${e.var}@${e.lag}`));
    const rule = new Set(d.rule.filter(r => r.dept === F.dept).map(r => `${r.source}@${r.lag}`));
    const shade = new Map(d.scores.correlation.filter(s => s.target === target).map(s => [`${s.var}@${s.lag}`, s.r]));
    grid.update({ shade, selected, rule, unavailable: fit === null, shadeLabel: `Raw correlation (${man.fit_days[1]}-day fit)` });
    const hit = [...selected].filter(k => rule.has(k)).length, extra = selected.size - hit;
    $("#find-note").innerHTML = fit === null
      ? `With ${N} days of logs there are too few rows left to test.`
      : `<b>${METHODS[F.method]}</b> keeps ${selected.size} ${selected.size === 1 ? "cell" : "cells"} for ${envName(F.env)}, Agent ${F.agent}'s ${DEPT_LABEL[F.dept]} price, from ${N} days of logs. ${hit} of the ${rule.size} rule ${rule.size === 1 ? "cell is" : "cells are"} among them${extra ? `, along with ${extra} ${extra === 1 ? "cell" : "cells"} the rule never used` : ""}.`;
  }

  function stop() { clearInterval(F.timer); F.timer = null; play.classList.remove("on"); play.setAttribute("aria-pressed", "false"); play.textContent = "Grow the log"; }
  play.onclick = () => {
    if (F.timer) return stop();
    F.prefix = 0; render(); play.classList.add("on"); play.setAttribute("aria-pressed", "true"); play.textContent = "Pause";
    F.timer = setInterval(() => { if (F.prefix >= +days.max) return stop(); F.prefix += 1; render(); }, 900);
  };
  days.oninput = () => { stop(); F.prefix = +days.value; render(); };

  return {
    stop,
    follow(s) {
      const changeAgent = s.agent && s.agent !== F.agent;
      const changeDept = s.dept && s.dept !== F.dept;
      if (!changeAgent && !changeDept && s.env === F.env) return;
      stop(); F.env = s.env;
      if (changeAgent) { F.agent = s.agent; setAgent(F.agent); }
      if (changeDept) { F.dept = s.dept; setDept(F.dept); }
      render();
    },
  };
}
