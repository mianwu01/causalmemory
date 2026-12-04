// "Two agents, one order": the showcase decision, read straight from the archive.
// Each method reveals the active agent's rule when its comparison is complete.

import { $, dep, decs, getJSON, DEPT_LABEL, money, reduced } from "./common.js";
import { createPairFigure } from "./pair-figure.js";
import { quoteEvidence } from "./pair-evidence.js";

const ORDER_DAY = 10;
const STEP_MS = 3000, SCAN_MS = 135;
const WINDOW = ORDER_DAY - 1;
const STEPS = {
  retrieval: ["Search", "Budget", "Compare"],
  correlation: ["Past orders", "Association", "Today"],
  causal: ["Past orders", "Hold others fixed", "Today"],
};
const AGENTS = ["A", "B"];
const channelOf = id => id.split(":")[1];
const plural = (count, word) => count + " " + word + (count === 1 ? "" : "s");
const ago = lag => lag === 1 ? "yesterday" : lag + " days ago";
const sameSet = (a, b) => a.size === b.size && [...a].every(key => b.has(key));
const list = names => names.length < 2 ? names.join("") : names.slice(0, -1).join(", ") + " and " + names.at(-1);

export async function initPair() {
  const root = $("#example");
  if (!root) return;
  const man = await getJSON("data/manifest.json");
  const { env, t, dept } = man.showcase;
  const delta = man.intervention_delta;
  const [deployments, decisions] = await Promise.all([
    Promise.all(AGENTS.map(agent => dep(env + "_" + agent))),
    Promise.all(AGENTS.map(agent => decs(env + "_" + agent))),
  ]);
  const days = Array.from({ length: WINDOW }, (_, index) => index + 1);
  const archiveDay = day => t - ORDER_DAY + day;
  const sources = { approved: dept + ":approved", draft: dept + ":draft" };
  const target = dept + ":unit";

  // Everything shown below is looked up here, once, from the recorded run.
  const model = Object.fromEntries(AGENTS.map((agent, index) => {
    const d = deployments[index], decision = decisions[index][t];
    const byDay = new Map(d.days.map(day => [day.t, day]));
    const request = byDay.get(t).req[dept];
    const ledger = Object.fromEntries(Object.entries(sources).map(([row, id]) => [row, days.map(day => byDay.get(archiveDay(day)).q[id])]));
    const terms = d.rule.filter(term => term.dept === dept).map(term => ({
      row: channelOf(term.source), lag: term.lag, day: ORDER_DAY - term.lag, weight: term.weight_pct, value: byDay.get(t - term.lag).q[term.source],
    })).sort((a, b) => b.lag - a.lag);
    const price = decision.reference.full[dept].unit;
    const replay = decision.interventions.by_source[sources.draft];
    const raised = replay?.valid ? replay.parsed.unit_cents[dept] : null;
    const cells = name => {
      const edges = d.recovered[name].edges.filter(edge => edge.target === target);
      const inLedger = edges.filter(edge => Object.values(sources).includes(edge.var) && edge.lag <= WINDOW);
      return new Set(inLedger.map(edge => channelOf(edge.var) + "@" + (ORDER_DAY - edge.lag)));
    };
    const pcmci = cells("pcmci_plus");
    const search = decision.methods.bm25;
    const returned = search.record_ix.map(index => d.records[index]).filter(record => record.kind === "quote" &&
      Object.values(sources).includes(record.source) && record.t >= archiveDay(1) && record.t < t);
    return [agent, {
      id: agent, request, ledger, terms, price, raised, payload: decision.request_payload,
      rule: new Set(terms.map(term => term.row + "@" + term.day)),
      usesDraft: decision.attribution.truth.active.includes(sources.draft),
      correlation: cells("correlation"), pcmci,
      evidence: quoteEvidence(d, man.fit_days, sources, dept, ORDER_DAY, pcmci),
      returned: returned.map(record => channelOf(record.source) + "@" + (record.t - archiveDay(1) + 1)),
      recordsRead: search.record_ix.length, tokensRead: search.history_tokens,
    }];
  }));

  const first = model[AGENTS[0]];
  const sameInputs = AGENTS.every(agent => JSON.stringify(model[agent].ledger) === JSON.stringify(first.ledger)
    && JSON.stringify(model[agent].payload) === JSON.stringify(first.payload));
  if (!sameInputs) console.warn("The showcase agents did not receive the same order and ledger.");

  const state = { agent: AGENTS[0], method: null, step: 0, raised: false, editing: false };
  const edits = new Map();
  const revealedRules = new Set();
  let resultRuleDismissed = false;
  let scanTimer, replayTimer, scanning = 0, playing = false;
  const figure = createPairFigure($("#pair-plot"), agent => choose({ agent }), toggleQuote);

  function toggleQuote(key) {
    if (!state.editing) return;
    const original = model[state.agent].rule;
    const selected = new Set(edits.get(state.agent) ?? original);
    if (selected.has(key)) selected.delete(key);
    else selected.add(key);
    if (sameSet(selected, original)) edits.delete(state.agent);
    else edits.set(state.agent, selected);
    render();
  }

  function currentRule(id) {
    const original = model[id], selected = edits.get(id);
    if (!selected) return original;
    const terms = [];
    for (const day of days) {
      for (const row of Object.keys(sources)) {
        if (selected.has(row + "@" + day)) terms.push({ day, row, lag: ORDER_DAY - day, value: original.ledger[row][day - 1] });
      }
    }
    const average = terms.length !== original.terms.length;
    terms.forEach((term, i) => { term.weight = average ? 1 : original.terms[i].weight; });
    const agent = { ...original, terms, rule: selected, custom: true, average, usesDraft: terms.some(term => term.row === "draft") };
    agent.price = settle(agent, false).unit;
    agent.raised = settle(agent, true).unit;
    return agent;
  }

  function ruleSentence(agent) {
    if (!agent.terms.length) return "Choose a quote in the timeline to set this agent’s price.";
    if (agent.average) {
      if (agent.terms.length === 1) {
        const term = agent.terms[0];
        return "Use the " + term.row + " quote from " + ago(term.lag) + ", then subtract the unit discount.";
      }
      const grouped = Object.keys(sources).flatMap(row => {
        const dates = agent.terms.filter(term => term.row === row).map(term => term.day);
        return dates.length ? [row + (dates.length === 1 ? " on day " : " on days ") + list(dates.map(String))] : [];
      });
      return "Average the " + plural(agent.terms.length, "quote") + " (" + grouped.join(" and ") + "), then subtract the unit discount.";
    }
    const parts = agent.terms.map(term => term.weight + "% of the " + term.row + " quote from " + ago(term.lag));
    return parts.join(" plus ") + ", minus the discount.";
  }
  // The same arithmetic the agent was told to do: weigh, round half up, subtract the discount.
  function settle(agent, raised) {
    const terms = agent.terms.map(term => ({ ...term, shown: term.value + (raised && term.row === "draft" ? delta : 0) }));
    const weight = terms.reduce((total, term) => total + term.weight, 0);
    const sum = terms.reduce((total, term) => total + term.weight * term.shown, 0);
    return { terms, unit: weight ? Math.floor(sum / weight + .5) - agent.request.discount : null };
  }

  const allQuotes = new Set(Object.keys(sources).flatMap(row => days.map(day => row + "@" + day)));

  function findings(agent, revealed) {
    const name = "Agent " + agent.id;
    const { method, step } = state;
    if (!method) return { idle: true, kept: revealed ? agent.rule : new Set(), count: "", text: "Choose a method to see how it selects quotes for this order." };
    const past = agent.evidence.n + " earlier orders";
    if (state.method === "retrieval") {
      if (step === 0) return { kept: new Set(), scan: true, text: "Today’s order names no earlier day. Follow the visible quotes in the order a keyword search returned them." };
      const kept = new Set(agent.returned);
      if (step === 1) return { kept, text: "All " + agent.recordsRead + " returned records fit in the budget (" + agent.tokensRead.toLocaleString("en-US") + " history tokens), including every quote shown here." };
      return { kept, text: "Retrieval kept both rows. The solid lines show the " + agent.rule.size + " quotes " + name + " actually used." };
    }
    if (step === 0) return {
      kept: new Set(), candidates: allQuotes, view: "raw", count: past,
      text: method === "correlation" ? "Take the column marked −5 days. For each past order, it pairs the quote from five days earlier with the price " + name + " set on that order." :
        "Start with the same past orders. A draft can rise with the price even when the agent used an approved quote that moved with it.",
    };
    if (method === "correlation") {
      const kept = agent.correlation;
      if (step === 1) return { kept, view: "score", text: "An upward tilt means higher quotes went with higher prices. The filled boxes mark the time gaps where that tilt held up across the past orders." };
      const selected = "Those same positions select " + kept.size + " quotes for today";
      const extra = [...kept].filter(key => !agent.rule.has(key)).length;
      return { kept, text: selected + ", including " + extra + " outside " + name + "’s rule." };
    }
    const kept = agent.pcmci;
    if (step === 1) return { kept, view: "adjusted", text: agent.id === "B" ?
      "Hold the other linked quotes fixed. The drafts one and two days back flatten, while the draft five days back still slopes upward." :
      "Hold the other linked quotes fixed. The draft plots flatten, while the approved quotes three and five days back still track the price." };
    const quotes = Object.keys(sources).flatMap(row => {
      const dates = days.filter(day => kept.has(row + "@" + day));
      if (dates.length === 0) return [];
      return ["the " + row + (dates.length === 1 ? " quote from day " : " quotes from days ") + list(dates.map(String))];
    });
    const text = quotes.length ? "Applying those time gaps to day " + ORDER_DAY + " selects " + list(quotes) + "." :
      "No recovered links point to quotes in this window.";
    return { kept, text };
  }

  function render({ instant = false, announce = true } = {}) {
    const agent = currentRule(state.agent), name = "Agent " + agent.id;
    const raised = state.raised && agent.raised !== null;
    const now = settle(agent, raised), shownPrice = raised ? agent.raised : agent.price;
    const showRule = Boolean(state.editing || agent.custom);
    const finalStep = !showRule && state.method !== null && state.step === 2;
    const revealed = revealedRules.has(agent.id) || (finalStep && !resultRuleDismissed);
    const result = showRule ? { kept: revealed ? agent.rule : allQuotes, text: "" } : findings(agent, revealed);
    const priceLabel = shownPrice === null ? "—" : money(shownPrice);

    root.querySelectorAll("[data-pair-agent]").forEach(button => button.setAttribute("aria-pressed", String(button.dataset.pairAgent === state.agent)));
    root.querySelectorAll("[data-pair-method]").forEach(button => button.setAttribute("aria-pressed", String(!showRule && button.dataset.pairMethod === state.method)));
    root.querySelectorAll("[data-pair-raised]").forEach(button => button.setAttribute("aria-pressed", String((button.dataset.pairRaised === "true") === state.raised)));

    $("#pair-value-who").textContent = name + "’s " + (agent.custom ? "edited price" : raised ? "replayed price" : "price");
    $("#pair-value-short").textContent = raised ? "Replayed" : "Price";
    $("#pair-value").textContent = priceLabel;
    $("#pair-order-text").textContent = "Day " + ORDER_DAY + ". " + agent.request.qty + " " + DEPT_LABEL[dept] + " units, " + money(agent.request.discount) +
      " off each. Nothing in it points to an earlier day.";
    $("#pair-rule-title").textContent = name + "’s private rule";
    const toggle = $("#pair-rule-toggle");
    toggle.setAttribute("aria-expanded", String(revealed));
    toggle.title = (revealed ? "Hide " : "Reveal ") + name + "’s private rule";
    toggle.setAttribute("aria-label", toggle.title);
    $("#pair-rule-details").hidden = !revealed;
    const origin = $("#pair-rule-origin");
    origin.hidden = revealed && !agent.custom;
    origin.textContent = agent.custom ? "Your edited version." : "Written in its prompt. No memory method reads it.";
    $("#pair-rule-text").textContent = revealed ? ruleSentence(agent).replace(/^./, letter => letter.toUpperCase()) : "";
    $("#pair-rule-flag").hidden = !revealed || !agent.usesDraft;
    // Show the sum only when it reproduces the recorded price to the cent.
    const sum = $("#pair-rule-sum");
    sum.hidden = !revealed || shownPrice === null || now.unit !== shownPrice;
    sum.replaceChildren();
    if (!sum.hidden) {
      const inputs = agent.average ? money(now.terms.reduce((total, term) => total + term.shown, 0)) +
        (now.terms.length > 1 ? " ÷ " + now.terms.length : "") :
        now.terms.map(term => (term.weight / 100).toFixed(2) + " × " + money(term.shown)).join(" + ");
      sum.append(document.createTextNode(inputs + " − " + money(agent.request.discount) + " = "),
        Object.assign(document.createElement("b"), { textContent: priceLabel }));
    }

    $("#pair-edit").disabled = !revealed;
    $("#pair-edit").title = revealed ? "" : "Reveal the private rule to edit it";
    $("#pair-edit").setAttribute("aria-pressed", String(state.editing));
    $("#pair-edit").textContent = state.editing ? "Done editing" : "Edit rule";
    $("#pair-edit-help").hidden = !showRule || !revealed;
    $("#pair-reset").hidden = !agent.custom;
    $("#pair-edit-instruction").textContent = state.editing ? "Select or clear quotes for " + name + ". With two quotes, the earlier one gets " +
      model[agent.id].terms[0].weight + "% (approved first on the same day). Other selections use the average." :
      "Showing your edited rule for " + name + ".";
    $(".pair-finding", root).hidden = showRule;

    $("#pair-steps").hidden = !state.method || showRule;
    if (state.method) root.querySelectorAll("[data-pair-step]").forEach((button, i) => {
      button.textContent = (i + 1) + " " + STEPS[state.method][i];
      if (i === state.step) button.setAttribute("aria-current", "step");
      else button.removeAttribute("aria-current");
    });
    $("#pair-play").textContent = playing ? "Pause" : "Replay";
    $("#pair-count").textContent = showRule ? "" : result.count ?? (result.kept.size + " of " + allQuotes.size + " quotes kept");
    $("#pair-kept").textContent = result.text;
    const axisNote = result.view === "adjusted" ?
      "Each dot is one past order after removing what the other linked quotes already explain. Its quote runs across and its price before the discount runs up." :
      result.view === "score" ? "The number r measures how closely the earlier quote and the unit price move together." : "";
    $("#pair-axes").textContent = axisNote;
    $("#pair-axes").hidden = !axisNote;

    $("#pair-raise").textContent = "Raise every draft by " + money(delta);
    const replay = $("#pair-replay-result");
    if (agent.custom) {
      replay.textContent = shownPrice === null ? "No quotes selected." :
        name + "’s edited rule gives " + priceLabel + (raised ? " with draft quotes raised by " + money(delta) : " using the logged quotes") + ".";
    }
    else if (!state.raised) replay.textContent = "Raise the drafts to test whether the price changes.";
    else if (agent.raised === null) replay.textContent = "No valid replay was recorded for " + name + ".";
    else if (agent.raised === agent.price) replay.textContent = name + "’s price stays at " + money(agent.price) + "." +
      (revealed ? " Its rule has no draft in it." : "");
    else {
      const moved = agent.raised - agent.price, term = agent.terms.find(item => item.row === "draft");
      replay.textContent = name + "’s price goes from " + money(agent.price) + " to " + money(agent.raised) + ".";
      if (revealed) replay.textContent += " The " + money(Math.abs(moved)) + (term && Math.round(term.weight * delta / 100) === moved ?
        " is " + term.weight + "% of " + money(delta) + ", the draft’s share in its rule." : " comes from the draft in its rule.");
    }

    $("#pair-foot-text").hidden = !showRule;
    $("#pair-foot-text").textContent = showRule ? "The evaluation uses the agents’ original rules." : "";

    figure.update({
      days, today: ORDER_DAY, editing: state.editing, instant, raised: state.raised, kept: result.kept, candidates: result.candidates, logged: agent.ledger,
      view: result.view, evidence: agent.evidence, scan: result.scan, idle: result.idle,
      compare: revealed || finalStep,
      values: { approved: agent.ledger.approved, draft: agent.ledger.draft.map(value => value + (state.raised ? delta : 0)) },
      agents: AGENTS.map(id => {
        const other = currentRule(id), show = state.raised && other.raised !== null;
        const showLinks = finalStep ? id === state.agent : revealed && revealedRules.has(id);
        const visibleTerms = showLinks ? other.terms : [];
        return { id, active: id === state.agent, terms: visibleTerms, average: other.average, price: show ? other.raised : other.price, delta: show ? other.raised - other.price : 0 };
      }),
    });
    if (result.scan) paintScan();
    const summary = showRule && revealed ? plural(agent.terms.length, "quote") + " in the rule" : $("#pair-count").textContent;
    $("#pair-plot").setAttribute("aria-label", (result.view ? "Historical quotes by days before each order" :
      "Ledger of " + DEPT_LABEL[dept] + " quotes for days 1 to " + WINDOW) + "." + (summary ? " " + summary + "." : ""));
    if (announce) $("#pair-live").textContent = name + ", " + (shownPrice === null ? "no price yet" : "price " + priceLabel) + ". " + summary + ". " + result.text +
      (state.raised ? " " + replay.textContent : "");
  }

  function paintScan() {
    const order = model[state.agent].returned;
    figure.showReturned(order, scanning);
    $("#pair-count").textContent = scanning + " of " + order.length + " returned";
  }

  function stop() {
    clearInterval(scanTimer);
    clearTimeout(replayTimer);
    playing = false;
    $("#pair-play").textContent = "Replay";
  }

  function enterStep() {
    clearInterval(scanTimer);
    const order = model[state.agent].returned;
    const scan = state.method === "retrieval" && state.step === 0 && !state.editing && !edits.has(state.agent);
    scanning = scan && reduced() ? order.length : 0;
    render();
    if (scan && scanning < order.length) scanTimer = setInterval(() => {
      scanning++;
      paintScan();
      if (scanning >= order.length) clearInterval(scanTimer);
    }, SCAN_MS);
    if (playing && state.step < 2) replayTimer = setTimeout(() => {
      state.step++;
      enterStep();
    }, scan ? Math.max(STEP_MS, order.length * SCAN_MS + 1000) : STEP_MS);
    else if (playing) stop();
  }

  function choose(change) {
    stop();
    if (change.method || change.agent || "step" in change) resultRuleDismissed = false;
    if (change.method) {
      edits.clear();
      state.editing = false;
      state.step = 0;
      playing = true;
    }
    if ("raised" in change && state.method) state.step = 2;
    if (change.agent && !revealedRules.has(change.agent)) state.editing = false;
    Object.assign(state, change);
    enterStep();
  }
  matchMedia("(prefers-reduced-motion: reduce)").addEventListener("change", event => {
    if (event.matches) {
      stop();
      enterStep();
    }
  });
  root.addEventListener("click", event => {
    const button = event.target.closest("button");
    if (!button) return;
    if (button.id === "pair-rule-toggle") {
      if (button.getAttribute("aria-expanded") === "true") {
        revealedRules.delete(state.agent);
        resultRuleDismissed = state.method !== null && state.step === 2;
        state.editing = false;
      } else revealedRules.add(state.agent);
      render();
    }
    else if (button.id === "pair-edit") {
      revealedRules.add(state.agent);
      choose({ editing: !state.editing });
      if (state.editing) $("#pair-edit-help").scrollIntoView({ block: "nearest" });
    }
    else if (button.id === "pair-reset") {
      edits.delete(state.agent);
      choose({ editing: false });
      $("#pair-edit").focus({ preventScroll: true });
    }
    else if (button.dataset.pairAgent) choose({ agent: button.dataset.pairAgent });
    else if (button.dataset.pairMethod) choose({ method: button.dataset.pairMethod });
    else if (button.hasAttribute("data-pair-step")) choose({ step: Number(button.dataset.pairStep) });
    else if (button.id === "pair-play") {
      if (playing) stop();
      else choose({ method: state.method });
    }
    else if (button.dataset.pairRaised) choose({ raised: button.dataset.pairRaised === "true" });
  });

  render({ instant: true, announce: false });
  root.dataset.ready = "true";
}
