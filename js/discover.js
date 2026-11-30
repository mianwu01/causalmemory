// In-browser structure discovery for the sandbox. Mirrors discover() in
// tools/sandbox_ref.py: Lasso screen chosen by extended BIC, then repeated
// partial-correlation tests of each screened candidate given all the others,
// Benjamini-Hochberg across candidates, dropping the weakest until all pass.

import { SERIES, TAU_MAX } from "./sim.js";

export function laggedDesign(P, targetCol) {
  const n = P.length, names = [], cols = [];
  SERIES.forEach((s, j) => {
    for (let l = 1; l <= TAU_MAX; l++) {
      names.push([s, l]);
      const col = [];
      for (let t = TAU_MAX; t < n; t++) col.push(P[t - l][j]);
      cols.push(col);
    }
  });
  const X = [], y = [];
  for (let i = 0, t = TAU_MAX; t < n; t++, i++) {
    const row = cols.map(c => c[i]), yy = P[t][targetCol];
    if (Number.isNaN(yy) || row.some(Number.isNaN)) continue;
    X.push(row); y.push(yy);
  }
  return { X, y, names };
}

const colOf = (X, j) => X.map(r => r[j]);

function standardizeCols(cols) {
  return cols.map(c => {
    const n = c.length, mu = c.reduce((a, b) => a + b, 0) / n;
    let sd = Math.sqrt(c.reduce((a, b) => a + (b - mu) ** 2, 0) / n);
    if (sd === 0) sd = 1;
    return c.map(v => (v - mu) / sd);
  });
}

const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

// Orthonormal basis of the given columns (modified Gram-Schmidt, twice).
function basis(cols) {
  const Q = [];
  for (const c of cols) {
    let v = c.slice();
    for (let pass = 0; pass < 2; pass++)
      for (const q of Q) { const a = dot(v, q); for (let i = 0; i < v.length; i++) v[i] -= a * q[i]; }
    const nv = Math.sqrt(dot(v, v)), nc = Math.sqrt(dot(c, c));
    if (nv > 1e-10 * Math.max(nc, 1)) Q.push(v.map(x => x / nv));
  }
  return Q;
}

function residual(v, Q) {
  const r = v.slice();
  for (let pass = 0; pass < 2; pass++)
    for (const q of Q) { const a = dot(r, q); for (let i = 0; i < r.length; i++) r[i] -= a * q[i]; }
  return r;
}

function lassoCD(Xc, y, alpha, w0, iters = 2000, tol = 1e-7) {
  const n = y.length, p = Xc.length;
  const w = w0 ? w0.slice() : new Array(p).fill(0);
  const col = Xc.map(c => dot(c, c) / n);
  const resid = y.slice();
  for (let j = 0; j < p; j++) if (w[j] !== 0) for (let i = 0; i < n; i++) resid[i] -= Xc[j][i] * w[j];
  for (let it = 0; it < iters; it++) {
    let mx = 0;
    for (let j = 0; j < p; j++) {
      const old = w[j], rho = dot(Xc[j], resid) / n + col[j] * old;
      const nw = Math.sign(rho) * Math.max(Math.abs(rho) - alpha, 0) / col[j];
      if (nw !== old) {
        const dlt = nw - old;
        for (let i = 0; i < n; i++) resid[i] -= Xc[j][i] * dlt;
        w[j] = nw; mx = Math.max(mx, Math.abs(dlt));
      }
    }
    if (mx < tol) break;
  }
  return w;
}

function lgamma(x) {
  const c = [76.18009172947146, -86.50532032941677, 24.01409824083091,
    -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
  let y = x, tmp = x + 5.5;
  tmp -= (x + 0.5) * Math.log(tmp);
  let ser = 1.000000000190015;
  for (const v of c) ser += v / ++y;
  return -tmp + Math.log(2.5066282746310005 * ser / x);
}

export function lassoScreen(X, y) {
  const Xs = standardizeCols(X[0].map((_, j) => colOf(X, j)));
  const ys = standardizeCols([y])[0];
  const n = ys.length, p = Xs.length;
  let best = null, w = null;
  for (let k = 0; k < 14; k++) {
    const a = 10 ** (Math.log10(0.2) + (k / 13) * (-4 - Math.log10(0.2)));
    w = lassoCD(Xs, ys, a, w);
    const S = [];
    w.forEach((v, j) => { if (Math.abs(v) > 1e-10) S.push(j); });
    if (S.length === 0 || S.length >= n - 2) continue;
    const r = residual(ys, basis(S.map(j => Xs[j])));
    const rss = dot(r, r), m = S.length;
    const logC = lgamma(p + 1) - lgamma(m + 1) - lgamma(p - m + 1);
    const bic = n * Math.log(Math.max(rss / n, 1e-300)) + m * Math.log(n) + 2 * logC;
    if (!best || bic < best[0]) best = [bic, S];
  }
  return best ? best[1] : [];
}

// Regularized incomplete beta, Numerical Recipes betacf.
function betacf(a, b, x) {
  const FPMIN = 1e-300;
  let qab = a + b, qap = a + 1, qam = a - 1, c = 1, d = 1 - qab * x / qap;
  if (Math.abs(d) < FPMIN) d = FPMIN;
  d = 1 / d; let h = d;
  for (let m = 1; m <= 300; m++) {
    const m2 = 2 * m;
    let aa = m * (b - m) * x / ((qam + m2) * (a + m2));
    d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d; h *= d * c;
    aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2));
    d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d; const del = d * c; h *= del;
    if (Math.abs(del - 1) < 1e-15) break;
  }
  return h;
}

function ibeta(a, b, x) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  return x < (a + 1) / (a + b + 2) ? bt * betacf(a, b, x) / a : 1 - bt * betacf(b, a, 1 - x) / b;
}

// Two-sided p-value of Student's t.
export const tPvalue = (t, df) => ibeta(df / 2, 0.5, df / (df + t * t));

export function pcorr(X, y, c, Z) {
  const n = y.length;
  const Q = basis([new Array(n).fill(1), ...Z.map(z => colOf(X, z))]);
  const ry = residual(y, Q), rc = residual(colOf(X, c), Q);
  const den = Math.sqrt(dot(ry, ry) * dot(rc, rc));
  let r = den === 0 ? 0 : dot(ry, rc) / den;
  r = Math.max(Math.min(r, 1 - 1e-15), -1 + 1e-15);
  const df = n - Z.length - 2, t = r * Math.sqrt(df / (1 - r * r));
  return [r, tPvalue(Math.abs(t), df)];
}

export function bh(ps) {
  const m = ps.length, order = ps.map((p, i) => [p, i]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const q = new Array(m); let prev = 1;
  for (let k = m - 1; k >= 0; k--) {
    const [p, i] = order[k];
    prev = Math.min(prev, p * m / (k + 1)); q[i] = prev;
  }
  return q;
}

const byVarLag = (a, b) => a.var < b.var ? -1 : a.var > b.var ? 1 : a.lag - b.lag;

export function discover(X, y, names, qThr = 1e-5) {
  let S = lassoScreen(X, y);
  const screened = S.map(c => ({ var: names[c][0], lag: names[c][1] }));
  const dropped = [];   // candidates in the order the tests removed them, for the sandbox animation
  while (S.length) {
    const res = S.map(c => [c, ...pcorr(X, y, c, S.filter(o => o !== c))]);
    const q = bh(res.map(r => r[2]));
    let worst = 0;
    q.forEach((v, i) => { if (v > q[worst]) worst = i; });
    if (q[worst] <= qThr)
      return { edges: res.map(([c, r], i) => ({ var: names[c][0], lag: names[c][1], r, q: q[i] })).sort(byVarLag), screened, dropped };
    dropped.push({ var: names[res[worst][0]][0], lag: names[res[worst][0]][1], q: q[worst] });
    S = S.filter(c => c !== res[worst][0]);
  }
  return { edges: [], screened, dropped };
}

export function correlationSelect(X, y, names, qThr = 0.05) {
  const rs = names.map((_, c) => pcorr(X, y, c, []));
  const q = bh(rs.map(r => r[1]));
  return names.map((nm, c) => ({ var: nm[0], lag: nm[1], r: rs[c][0], q: q[c] })).filter(e => e.q <= qThr);
}
