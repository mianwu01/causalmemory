// Procurement environment for the sandbox. Mirrors tools/sandbox_ref.py exactly.
// Structure follows the paper's generator (behavior_mixture_design_v35.py).
// Market index is AR(1) with coefficient .7. Each quote is
// rint(10000 + 1000k + a*market + 60*noise) with independent noise, so the
// approved and draft quotes of a department share the market and nothing else.
// Days -9..0 are history that lags can reach. Settlements start on day 1.

export const DEPTS = ["facilities", "laboratory", "packaging"];
export const CHANNELS = ["approved", "draft"];
export const MARKET = "market:index";
export const SOURCES = [MARKET, ...DEPTS.flatMap(d => CHANNELS.map(c => `${d}:${c}`))];
export const DECISIONS = DEPTS.map(d => `${d}:unit`);
export const SERIES = [...SOURCES, ...DECISIONS];
export const TAU_MAX = 10;

export const GEN = { phi: 0.7, noise_sd: 60, base: 10000, step: 1000, qty: [1, 9], disc_mean: 200, disc_sd: 40 };

// Market loading that gives approved/draft correlation rho within a department.
export function strengthFor(rho, gen = GEN) {
  const varM = 1 / (1 - gen.phi ** 2);
  return Math.sqrt(rho * gen.noise_sd ** 2 / ((1 - rho) * varM));
}

export class RNG {
  constructor(seed) { this.a = seed >>> 0; this.spare = null; }
  u() {
    this.a = (this.a + 0x6D2B79F5) >>> 0;
    let t = this.a;
    t = Math.imul(t ^ (t >>> 15), t | 1) >>> 0;
    t = (t ^ ((t + (Math.imul(t ^ (t >>> 7), t | 61) >>> 0)) >>> 0)) >>> 0;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  n() {
    if (this.spare !== null) { const s = this.spare; this.spare = null; return s; }
    const u1 = Math.max(this.u(), 1e-12), u2 = this.u();
    const r = Math.sqrt(-2 * Math.log(u1));
    this.spare = r * Math.sin(2 * Math.PI * u2);
    return r * Math.cos(2 * Math.PI * u2);
  }
  int(lo, hi) { return lo + Math.floor(this.u() * (hi - lo + 1)); }
}

// rules: {dept: [[source, lag, weightPct], ...]}; sw = [day, rules2] or null. Returns days -9..T.
export function genEnv(seed, T, rules, sw = null, rho = 0.8, gen = GEN) {
  const r = new RNG(seed), a = strengthFor(rho, gen);
  let m = 0;
  const days = [];
  for (let t = -9; t <= T; t++) {
    m = gen.phi * m + r.n();
    const q = {};
    DEPTS.forEach((d, k) => {
      for (const c of CHANNELS) q[`${d}:${c}`] = Math.floor(gen.base + gen.step * k + a * m + gen.noise_sd * r.n() + 0.5);
    });
    const req = {};
    for (const d of DEPTS) req[d] = { qty: r.int(...gen.qty), discount: Math.floor(gen.disc_mean + gen.disc_sd * r.n() + 0.5) };
    days.push({ t, market: m, q, req });
  }
  days.forEach((day, i) => {
    const active = (!sw || day.t < sw[0]) ? rules : sw[1];
    day.settled = {};
    for (const [k, d] of DEPTS.entries()) {
      if (day.t < 1) { day.settled[d] = null; continue; }
      let acc = 0;
      for (const [s, l, w] of active[d]) {
        const past = days[i - l];
        // The market series is in index points. Use the generator's
        // noise-free quote for this department to express it in cents.
        const cents = s === MARKET ? Math.floor(gen.base + gen.step * k + a * past.market + 0.5) : past.q[s];
        acc += w * cents;
      }
      const unit = Math.floor((acc + 50) / 100) - day.req[d].discount;
      day.settled[d] = { unit, total: unit * day.req[d].qty };
    }
  });
  return days;
}

// Rows are days -9..fitDays, columns are SERIES. Decisions add back the public discount.
export function panel(days, fitDays) {
  return days.filter(day => day.t <= fitDays).map(day => [
    day.market, ...SOURCES.slice(1).map(s => day.q[s]),
    ...DEPTS.map(d => day.settled[d] === null ? NaN : day.settled[d].unit + day.req[d].discount),
  ]);
}

// Paper constraints: 1..3 terms (at least 2 when a draft is mixed in), distinct
// lags, weights in steps of 5 with each at least 20. Agent B mixes one draft
// term into one or two departments.
const SPLITS = { 1: [[100]], 2: [], 3: [] };
for (let a = 20; a <= 100; a += 5) for (let b = 20; b <= 100; b += 5) {
  if (a + b === 100) SPLITS[2].push([a, b]);
  for (let c = 20; c <= 100; c += 5) if (a + b + c === 100) SPLITS[3].push([a, b, c]);
}
export function randomRule(r, agent) {
  const mixed = new Set();
  if (agent === "B") { const n = r.int(1, 2); while (mixed.size < n) mixed.add(DEPTS[r.int(0, 2)]); }
  const rules = {};
  for (const d of DEPTS) {
    const isMixed = mixed.has(d), k = r.int(isMixed ? 2 : 1, 3), lags = [];
    while (lags.length < k) { const l = r.int(1, TAU_MAX); if (!lags.includes(l)) lags.push(l); }
    const weights = SPLITS[k][r.int(0, SPLITS[k].length - 1)];
    const draftIdx = isMixed ? r.int(0, k - 1) : -1;
    rules[d] = lags.map((l, j) => [`${d}:${j === draftIdx ? "draft" : "approved"}`, l, weights[j]]);
  }
  return rules;
}
