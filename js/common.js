// Shared data access, labels and small helpers.

const cache = new Map();
function cached(path, load) {
  if (!cache.has(path)) cache.set(path, load().catch(error => { cache.delete(path); throw error; }));
  return cache.get(path);
}

async function readText(path) {
  if (window.CM_ARCHIVE) {
    if (!Object.hasOwn(window.CM_ARCHIVE, path)) throw new Error("Missing archive entry " + path);
    return window.CM_ARCHIVE[path];
  }
  const response = await fetch(path);
  if (!response.ok) throw new Error("Could not load " + path + " (" + response.status + ")");
  return response.text();
}

async function inflate(base64) {
  const bin = atob(base64.trim()), bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).text();
}

export const getJSON = path => cached(path, async () => {
  const contents = await readText(path);
  return JSON.parse(window.CM_ARCHIVE ? await inflate(contents) : contents);
});
export const dep = id => getJSON(`data/deployments/${id}.json`);
export const decs = id => getJSON(`data/decisions/${id}.json`);
export const memText = id => {
  const path = `data/memory/${id}.txt`;
  return cached(path, async () => JSON.parse(await inflate(await readText(path))));
};

export const DEPTS = ["facilities", "laboratory", "packaging"];
export const DEPT_LABEL = { facilities: "Facilities", laboratory: "Laboratory", packaging: "Packaging" };
export const MARKET = "market:index";
export const SOURCES = [MARKET, ...DEPTS.flatMap(d => [`${d}:approved`, `${d}:draft`])];
export const channelOf = id => id === MARKET ? "market" : id.endsWith(":approved") ? "approved" : id.endsWith(":draft") ? "draft" : "settle";
export const deptOf = id => id.split(":")[0];

export const METHODS = {
  full: "Full history", recency: "Recency", bm25: "BM25", dense: "Dense retrieval",
  mem0: "Mem0", amem: "A-Mem", ama: "AMA-Agent", pcmci_plus: "PCMCI+", grace: "GRACE",
  correlation: "Marginal association", sparse_regression: "Sparse regression", all_sources: "All sources",
};
export const FORWARD = ["full", "recency", "bm25", "dense", "mem0", "amem", "ama", "pcmci_plus", "grace"];
export const BACKWARD = ["all_sources", "correlation", "sparse_regression", "pcmci_plus", "grace"];
export const OURS = new Set(["pcmci_plus", "grace"]);

export function sourceLabel(id, short = false) {
  if (id === MARKET) return "Market index";
  const [d, c] = id.split(":");
  if (c === "unit") return `${DEPT_LABEL[d]} price`;
  return short ? `${DEPT_LABEL[d]} ${c}` : `${DEPT_LABEL[d]} ${c} quote`;
}

export const $ = s => document.querySelector(s);
export const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const minus = v => v < 0 ? "−" : "";
export const money = v => `${minus(v)}${(Math.abs(v) / 100).toFixed(2)}`;            // logged in integer cents
export const fmtIndex = v => `${minus(v)}${Math.abs(v).toFixed(2)}`;
export const fmtTok = v => Math.round(v).toLocaleString("en-US");
// two decimals with ties to even, as the paper's tables were printed (40.625 -> 40.62)
export const pct = v => { const y = 10000 * v; let r = Math.round(y); if (Math.abs(y % 1) === 0.5 && r % 2) r -= 1; return (r / 100).toFixed(2); };
export const lagWord = l => l === 1 ? "yesterday" : `${l} days back`;
export const envName = e => `World ${+e.split("_")[1]}`;
export const depName = id => `${envName(id)}, Agent ${id.split("_")[2]}`;
export const unitOf = (parsed, dept) => { const v = parsed?.unit_cents?.[dept]; return Number.isInteger(v) ? v : null; };
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

// Resolve a color custom property (they use light-dark()) to an rgb() string canvas can use.
export function cssVar(name) {
  const p = document.createElement("span"); p.style.color = `var(${name})`; document.body.appendChild(p);
  const c = getComputedStyle(p).color; p.remove(); return c;
}

// A segmented group of pill buttons. Returns a setter for the pressed value.
export function pills(el, items, value, onPick) {
  el.innerHTML = items.map(([v, label]) => `<button class="pill" data-v="${esc(v)}" aria-pressed="${v === value}">${esc(label)}</button>`).join("");
  const set = v => el.querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", b.dataset.v === String(v)));
  el.onclick = e => { const b = e.target.closest("button[data-v]"); if (b) { set(b.dataset.v); onPick(b.dataset.v); } };
  return set;
}

// Count a number up or down in an element.
export function tweenNumber(el, from, to, ms, fmt) {
  cancelAnimationFrame(el._raf);
  if (reduced() || ms <= 0 || from === to) { el.textContent = fmt(to); return; }
  const t0 = performance.now();
  const step = now => {
    const k = Math.min(1, (now - t0) / ms), e = 1 - (1 - k) ** 3;
    el.textContent = fmt(from + (to - from) * e);
    if (k < 1) el._raf = requestAnimationFrame(step);
  };
  cancelAnimationFrame(el._raf); el._raf = requestAnimationFrame(step);
}

export function observeOnce(el, fn, threshold = 0.25) {
  const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { io.disconnect(); fn(); } }, { threshold });
  io.observe(el);
}
