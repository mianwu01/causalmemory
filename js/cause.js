// "A draft can predict a price it never set". One scatter whose points slide from
// the logged values to the values left after holding Agent A's recovered records fixed.

import { $, esc, dep, DEPTS, DEPT_LABEL, sourceLabel, lagWord, envName, pills, reduced } from "./common.js";
import { tPvalue } from "./discover.js";

const TAU = 10, FIT = 64;

export function resid(v, Z) {
  // least squares on [1, Z] by normal equations with Gaussian elimination
  const n = v.length, k = Z.length + 1, A = Array.from({ length: k }, () => new Array(k).fill(0)), b = new Array(k).fill(0);
  const row = i => [1, ...Z.map(z => z[i])];
  for (let i = 0; i < n; i++) { const r = row(i); for (let p = 0; p < k; p++) { b[p] += r[p] * v[i]; for (let q = 0; q < k; q++) A[p][q] += r[p] * r[q]; } }
  for (let p = 0; p < k; p++) {
    let piv = p; for (let q = p + 1; q < k; q++) if (Math.abs(A[q][p]) > Math.abs(A[piv][p])) piv = q;
    [A[p], A[piv]] = [A[piv], A[p]]; [b[p], b[piv]] = [b[piv], b[p]];
    const d = A[p][p] || 1e-12;
    for (let q = p + 1; q < k; q++) { const f = A[q][p] / d; for (let s = p; s < k; s++) A[q][s] -= f * A[p][s]; b[q] -= f * b[p]; }
  }
  const w = new Array(k).fill(0);
  for (let p = k - 1; p >= 0; p--) { let s = b[p]; for (let q = p + 1; q < k; q++) s -= A[p][q] * w[q]; w[p] = s / (A[p][p] || 1e-12); }
  return v.map((x, i) => x - row(i).reduce((a, r, p) => a + r * w[p], 0));
}
const mean = a => a.reduce((s, x) => s + x, 0) / a.length;
function corr(a, b) {
  const ma = mean(a), mb = mean(b); let sab = 0, saa = 0, sbb = 0;
  for (let i = 0; i < a.length; i++) { sab += (a[i] - ma) * (b[i] - mb); saa += (a[i] - ma) ** 2; sbb += (b[i] - mb) ** 2; }
  return saa > 0 && sbb > 0 ? Math.max(-1, Math.min(1, sab / Math.sqrt(saa * sbb))) : null;
}

export function initCause(loom) {
  const C = { env: null, dept: "facilities", s: 0, pts: null, anim: null, seq: 0 };
  pills($("#cause-dept"), DEPTS.map(d => [d, DEPT_LABEL[d]]), C.dept, d => { C.dept = d; load(); });
  const slider = $("#morph"), el = $("#fig-morph");

  async function load() {
    const seq = ++C.seq;
    const d = await dep(`${C.env}_A`);
    if (seq !== C.seq) return;
    const target = `${C.dept}:unit`;
    const val = (v, t) => {
      const r = d.days[t - d.days[0].t];
      if (v === "market:index") return r.market;
      if (v.endsWith(":unit")) { const k = v.split(":")[0]; return r.settled[k].unit + r.req[k].discount; }
      return r.q[v];
    };
    const cand = d.scores.correlation.filter(s => s.target === target && s.var === `${C.dept}:draft`);
    const best = cand.reduce((a, b) => Math.abs(b.r) > Math.abs(a.r) ? b : a);
    const parents = d.recovered.pcmci_plus.edges.filter(e => e.target === target);
    const xs = [], ys = [], Z = parents.map(() => []);
    for (let t = TAU + 1; t <= FIT; t++) {
      const r = d.days[t - d.days[0].t];
      xs.push(val(`${C.dept}:draft`, t - best.lag) / 100); ys.push((r.settled[C.dept].unit + r.req[C.dept].discount) / 100);
      parents.forEach((p, j) => Z[j].push(val(p.var, t - p.lag) / 100));
    }
    const mx = mean(xs), my = mean(ys), rx = resid(xs, Z), ry = resid(ys, Z);
    const flat = Math.max(...ry.map(Math.abs)) < 1e-6, flatX = Math.max(...rx.map(Math.abs)) < 1e-6;
    C.pts = xs.map((x, i) => ({ x0: x - mx, y0: ys[i] - my, x1: rx[i], y1: ry[i] }));
    C.best = best; C.parents = parents; C.flat = flat; C.n = xs.length; C.k = parents.length;
    C.r0 = corr(xs, ys); C.r1 = flat || flatX ? null : corr(rx, ry);
    const df = C.n - C.k - 2;
    C.p1 = C.r1 === null ? null : Math.abs(C.r1) === 1 ? 0 : tPvalue(Math.abs(C.r1) * Math.sqrt(df / (1 - C.r1 * C.r1)), df);
    $("#cause-world").textContent = `${envName(C.env)}, Agent A`;
    const reads = parents.map(p => `the ${sourceLabel(p.var).toLowerCase()} ${lagWord(p.lag)}`).join(" and ");
    $("#morph-note").innerHTML = `The ${esc(sourceLabel(C.best.var).toLowerCase())} ${lagWord(C.best.lag)} has the strongest association among the ten draft lags tested. Each point is Agent A's ${DEPT_LABEL[C.dept]} price before the order discount on one of days ${TAU + 1}–${FIT}. PCMCI+ selected ${esc(reads)}. ` +
      (C.r1 === null ? `The adjusted ${flat ? "price" : "draft quote"} has no variation, so its correlation and p-value are undefined.` : `After adjustment, the draft's partial correlation has nominal p = ${C.p1 < 0.001 ? C.p1.toExponential(0) : C.p1.toFixed(2)}.`);
    draw();
  }

  function draw() {
    if (!C.pts) return;
    const W = el.clientWidth, H = el.clientHeight, m = { l: 44, r: 12, t: 12, b: 40 }, s = C.s, e = s * s * (3 - 2 * s);
    if (W <= m.l + m.r || H <= m.t + m.b) return;
    const logged = s <= 0, adjusted = s >= 1;
    const ext = Math.max(0.01, ...C.pts.flatMap(p => [Math.abs(p.x0), Math.abs(p.y0), Math.abs(p.x1), Math.abs(p.y1)])) * 1.12;
    const X = v => m.l + (v / ext + 1) / 2 * (W - m.l - m.r), Y = v => H - m.b - (v / ext + 1) / 2 * (H - m.t - m.b);
    let g = `<line x1="${X(-ext)}" x2="${X(ext)}" y1="${Y(0)}" y2="${Y(0)}" class="axis"/><line x1="${X(0)}" x2="${X(0)}" y1="${Y(-ext)}" y2="${Y(ext)}" class="axis"/>`;
    g += `<text x="${(m.l + W - m.r) / 2}" y="${H - 8}" text-anchor="middle">${logged ? "Draft quote minus its mean" : adjusted ? "Draft quote residual" : "Interpolated draft quote"}</text>`;
    g += `<text transform="translate(12 ${(m.t + H - m.b) / 2}) rotate(-90)" text-anchor="middle">${logged ? "Price minus its mean" : adjusted ? "Price residual" : "Interpolated price"}</text>`;
    const xs = [], ys = [];
    for (const p of C.pts) {
      const x = p.x0 + (p.x1 - p.x0) * e, y = p.y0 + (p.y1 - p.y0) * e; xs.push(x); ys.push(y);
      g += `<circle cx="${X(x).toFixed(1)}" cy="${Y(y).toFixed(1)}" r="4.2" style="fill:var(--paper);stroke:var(--draft);stroke-width:2"/>`;
    }
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Draft quote against Agent A's price">${g}</svg>`;
    const r = adjusted ? C.r1 : logged ? C.r0 : corr(xs, ys);
    const stage = logged ? "Logged correlation" : adjusted ? "Partial correlation after adjustment" : "Visual interpolation between endpoints";
    $("#morph-r").textContent = r === null ? "r undefined" : `r = ${(Math.round(r * 100) / 100).toFixed(2).replace("-", "−")}`;
    $("#morph-label").textContent = stage;
    slider.setAttribute("aria-valuetext", `${stage}, ${$("#morph-r").textContent}`);
  }

  function stop() { cancelAnimationFrame(C.anim); clearTimeout(C.delay); }
  slider.oninput = () => { stop(); C.s = +slider.value; draw(); };
  new ResizeObserver(draw).observe(el);
  return {
    stop,
    follow(s) { if (s.env !== C.env) { C.env = s.env; load(); } },
    animate() {
      stop();
      if (reduced() || C.s >= 1 || !el.clientWidth) return;
      C.delay = setTimeout(() => {
        const t0 = performance.now(), from = C.s;
        const step = now => { const k = Math.min(1, (now - t0) / 1800); C.s = from + (1 - from) * k; slider.value = C.s; draw(); if (k < 1) C.anim = requestAnimationFrame(step); };
        C.anim = requestAnimationFrame(step);
      }, 600);
    },
  };
}
