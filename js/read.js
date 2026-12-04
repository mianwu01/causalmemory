import { $, BACKWARD, channelOf, decs, DEPTS, DEPT_LABEL, depName, FORWARD, METHODS, money, OURS, unitOf } from "./common.js";
import { auditStats } from "./audit.js";

const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
const price = value => value === null ? "No price returned" : "$" + money(value);

function reading(value, fraction) {
  return '<td><div class="exp-reading"><span>' + value + '</span><i aria-hidden="true" style="--amount:' +
    (100 * fraction) + '%"></i></div></td>';
}

function resultRow(method, first, second) {
  return '<tr data-method="' + method + '"' + (OURS.has(method) ? ' class="exp-causal"' : '') +
    '><th scope="row">' + METHODS[method] + '</th>' + first + second + '</tr>';
}

export function initSourceResults(index) {
  const totals = BACKWARD.map(method => ({ method, ...auditStats(index, method) }));
  const { n, active } = totals[0];
  $("#audit-intro").textContent = "For each of " + n +
    " decisions, we raised one source at a time and checked whether a price changed. Precision is the share of selected sources that changed a price. Recall is the share of all " +
    number.format(active) + " confirmed decision–source pairs the method found.";
  $("#source-results tbody").innerHTML = totals.map(({method, prec, rec}) =>
    resultRow(method, reading(number.format(prec * 100) + "%", prec), reading(number.format(rec * 100) + "%", rec))).join("");
}

const DRAFT_METHODS = ["sparse_regression", "pcmci_plus", "grace"];
const usesDraft = sources => sources.some(source => channelOf(source) === "draft");

export function initDraftResults(index) {
  const audited = index.rows.filter(row => row.iv);
  const used = audited.filter(row => usesDraft(row.truth)), clean = audited.filter(row => !usesDraft(row.truth));
  $("#drafts-intro").textContent = "Raising the draft quotes changed the price in " + used.length + " of the " + audited.length +
    " decisions. A method flags a decision if a draft is among the sources it selected.";
  $("#drafts-caught").textContent = "Caught, of " + used.length + " that used a draft";
  $("#drafts-false").textContent = "False alarms, of " + clean.length + " that did not";
  $("#draft-results tbody").innerHTML = DRAFT_METHODS.map(method => {
    const caught = used.filter(row => usesDraft(row.sel[method])).length;
    const alarms = clean.filter(row => usesDraft(row.sel[method])).length;
    return resultRow(method, reading(caught, caught / used.length), reading(alarms, alarms / clean.length));
  }).join("");
}

export function initRead(index) {
  const rows = index.rows, count = rows.length;
  const totals = FORWARD.map(method => ({
    method,
    mean: rows.reduce((sum, row) => sum + row.m[method][3], 0) / count,
    matches: rows.reduce((sum, row) => sum + row.m[method][1], 0),
  }));
  const maxTokens = Math.max(...totals.map(row => row.mean));
  $("#comparison-intro").textContent = "Each method supplied history for the same " + count +
    " decisions. A replay matches when all three unit prices and all three order totals match the full-history decision.";
  $("#method-results tbody").innerHTML = totals.map(({method, mean, matches}) =>
    resultRow(method, reading(number.format(mean), mean / maxTokens), reading(matches + " / " + count, matches / count))).join("");

  const misses = rows.filter(row => !row.m.pcmci_plus[1]);
  const incomplete = misses.filter(row => !row.m.pcmci_plus[0]).length;
  $("#mismatch-count").textContent = misses.length + " PCMCI+ decisions";
  const detail = $("#mismatches"), menu = $("#mismatch-order"), result = $("#mismatch-result");
  menu.replaceChildren(...misses.map((row, i) => new Option(depName(row.dep) + ", day " + row.t, String(i))));
  $("#mismatch-note").textContent = "Of these " + misses.length + " replays, " + incomplete +
    " returned an incomplete set of prices and " + (misses.length - incomplete) + " returned three prices with a difference.";
  let revision = 0;
  async function inspect() {
    const latest = ++revision, row = misses[menu.selectedIndex];
    if (!row || !detail.open) return;
    const decision = (await decs(row.dep))[row.t];
    if (latest !== revision) return;
    const full = decision.methods.full.parsed, replay = decision.methods.pcmci_plus.parsed;
    const different = DEPTS.filter(dept => unitOf(full, dept) !== unitOf(replay, dept));
    result.innerHTML = '<table class="exp-prices"><thead><tr><th scope="col">Department</th><th scope="col">Full history</th><th scope="col">PCMCI+</th></tr></thead><tbody>' +
      DEPTS.map(dept => '<tr><th scope="row">' + DEPT_LABEL[dept] + '</th><td>' + price(unitOf(full, dept)) +
        '</td><td' + (different.includes(dept) ? ' class="exp-different"' : '') + '>' + price(unitOf(replay, dept)) + '</td></tr>').join("") + '</tbody></table>';
  }
  detail.addEventListener("toggle", inspect);
  menu.addEventListener("change", inspect);
}
