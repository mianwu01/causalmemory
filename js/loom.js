// The hero. Seven rows of logged quotes over days -9..88 of one world, each agent's
// past prices above and below, and threads from each agent's decision on day t
// back to the records its memory reads.

import { $, esc, dep, decs, DEPTS, DEPT_LABEL, MARKET, SOURCES, channelOf, sourceLabel, money, fmtIndex, fmtTok,
  lagWord, envName, unitOf, tweenNumber, reduced, sleep, cssVar } from "./common.js";

const D0 = -9, D1 = 88, DELTA = 137;
const ease = k => k < .5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2;
const easeOut = k => 1 - (1 - k) ** 3;
const ROWS = [{ id: "settle:A", agent: "A" }, ...SOURCES.map(id => ({ id })), { id: "settle:B", agent: "B" }];

function bez(p0, c1, c2, p3, k) {
  const u = 1 - k;
  return [u * u * u * p0[0] + 3 * u * u * k * c1[0] + 3 * u * k * k * c2[0] + k * k * k * p3[0],
          u * u * u * p0[1] + 3 * u * u * k * c1[1] + 3 * u * k * k * c2[1] + k * k * k * p3[1]];
}

export class Loom {
  constructor(onState) {
    this.cv = $("#loom-canvas"); this.g = this.cv.getContext("2d");
    this.wrap = $("#loom"); this.tip = $("#loom-tip"); this.rowsEl = $("#loom-rows");
    this.cards = { A: $("#card-A"), B: $("#card-B") };
    this.onState = onState;
    this.pinnedDept = null;
    this.s = { env: null, t: 65, mode: "causal", edit: null, hl: null, focus: "facilities" };
    this.base = { rows: 1, fan: 0, fanGrow: 1, causal: 1, grow: 1, lift: 0, tx: 65 };
    this.tw = {}; this.running = false; this.seq = 0; this.introRun = 0;
    this.readColors();
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { this.readColors(); this.kick(); });
    new ResizeObserver(() => { this.layout(); this.kick(); }).observe(this.wrap);
    this.cv.addEventListener("pointermove", e => this.drag ? this.dragMove(e) : this.hover(e));
    this.cv.addEventListener("pointerdown", e => this.press(e));
    this.cv.addEventListener("pointerup", e => this.release(e));
    this.cv.addEventListener("pointercancel", () => { this.drag = null; this.pressRow = null; });
    this.cv.addEventListener("pointerleave", () => { this.tip.hidden = true; });
    this.rowsEl.addEventListener("click", e => { const b = e.target.closest("button[data-row]"); if (b) this.edit(b.dataset.row); });
    for (const a of ["A", "B"]) {
      this.cards[a].addEventListener("click", e => {
        const pin = e.target.closest("button[data-pin]");
        if (!pin) return;
        this.pinnedDept = this.pinnedDept === pin.dataset.pin ? null : pin.dataset.pin;
        this.highlight(this.pinnedDept);
        for (const card of Object.values(this.cards)) card.querySelectorAll("[data-pin]").forEach(b => b.setAttribute("aria-pressed", String(this.pinnedDept === b.dataset.pin)));
      });
      this.cards[a].addEventListener("pointerover", e => { const li = e.target.closest("li[data-dept]"); this.highlight(li ? li.dataset.dept : null); });
      this.cards[a].addEventListener("pointerleave", () => this.highlight(null));
    }
  }

  readColors() {
    this.col = { ink: cssVar("--ink"), ink2: cssVar("--ink-2"), ink3: cssVar("--ink-3"), rule: cssVar("--plot-rule"), paper: cssVar("--paper"),
      approved: cssVar("--approved"), draft: cssVar("--draft"), market: cssVar("--market"), mark: cssVar("--mark"), wash: cssVar("--wash") };
  }

  // ---------------------------------------------------------------- animation plumbing
  v(k) {
    const w = this.tw[k];
    if (!w) return this.base[k];
    const p = Math.min(1, (performance.now() - w.t0) / w.dur), val = w.from + (w.to - w.from) * w.ease(p);
    if (p >= 1) { this.base[k] = w.to; delete this.tw[k]; }
    return val;
  }
  anim(k, to, dur = 600, fn = ease, delay = 0) {
    if (reduced() || dur <= 0) { this.base[k] = to; delete this.tw[k]; this.kick(); return; }
    this.tw[k] = { from: this.v(k), to, t0: performance.now() + delay, dur, ease: p => fn(Math.max(0, p)) };
    this.kick();
  }
  set(k, v) { this.base[k] = v; delete this.tw[k]; this.kick(); }
  kick() { if (!this.running) { this.running = true; requestAnimationFrame(() => this.frame()); } }
  frame() { this.draw(); if (Object.keys(this.tw).length) requestAnimationFrame(() => this.frame()); else this.running = false; }

  // ---------------------------------------------------------------- data
  async load(env, t) {
    const seq = ++this.seq;
    this.loading = true;
    const [dA, dB, pA, pB] = await Promise.all([dep(`${env}_A`), dep(`${env}_B`), decs(`${env}_A`), decs(`${env}_B`)]);
    if (seq !== this.seq) return;
    this.loading = false;
    const fresh = env !== this.s.env;
    Object.assign(this.s, { env, t, edit: null });
    this.d = { A: dA, B: dB }; this.c = { A: pA[t], B: pB[t] };
    if (fresh) { this.series(); this.cacheSettlements(); }
    this.threads();
    this.set("lift", 0);
    this.layout();
    this.renderLabels(); this.renderCards(); this.caption();
    const dayPeriod = Number($("#read-play").dataset.stepMs);
    if (fresh) this.set("tx", t);
    else if (dayPeriod) {
      this.anim("tx", t, Math.min(180, dayPeriod * 0.6));
      this.set("grow", 1);
    } else { this.anim("tx", t, 700); this.set("grow", 0); this.anim("grow", 1, 900, easeOut, 250); }
    this.kick();
    this.onState?.(this.s);
  }

  series() {
    const days = this.d.A.days;
    this.vals = {};
    for (const id of SOURCES) this.vals[id] = days.map(r => id === MARKET ? r.market : r.q[id]);
    this.range = {};
    for (const id of SOURCES) { const v = this.vals[id]; this.range[id] = [Math.min(...v), Math.max(...v)]; }
  }
  settleVals(agent) {
    return this.d[agent].days.map(r => r.settled ? r.settled[this.s.focus].unit : null);
  }

  cacheSettlements() {
    this.settlements = {};
    this.settlementRange = {};
    for (const agent of ["A","B"]) {
      const values = this.settleVals(agent);
      this.settlements[agent] = values;
      const known = values.filter(v => v !== null);
      this.settlementRange[agent] = [Math.min(...known), Math.max(...known)];
    }
  }

  // what each agent's two memories read on day t
  threads() {
    const t = this.s.t;
    this.reads = {};
    for (const a of ["A", "B"]) {
      const recs = this.d[a].records, full = this.c[a].methods.full.record_ix.map(i => recs[i]);
      const fan = full.map(r => ({ row: r.kind === "settlement" ? `settle:${a}` : r.kind === "market" ? MARKET : r.source, day: r.t }));
      const by = new Map();
      for (const e of this.d[a].recovered.pcmci_plus.edges) {
        const row = e.var.endsWith(":unit") ? `settle:${a}` : e.var, day = t - e.lag, k = `${row}@${day}`;
        if (!by.has(k)) by.set(k, { row, day, lag: e.lag, var: e.var, targets: new Set() });
        by.get(k).targets.add(e.target.split(":")[0]);
      }
      const causal = [...by.values()].sort((x, y) => x.day - y.day);
      this.reads[a] = { fan, causal, nFull: full.length, tokFull: this.c[a].methods.full.history_tokens,
        nCausal: this.c[a].methods.pcmci_plus.record_ix.length, tokCausal: this.c[a].methods.pcmci_plus.history_tokens };
    }
  }

  // ---------------------------------------------------------------- geometry
  layout() {
    const W = this.wrap.clientWidth;
    if (!W) return;
    const narrow = W < 1000, tiny = W < 640;
    this.wrap.classList.toggle("narrow", narrow);
    const L = tiny ? 96 : narrow ? 132 : 172, R = narrow ? 16 : 300;
    const rowH = tiny ? 24 : narrow ? 28 : 34;
    const yA = 20, ySA = yA + (tiny ? 40 : 54), y0 = ySA + (tiny ? 36 : 48);
    const ys = {}; ys["settle:A"] = ySA;
    SOURCES.forEach((id, i) => { ys[id] = y0 + i * rowH; });
    const ySB = ys[SOURCES[6]] + (tiny ? 36 : 48), yB = ySB + (tiny ? 40 : 54);
    ys["settle:B"] = ySB;
    const H = yB + (tiny ? 44 : 50);
    Object.assign(this, { W, H, L, R, rowH, yA, yB, ys, narrow, tiny });
    const dpr = Math.min(2, devicePixelRatio || 1);
    this.cv.width = Math.round(W * dpr); this.cv.height = Math.round(H * dpr); this.cv.style.height = H + "px";
    this.g.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.wrap.style.minHeight = narrow ? "" : H + "px";
    if (this.d) { this.placeLabels(); this.placeCards(); }
  }
  // Time runs left to right with the ten days before today stretched out, since that is
  // where every lag a memory can read lives. Older days and the days still to come are compressed.
  x(day) {
    const t = this.v("tx"), span = this.W - this.L - this.R, k = t - 11;
    const f = day <= k ? 0.4 * (day - D0) / (k - D0)
      : day <= t ? 0.4 + 0.5 * (day - k) / (t - k)
      : 0.9 + 0.1 * (day - t) / (D1 - t || 1);
    return this.L + f * span;
  }
  dotY(row, day) {
    const i = day - D0, y0 = this.ys[row];
    let v, mn, mx;
    if (row.startsWith("settle:")) {
      const vals = this.settlements[row.slice(7)]; v = vals[i];
      if (v === null) return y0;
      [mn, mx] = this.settlementRange[row.slice(7)];
    } else { v = this.vals[row][i]; [mn, mx] = this.range[row]; }
    let y = y0 + (0.5 - (v - mn) / (mx - mn || 1)) * this.rowH * 0.66;
    if (row === this.s.edit && day < this.s.t) y -= this.rowH * 0.42 * this.v("lift");
    return y;
  }
  node(a) { return [this.x(this.v("tx")), a === "A" ? this.yA : this.yB]; }
  curve(a, day, row) {
    const [xn, yn] = this.node(a), xd = this.x(day), yd = this.dotY(row, day), dx = xn - xd, dy = yd - yn;
    return [[xn, yn], [xn - 0.42 * dx, yn], [xd + 0.1 * dx, yn + 0.62 * dy], [xd, yd]];
  }

  // ---------------------------------------------------------------- drawing
  draw() {
    const g = this.g, c = this.col, t = this.s.t;
    if (!this.d || !this.W || !this.wrap.clientWidth) return;
    g.clearRect(0, 0, this.W, this.H);
    const rowsP = this.v("rows"), fan = this.v("fan"), fanGrow = this.v("fanGrow"), causal = this.v("causal"), grow = this.v("grow"), lift = this.v("lift");
    const xT = this.x(this.v("tx")), xEnd = this.x(D1);

    // discovery window and axis
    const yAx = this.yB + (this.tiny ? 26 : 30);
    g.font = `500 ${this.tiny ? 10 : 11.5}px Schibsted, sans-serif`; g.textBaseline = "middle";
    g.fillStyle = c.wash; g.fillRect(this.x(1), yAx - 3, this.x(64) - this.x(1), 6);
    g.fillStyle = c.ink3; g.textAlign = "left";
    if (!this.tiny) g.fillText("days 1 to 64, the logs discovery sees", this.x(1), yAx + 14);
    g.textAlign = "center";
    for (const d of [1, 64, 88]) if (Math.abs(this.x(d) - xT) > 40 && (d < t - 10 || d > t)) g.fillText(`${d}`, this.x(d), yAx - 12);
    // the ten readable lags
    g.strokeStyle = c.rule; g.lineWidth = 1;
    for (let l = 1; l <= 10; l++) {
      const xl = this.x(t - l);
      g.globalAlpha = 0.7; g.beginPath(); g.moveTo(xl, this.ys[SOURCES[0]] - this.rowH * 0.6); g.lineTo(xl, this.ys[SOURCES[6]] + this.rowH * 0.6); g.stroke(); g.globalAlpha = 1;
      if (l === 1 || l === 5 || l === 10) { g.fillStyle = c.ink3; g.fillText(l === 10 ? "10 days back" : `${l}`, xl, yAx - 12); }
    }

    // edit highlight under the lifted row
    if (this.s.edit && lift > 0.01) {
      const y = this.ys[this.s.edit] - this.rowH * 0.42 * lift;
      g.globalAlpha = 0.55 * lift; g.fillStyle = c.mark;
      g.beginPath(); g.roundRect(this.x(D0) - 6, y - this.rowH * 0.42, xT - this.x(D0), this.rowH * 0.84, 6); g.fill();
      g.globalAlpha = 1;
    }

    // rows
    const reveal = this.x(D0) + (xEnd - this.x(D0)) * rowsP;
    for (const r of ROWS) {
      const ch = r.agent ? "settle" : channelOf(r.id), col = ch === "approved" ? c.approved : ch === "draft" ? c.draft : ch === "market" ? c.market : c.ink;
      const pts = [];
      for (let d = D0; d <= D1; d++) {
        if (r.agent && d < 1) continue;
        const x = this.x(d); if (x > reveal) break;
        pts.push([x, this.dotY(r.id, d), d]);
      }
      g.lineWidth = 1.5; g.strokeStyle = col; g.setLineDash(ch === "draft" ? [3, 3] : ch === "settle" ? [1, 3] : []);
      for (const past of [true, false]) {
        const seg = pts.filter(p => past ? p[2] < t : p[2] >= t - 1);
        if (seg.length < 2) continue;
        g.globalAlpha = past ? 0.78 : 0.2;
        g.beginPath(); seg.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.stroke();
      }
      g.setLineDash([]);
      const rad = this.tiny ? 1.3 : this.narrow ? 1.7 : 2.2;
      for (const [x, y, d] of pts) {
        g.globalAlpha = d < t ? 1 : 0.18;
        g.beginPath(); g.arc(x, y, rad, 0, 7);
        if (ch === "draft") { g.fillStyle = c.paper; g.fill(); g.lineWidth = 1.45; g.strokeStyle = col; g.stroke(); }
        else { g.fillStyle = col; g.fill(); }
      }
      g.globalAlpha = 1;
    }

    // today
    g.strokeStyle = c.ink3; g.lineWidth = 1; g.setLineDash([2, 4]);
    g.beginPath(); g.moveTo(xT, this.yA); g.lineTo(xT, this.yB); g.stroke(); g.setLineDash([]);
    g.fillStyle = c.ink; g.font = `600 ${this.tiny ? 10.5 : 12}px Schibsted, sans-serif`; g.textAlign = "center";
    g.fillText(`day ${t}`, xT, yAx + 14);

    // the full log: one faint thread per record
    if (fan > 0.005) {
      for (const a of ["A", "B"]) {
        const list = this.reads[a].fan, n = list.length;
        g.lineWidth = 0.6;
        list.forEach((r, i) => {
          const p = Math.max(0, Math.min(1, fanGrow * 1.6 - (i / n) * 0.6));
          if (p <= 0) return;
          const ch = channelOf(r.row.startsWith("settle:") ? "x:unit" : r.row);
          g.strokeStyle = ch === "approved" ? c.approved : ch === "draft" ? c.draft : ch === "market" ? c.market : c.ink;
          g.globalAlpha = fan * (this.narrow ? 0.1 : 0.075);
          this.stroke(this.curve(a, r.day, r.row), p);
        });
      }
      g.globalAlpha = 1;
    }

    // causal threads
    if (causal > 0.005) {
      for (const a of ["A", "B"]) {
        this.reads[a].causal.forEach((r, i, arr) => {
          const ch = channelOf(r.var), col = ch === "approved" ? c.approved : ch === "draft" ? c.draft : ch === "market" ? c.market : c.ink;
          const p = Math.max(0, Math.min(1, grow * 1.5 - (i / arr.length) * 0.5));
          if (p <= 0) return;
          const dim = this.s.hl && !r.targets.has(this.s.hl);
          g.globalAlpha = causal * (dim ? 0.14 : 1);
          g.strokeStyle = col; g.lineWidth = (this.narrow ? 1.6 : 2.1) + (r.row === this.s.edit ? 1.2 : 0);
          g.setLineDash(ch === "draft" ? [6, 4] : []);
          const cv = this.curve(a, r.day, r.row);
          this.stroke(cv, p);
          g.setLineDash([]);
          if (p >= 1) { g.beginPath(); g.arc(cv[3][0], cv[3][1], this.narrow ? 3.4 : 4.4, 0, 7); g.fillStyle = col; g.fill(); g.lineWidth = 2; g.strokeStyle = c.paper; g.stroke(); }
        });
      }
      g.globalAlpha = 1;
    }

    // nodes and connectors to the cards
    for (const a of ["A", "B"]) {
      const [xn, yn] = this.node(a);
      if (!this.narrow) {
        g.strokeStyle = c.rule; g.lineWidth = 1;
        g.beginPath(); g.moveTo(xn + 9, yn); g.lineTo(this.W - this.R + 12, yn); g.stroke();
      }
      g.beginPath(); g.arc(xn, yn, this.narrow ? 7.5 : 8, 0, 7); g.fillStyle = c.ink; g.fill();
      g.lineWidth = 3; g.strokeStyle = c.paper; g.stroke();
      g.fillStyle = c.paper; g.font = `700 ${this.narrow ? 9 : 9.5}px Schibsted, sans-serif`; g.textAlign = "center";
      g.fillText(a, xn, yn + 0.5);
    }
  }

  stroke([p0, c1, c2, p3], p) {
    const g = this.g, n = 26;
    g.beginPath(); g.moveTo(p0[0], p0[1]);
    if (p >= 1) { g.bezierCurveTo(c1[0], c1[1], c2[0], c2[1], p3[0], p3[1]); g.stroke(); return; }
    for (let i = 1; i <= n * p; i++) { const q = bez(p0, c1, c2, p3, i / n); g.lineTo(q[0], q[1]); }
    g.stroke();
  }

  // ---------------------------------------------------------------- DOM layers
  renderLabels() {
    const lab = r => {
      if (r.agent) return `<button class="rowlab settle" data-r="${r.id}" tabindex="-1" aria-hidden="true"><i></i><span>${this.tiny ? `${r.agent} prices` : `Agent ${r.agent}'s past prices`}</span></button>`;
      const ch = channelOf(r.id), name = r.id === MARKET ? (this.tiny ? "Market" : "Market index") : this.tiny ? `${DEPT_LABEL[r.id.split(":")[0]].slice(0, 3)}. ${ch === "approved" ? "appr." : "draft"}` : `${DEPT_LABEL[r.id.split(":")[0]]} ${ch}`;
      return `<button class="rowlab ${ch}" data-row="${r.id}" data-r="${r.id}" aria-pressed="false" title="Raise every past ${esc(sourceLabel(r.id).toLowerCase())} by ${r.id === MARKET ? DELTA : money(DELTA)}"><i></i><span>${esc(name)}</span><span class="plus">+</span></button>`;
    };
    this.rowsEl.innerHTML = ROWS.map(lab).join("");
    this.placeLabels();
  }
  placeLabels() {
    if (!this.ys) return;
    this.rowsEl.querySelectorAll("[data-r]").forEach(b => { b.style.top = this.ys[b.dataset.r] + "px"; });
    this.rowsEl.querySelectorAll("[data-row]").forEach(b => { const on = b.dataset.row === this.s.edit; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); });
  }
  placeCards() {
    if (!this.ys) return;
    if (this.narrow) { for (const a of ["A", "B"]) { this.cards[a].style.top = ""; this.cards[a].style.transform = ""; } return; }
    this.cards.A.style.top = (this.yA - 14) + "px"; this.cards.A.style.transform = "none";
    this.cards.B.style.top = (this.yB + 14) + "px"; this.cards.B.style.transform = "translateY(-100%)";
  }

  price(a, dept) {
    const m = this.s.mode === "full" ? "full" : "pcmci_plus";
    return unitOf(this.c[a].methods[m].parsed, dept);
  }
  rulePhrase(a) {
    const drafts = DEPTS.filter(d => this.d[a].rule.some(r => r.dept === d && channelOf(r.source) === "draft"));
    if (!drafts.length) return "Its rule reads approved quotes only";
    return `Its ${drafts.map(d => DEPT_LABEL[d]).join(" and ")} rule ${drafts.length > 1 ? "mix" : "mixes"} in a draft`;
  }
  renderCards() {
    for (const a of ["A", "B"]) {
      const R = this.reads[a], full = this.s.mode === "full";
      this.cards[a].innerHTML = `<h3>Agent ${a} <small>${esc(this.rulePhrase(a))}</small></h3>
        <ol>${DEPTS.map(d => {
          const p = this.price(a, d), same = !full && p !== null && p === unitOf(this.c[a].methods.full.parsed, d);
          return `<li data-dept="${d}" class="${same ? "same" : ""}"><button class="d" data-pin="${d}" aria-label="Highlight records for ${DEPT_LABEL[d]} prices" aria-pressed="${d === this.pinnedDept}">${DEPT_LABEL[d]}</button><b class="p">${p === null ? "–" : money(p)}</b><span class="note"></span></li>`;
        }).join("")}</ol>
        <p class="reads"><b class="n">${full ? R.nFull : R.nCausal}</b> records, <b class="k">${fmtTok(full ? R.tokFull : R.tokCausal)}</b> tokens</p>`;
    }
    this.placeCards();
  }
  countTo(mode, ms = 900) {
    for (const a of ["A", "B"]) {
      const R = this.reads[a], el = this.cards[a], full = mode === "full";
      tweenNumber(el.querySelector(".n"), +el.querySelector(".n").textContent.replace(/,/g, ""), full ? R.nFull : R.nCausal, ms, v => Math.round(v));
      tweenNumber(el.querySelector(".k"), +el.querySelector(".k").textContent.replace(/,/g, ""), full ? R.tokFull : R.tokCausal, ms, fmtTok);
      el.querySelectorAll("li[data-dept]").forEach(li => {
        const d = li.dataset.dept, p = this.price(a, d);
        li.querySelector(".p").textContent = p === null ? "–" : money(p);
        li.classList.toggle("same", !full && p !== null && p === unitOf(this.c[a].methods.full.parsed, d));
      });
    }
  }

  // ---------------------------------------------------------------- interaction
  setMode(mode, ms = 800) {
    if (mode === this.s.mode) return;
    this.s.mode = mode; this.clearEdit(false);
    if (mode === "full") { this.set("fanGrow", 0); this.anim("fan", 1, 300); this.anim("fanGrow", 1, ms * 1.4, easeOut); this.anim("causal", 0, ms * 0.6); }
    else { this.anim("fan", 0, ms); this.set("grow", 0); this.anim("causal", 1, 300); this.anim("grow", 1, ms * 1.2, easeOut, ms * 0.3); }
    this.countTo(mode, ms);
    this.caption(); this.onState?.(this.s);
  }

  highlight(dept) {
    dept = this.pinnedDept || dept;
    if (dept === this.s.hl) return;
    this.s.hl = dept; if (dept && this.s.focus !== dept) { this.s.focus = dept; this.cacheSettlements(); }
    for (const a of ["A", "B"]) this.cards[a].querySelectorAll("li[data-dept]").forEach(li => li.classList.toggle("hl", li.dataset.dept === dept));
    this.kick();
  }

  clearEdit(redraw = true) {
    if (!this.s.edit) return;
    this.s.edit = null; this.anim("lift", 0, 400);
    for (const a of ["A", "B"]) this.cards[a].querySelectorAll("li[data-dept]").forEach(li => {
      const p = this.price(a, li.dataset.dept);
      li.querySelector(".p").textContent = p === null ? "–" : money(p); li.querySelector(".p").classList.remove("moved");
      li.querySelector(".note").innerHTML = "";
    });
    this.placeLabels();
    if (redraw) this.caption();
  }

  edit(row) {
    this.introRun++;
    if (row === this.s.edit) { this.clearEdit(); this.onEdit?.(null); return; }
    this.clearEdit(false);
    this.s.edit = row; this.placeLabels();
    this.set("lift", 0); this.anim("lift", 1, 650, easeOut);
    const full = this.s.mode === "full";
    this.outcome = {};
    for (const a of ["A", "B"]) {
      const c = this.c[a], iv = c.interventions, r = iv.by_source[row];
      this.cards[a].querySelectorAll("li[data-dept]").forEach(li => {
        const d = li.dataset.dept, note = li.querySelector(".note");
        if (!iv.valid || !r.valid) {
          li.querySelector(".p").textContent = "—";
          note.textContent = "Excluded from the paired audit";
          return;
        }
        const pred = this.reads[a].causal.some(x => x.row === row && x.targets.has(d));
        const before = c.reference.full[d].unit, after = unitOf(r.parsed, d);
        if (after === null) { note.textContent = "Invalid replay"; return; }
        const moved = after !== before;
        this.outcome[a + ":" + d] = { pred, moved };
        const price = li.querySelector(".p");
        price.textContent = money(after);
        price.classList.toggle("moved", moved);
        const delta = moved ? (after > before ? "+" : "−") + money(Math.abs(after-before)) : "0.00";
        note.textContent = (moved ? "Moved " : "Held ") + delta + (full ? "" : pred === moved ? " · as predicted" : " · prediction missed");
      });
    }
    this.caption(); this.onEdit?.(row);
  }

  caption() {
    const el = $("#loom-caption"), t = this.s.t, A = this.reads.A, B = this.reads.B;
    const draftB = B.causal.some(r => channelOf(r.var) === "draft"), draftA = A.causal.some(r => channelOf(r.var) === "draft");
    if (this.s.edit) {
      const lab = sourceLabel(this.s.edit).toLowerCase(), amt = this.s.edit === MARKET ? `${DELTA}` : money(DELTA);
      const o = Object.values(this.outcome), moved = o.filter(x => x.moved).length, held = o.filter(x => x.pred === x.moved).length;
      el.innerHTML = this.s.mode === "full"
        ? `Raising every past ${esc(lab)} by ${amt} moved <b>${moved} of ${o.length} eligible</b> prices in the logged replays.`
        : `Raising every past ${esc(lab)} by ${amt} moved <b>${moved} of ${o.length} eligible</b> prices in the logged replays. Causal memory predicted <b>${held} of ${o.length}</b> correctly. Click the row again to undo.`;
      return;
    }
    if (this.s.mode === "full") {
      el.innerHTML = `${envName(this.s.env)}, day ${t}. With the whole log in the prompt, Agent A reads <b>${A.nFull}</b> records (${fmtTok(A.tokFull)} tokens) and Agent B reads <b>${B.nFull}</b> (${fmtTok(B.tokFull)} tokens) to set three prices each.`;
      return;
    }
    const same = ["A", "B"].flatMap(a => DEPTS.map(d => this.price(a, d) !== null && this.price(a, d) === unitOf(this.c[a].methods.full.parsed, d))).filter(Boolean).length;
    let s = `${envName(this.s.env)}, day ${t}. Causal memory hands Agent A <b>${A.nCausal}</b> of its ${A.nFull} past records and Agent B <b>${B.nCausal}</b> of ${B.nFull}. <b>${same} of 6</b> prices match the full log.`;
    if (draftB && !draftA) s += ` PCMCI+ links a <span class="v draft">draft quote</span> to Agent B's price.`;
    s += ` Click a row to raise its past values, or drag today's line through the days.`;
    el.innerHTML = s;
  }

  hover(e) {
    if (!this.d) return;
    const r = this.cv.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
    const nearT = Math.abs(mx - this.x(this.s.t)) < 22 && my > this.yA - 14 && my < this.yB + 14;
    this.cv.style.cursor = nearT ? "ew-resize" : this.rowAt(mx, my) ? "pointer" : "";
    if (nearT) { this.tip.innerHTML = "Drag to move through days 65 to 88"; this.tip.hidden = false; this.tip.style.left = mx + "px"; this.tip.style.top = (this.yA + 8) + "px"; return; }
    let best = null, bd = 81;
    for (const row of ROWS) {
      const y0 = this.ys[row.id];
      if (Math.abs(my - y0) > this.rowH) continue;
      for (let d = D0; d <= D1; d++) {
        if (d < (row.agent ? 1 : D0) || d > D1) continue;
        const dx = this.x(d) - mx, dy = this.dotY(row.id, d) - my, dd = dx * dx + dy * dy;
        if (dd < bd) { bd = dd; best = { row: row.id, d }; }
      }
    }
    if (!best) { this.tip.hidden = true; return; }
    const { row, d } = best, i = d - D0;
    let txt;
    if (row.startsWith("settle:")) {
      const a = row.slice(7), st = this.d[a].days[i].settled;
      txt = `<b>Agent ${a}'s prices</b>, day ${d}<br>${DEPTS.map(k => `${DEPT_LABEL[k]} ${money(st[k].unit)}`).join("<br>")}`;
    } else {
      const v = this.vals[row][i];
      txt = `<b>${esc(sourceLabel(row))}</b>, day ${d}<br>${row === MARKET ? fmtIndex(v) : money(v)}`;
    }
    if (d >= this.s.t) txt += `<br><span style="opacity:.7">not yet logged on day ${this.s.t}</span>`;
    else for (const a of ["A", "B"]) {
      const hit = this.reads[a].causal.find(x => x.row === row && x.day === d);
      if (hit) txt += `<br>Read by Agent ${a} for ${[...hit.targets].map(k => DEPT_LABEL[k]).join(" and ")}`;
    }
    this.tip.innerHTML = txt; this.tip.hidden = false;
    this.tip.style.left = this.x(d) + "px"; this.tip.style.top = this.dotY(row, d) + "px";
  }

  // Grab today's line (or either agent) and drag it through the evaluation days.
  // Click a row of quotes to raise its past values, same as its label.
  at(e) { const r = this.cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  rowAt(mx, my) {
    if (mx < this.L || mx > this.x(this.s.t)) return null;
    return SOURCES.find(id => Math.abs(my - this.ys[id]) < this.rowH / 2) ?? null;
  }
  press(e) {
    if (!this.d) return;
    const [mx, my] = this.at(e), xT = this.x(this.s.t);
    if (Math.abs(mx - xT) < 22 && my > this.yA - 14 && my < this.yB + 14) {
      this.introRun++;
      this.drag = { x0: mx, t0: this.s.t, step: 0.5 * (this.W - this.L - this.R) / 11 };
      this.cv.setPointerCapture(e.pointerId); this.tip.hidden = true;
      return;
    }
    this.pressRow = this.rowAt(mx, my);
  }
  dragMove(e) {
    const [mx] = this.at(e), t = Math.max(65, Math.min(88, this.drag.t0 + Math.round((mx - this.drag.x0) / this.drag.step)));
    if (t !== this.s.t && t !== this.drag.pending) { this.drag.pending = t; this.load(this.s.env, t); }
  }
  release(e) {
    if (this.drag) { this.drag = null; return; }
    const [mx, my] = this.at(e), row = this.rowAt(mx, my);
    if (row && row === this.pressRow) this.edit(row);
    this.pressRow = null;
  }

  async intro() {
    const run = ++this.introRun;
    this.clearEdit();
    this.setMode("full", 600);
    await sleep(reduced() ? 1000 : 1500);
    if (run === this.introRun) this.setMode("causal", 750);
  }
}
