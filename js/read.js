// "A few records instead of the whole log": context bars per method for one decision,
// a day-by-day player, the aggregate table and the budget curve.

import { $, esc, dep, decs, memText, DEPTS, DEPT_LABEL, SOURCES, METHODS, FORWARD, OURS, channelOf, sourceLabel, money, fmtTok, pct, depName, unitOf, cssVar } from "./common.js";
import { initBudgetFigure } from "./budget-figure.js";
import { initPromptFit } from "./prompt-fit.js";

function recordRow(record) {
  const { kind, t, source, rid, text } = record, payload = JSON.parse(text);
  const channel = kind === "settlement" ? "settle" : channelOf(source);
  const name = kind === "settlement" ? "Past settlement" : sourceLabel(source);
  let value;
  if (kind === "settlement") {
    value = `<span class="ledger-prices">${DEPTS.map(d => {
      const cents = unitOf(payload.parsed, d);
      return `<span>${DEPT_LABEL[d]} <b>${cents === null ? "Unavailable" : money(cents)}</b></span>`;
    }).join("")}</span>`;
  } else if (kind === "market") {
    value = `<span title="${esc(payload.value)}">${Number.isFinite(payload.value) ? payload.value.toFixed(4) : "Unavailable"}</span>`;
  } else {
    value = Number.isInteger(payload.unit_cents) ? money(payload.unit_cents) : "Unavailable";
  }
  return `<tr data-rid="${esc(rid)}"><td>${t}</td><td><span class="ledger-source"><i aria-hidden="true" class="${channel}"></i>${esc(name)}</span></td><td>${value}</td></tr>`;
}

export function initRead(man, idx, sweep, onSelectCase) {
  const R = { dep: null, t: 65, method: "pcmci_plus", timer: null, playing: false, run: 0, lastStep: 0, showAll: false, seq: 0 };
  const sel = $("#read-dep"), day = $("#read-day"), play = $("#read-play");
  const speed = $("#read-speed"), notice = $("#read-play-error");
  const deployments = new Map(man.deployments.map(d => [d.id, d]));
  const [firstDay, lastDay] = man.eval_days;
  // Full-history prompts can exceed the largest token budget in the sweep.
  const historyScale = Math.max(...idx.rows.map(r => Math.max(...FORWARD.map(m => r.m[m][3]))));
  day.min = firstDay; day.max = lastDay;
  sel.innerHTML = man.deployments.map(d => `<option value="${d.id}">${esc(depName(d.id))}</option>`).join("");

  // per-deployment fidelity tallies from the index
  const tally = {};
  for (const r of idx.rows) for (const m of FORWARD) {
    const k = `${r.dep}|${m}`; tally[k] ??= [0, 0]; tally[k][0] += r.m[m][1]; tally[k][1] += 1;
  }

  const bars = $("#bars");
  bars.innerHTML = `<div class="head">Method</div><div class="head">Records by day</div><div class="head h-tok">History in prompt</div><div class="head">Price match</div><div class="head h-tally" style="text-align:right">Days</div>` +
    FORWARD.map(m => `<div class="row ${OURS.has(m) ? "ours" : ""}" data-m="${m}">
      <button type="button" class="name" style="background:transparent;border:0;text-align:left;cursor:pointer">${esc(METHODS[m])}<small class="compact-tokens"></small></button>
      <div class="track"><canvas></canvas><div class="bar"></div></div><span class="tok"><span class="fit-note atlas-sr"></span><span class="tok-total"></span></span>
      <div class="checks">${DEPTS.map(d => `<span data-d="${d}"></span>`).join("")}</div><span class="tally"></span></div>`).join("");
  bars.onclick = e => { const row = e.target.closest(".row[data-m]"); if (row) { R.method = row.dataset.m; R.showAll = false; render(); } };
  const updateFit = initPromptFit(bars);

  async function render() {
    const seq = ++R.seq;
    day.value = R.t; $("#read-day-out").textContent = R.t; sel.value = R.dep;
    if (!bars.clientWidth) return;
    const [D, P] = await Promise.all([dep(R.dep), decs(R.dep)]);
    if (seq !== R.seq || !bars.clientWidth) return;
    const c = P[R.t];
    const trackW = bars.querySelector(".track").clientWidth;
    const colors = { approved: cssVar("--approved"), draft: cssVar("--draft"), market: cssVar("--market"), settle: cssVar("--ink"), faint: cssVar("--ink-3") };
    for (const m of FORWARD) {
      const row = bars.querySelector(`.row[data-m="${m}"]`), r = c.methods[m];
      row.classList.toggle("on", m === R.method);
      const button = row.querySelector("button.name");
      button.setAttribute("aria-pressed", m === R.method);
      const bar = row.querySelector(".bar"), w = Math.max(3, r.history_tokens / historyScale * trackW);
      bar.style.width = w + "px";
      row.querySelector(".tok-total").textContent = r.record_ix ? `${r.record_ix.length} records, ${fmtTok(r.history_tokens)} tokens` : `${fmtTok(r.history_tokens)} tokens of notes`;
      row.querySelector(".compact-tokens").textContent = `${fmtTok(r.history_tokens)} tokens`;
      row.querySelector(".tok").title = row.querySelector(".tok-total").textContent;
      if (trackW > 8) strip(row.querySelector("canvas"), r.record_ix ? r.record_ix.map(i => D.records[i]) : null, R.t, trackW, colors);
      row.querySelectorAll(".checks span").forEach(s => {
        const p = unitOf(r.parsed, s.dataset.d), f = unitOf(c.methods.full.parsed, s.dataset.d);
        s.className = p === null ? "inv" : p === f ? "" : "x";
        s.title = `${s.dataset.d}: ${p === null ? "no valid price" : money(p) + (p === f ? ", matches full history" : ", differs from full history")}`;
      });
      const [k, n] = tally[`${R.dep}|${m}`];
      row.querySelector(".tally").textContent = `${k} of ${n}`;
      button.setAttribute("aria-label", `${METHODS[m]}, ${row.querySelector(".tok-total").textContent}. ${[...row.querySelectorAll(".checks span")].map(s => s.title).join(". ")}. All prices matched on ${k} of ${n} days. Inspect context.`);
    }
    updateFit(c.methods);
    await context(D, c);
  }

  // Which past records a method put in the prompt, laid out like the hero: days left to right,
  // one line per source with the agent's own past prices at the bottom.
  function strip(cv, recs, t, w, col) {
    const dpr = Math.min(2, devicePixelRatio || 1), rows = 8, gap = 4.2, h = rows * gap + 4;
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); cv.style.height = h + "px";
    const g = cv.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    const X = d => 4 + (d + 9) / (t + 9) * (w - 8), Y = j => 3 + j * gap + gap / 2;
    const rowOf = r => r.kind === "settlement" ? 7 : r.kind === "market" ? 0 : SOURCES.indexOf(r.source);
    g.fillStyle = col.faint; g.globalAlpha = 0.22;
    for (let d = -9; d <= t; d++) for (let j = 0; j < rows; j++) if (j < 7 || (d >= 1 && d < t)) g.fillRect(X(d) - 0.6, Y(j) - 0.6, 1.2, 1.2);
    g.globalAlpha = 1;
    if (!recs) {   // memory systems that write their own notes instead of passing records
      g.fillStyle = col.faint; g.globalAlpha = 0.75;
      for (let x = 4; x < w - 4; x += 5) g.fillRect(x, 3, 2, h - 6);
      g.globalAlpha = 1; return;
    }
    for (const r of recs) {
      const j = rowOf(r), ch = j === 7 ? "settle" : r.kind === "market" ? "market" : channelOf(r.source);
      g.fillStyle = col[ch]; g.beginPath(); g.arc(X(r.t), Y(j), recs.length < 40 ? 2.8 : 1.7, 0, 7); g.fill();
    }
  }

  async function context(D, c) {
    const r = c.methods[R.method], el = $("#ctx"), seq = R.seq;
    // The toggle stays at the end of the first line; the reply opens on its own line below.
    const head = `<header><span><b>${esc(METHODS[R.method])}</b>, ${esc(depName(R.dep))}, day ${R.t}</span><button type="button" class="reply-toggle" aria-expanded="${R.showReply ? "true" : "false"}" aria-controls="ctx-reply">Full recorded reply</button><code id="ctx-reply" class="context-reply-code"${R.showReply ? "" : " hidden"}>${esc(r.raw)}</code></header>`;
    const wireReply = () => {
      const toggle = el.querySelector(".reply-toggle");
      toggle.onclick = () => {
        R.showReply = !R.showReply;
        toggle.setAttribute("aria-expanded", String(R.showReply));
        el.querySelector("#ctx-reply").hidden = !R.showReply;
      };
    };
    if (r.record_ix) {
      const records = r.record_ix.map(i => D.records[i]), limit = 8;
      const shown = R.showAll ? records : records.slice(0, limit);
      const count = records.length > shown.length ? `First ${shown.length} of ${records.length} records` : `${records.length} ${records.length === 1 ? "record" : "records"}`;
      el.innerHTML = head + `<div class="ledger"><div class="ledger-heading"><strong>${count}</strong><span>In prompt order</span></div>
        <div class="ledger-scroll"><table aria-label="Records in supplied prompt order"><thead><tr><th scope="col">Day</th><th scope="col">Source</th><th scope="col">Logged value</th></tr></thead><tbody>${shown.map(recordRow).join("")}</tbody></table></div>
        ${records.length > limit ? `<button type="button" class="ledger-more" id="ctx-all">${R.showAll ? "Show first " + limit : "Show all " + records.length + " records"}</button>` : ""}
        </div><details class="ledger-raw"><summary>Raw prompt records</summary><pre></pre></details>`;
      wireReply();
      el.querySelector("#ctx-all")?.addEventListener("click", () => {
        R.showAll = !R.showAll; context(D, c); el.querySelector("#ctx-all").focus({ preventScroll: true });
      });
      const raw = el.querySelector(".ledger-raw");
      raw.ontoggle = () => {
        if (raw.open && !raw.querySelector("pre").textContent) raw.querySelector("pre").textContent = "[" + records.map(x => x.text).join(",") + "]";
      };
    } else {
      el.innerHTML = head + `<pre>Loading the notes this memory system wrote…</pre>`;
      wireReply();
      const method = R.method, notes = await memText(R.dep);
      if (seq === R.seq) el.querySelector("pre").textContent = notes[c.t][method];
    }
  }

  async function publish() {
    const { env, agent } = deployments.get(R.dep);
    notice.hidden = true;
    R.showAll = false;
    await Promise.all([render(), typeof onSelectCase === "function" && onSelectCase(env, R.t, agent)]);
  }
  function stop() {
    R.run++; R.playing = false;
    clearTimeout(R.timer); R.timer = null;
    play.classList.remove("on"); play.setAttribute("aria-pressed", "false"); play.textContent = "Play";
    $("#workbench").classList.remove("is-playing");
    delete play.dataset.stepMs;
  }
  function queueNext(run) {
    const period = 1000 / Number(speed.value);
    play.dataset.stepMs = period;
    const delay = Math.max(0, R.lastStep + period - performance.now());
    R.timer = setTimeout(() => advance(run), delay);
  }
  async function advance(run) {
    if (run !== R.run) return;
    R.timer = null; R.lastStep = performance.now(); R.t++;
    try { await publish(); }
    catch (error) {
      if (run === R.run) {
        stop(); notice.hidden = false; notice.textContent = "This day could not be loaded. Choose a day or deployment to retry.";
      }
      console.error(error); return;
    }
    if (run !== R.run) return;
    if (R.t >= lastDay) stop(); else queueNext(run);
  }
  play.onclick = () => {
    if (R.playing) return stop();
    if (!R.dep) return;
    notice.hidden = true;
    if (R.t >= lastDay) R.t = firstDay - 1;
    R.playing = true; $("#workbench").classList.add("is-playing");
    play.dataset.stepMs = 1000 / Number(speed.value);
    play.classList.add("on"); play.setAttribute("aria-pressed", "true"); play.textContent = "Pause";
    advance(++R.run);
  };
  speed.onchange = () => {
    if (!R.playing) return;
    play.dataset.stepMs = 1000 / Number(speed.value);
    if (R.timer !== null) { clearTimeout(R.timer); queueNext(R.run); }
  };
  document.addEventListener("visibilitychange", () => { if (document.hidden && R.playing) stop(); });
  day.oninput = () => { stop(); R.t = +day.value; publish(); };
  sel.onchange = () => { stop(); R.dep = sel.value; publish(); };

  // aggregate table over all decisions
  const agg = m => { const rs = idx.rows; return { fid: rs.reduce((a, r) => a + r.m[m][1], 0) / rs.length, cor: rs.reduce((a, r) => a + r.m[m][2], 0) / rs.length, tok: rs.reduce((a, r) => a + r.m[m][3], 0) / rs.length }; };
  $("#n-dec").textContent = idx.rows.length;
  $("#read-table").innerHTML = `<thead><tr><th>Method</th><th>Fidelity %</th><th>Correctness %</th><th>History tokens</th></tr></thead><tbody>` +
    FORWARD.map(m => { const a = agg(m); return `<tr class="${OURS.has(m) ? "ours" : ""}" data-m="${m}"><td><button class="method-pick" aria-label="Inspect ${esc(METHODS[m])} context">${esc(METHODS[m])}</button></td><td>${pct(a.fid)}</td><td>${pct(a.cor)}</td><td>${a.tok.toFixed(2)}</td></tr>`; }).join("") + "</tbody>";
  $("#read-table").onclick = e => {
    const tr = e.target.closest("tr[data-m]");
    if (!tr) return;
    R.method = tr.dataset.m; R.showAll = false; render();
    bars.querySelector(`[data-m="${R.method}"] button.name`).focus({ preventScroll: true });
    $("#read-fig").scrollIntoView({ block: "center" });
  };

  initBudgetFigure(sweep, idx);
  let oldWidth = -1;
  new ResizeObserver(() => {
    const w = bars.clientWidth;
    if (w !== oldWidth) { oldWidth = w; if (w && R.dep) render(); }
  }).observe(bars);

  return {
    stop,
    inspect(method) {
      if (!FORWARD.includes(method)) return;
      R.method = method; R.showAll = false;
      if (R.dep) render();
    },
    follow(s) {
      const nextDep = `${s.env}_${s.agent || "B"}`;
      if (nextDep === R.dep && s.t === R.t) return;
      stop(); R.dep = nextDep; R.t = s.t; R.showAll = false; render();
    },
  };
}

