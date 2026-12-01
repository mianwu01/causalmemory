import { $, DEPTS, SOURCES, envName, getJSON } from "./common.js";
import { Loom } from "./loom.js";
import { initRead } from "./read.js";
import { initFind } from "./find.js";
import { initCause } from "./cause.js";
import { initAudit } from "./audit.js";
import { initLab } from "./lab.js";
import { initCase } from "./case.js";
import { initNightTrain } from "./night-train.js";

const tabs = [...document.querySelectorAll("[data-tab]")];
const tabNames = tabs.map(a => a.dataset.tab);
const route = () => location.hash.slice(1).split("?")[0];
const params = () => new URLSearchParams(location.hash.includes("?") ? location.hash.split("?")[1] : location.search);

async function copyText(text, button, fallback) {
  try {
    await navigator.clipboard.writeText(text);
    const initial = button.dataset.original || button.textContent;
    button.dataset.original = initial;
    button.textContent = "Copied";
    clearTimeout(button.resetLabel);
    button.resetLabel = setTimeout(() => { button.textContent = initial; }, 1500);
  } catch { fallback(); }
}

async function boot() {
  const [man, idx, sweep] = await Promise.all(["manifest", "index", "budget_sweep"].map(name => getJSON("data/" + name + ".json")));
  const worlds = [...new Set(man.deployments.map(d => d.env))];
  const showcase = man.showcase;
  const worldLabel = document.createElement("label");
  worldLabel.innerHTML = '<span>World</span><select id="analysis-world" aria-label="World for this analysis"></select>';
  $("#case-toolbar").prepend(worldLabel);
  const worldMenu = $("#analysis-world");
  worldMenu.innerHTML = worlds.map(w => `<option value="${w}">${envName(w)}</option>`).join("");
  const evalDays = [...new Set(idx.rows.map(r => r.t))].sort((a,b) => a-b);
  const namedTab = () => tabNames.includes(route()) ? route() : "read";
  const readFigures = new Map([["replay", $("#replay-fold")], ["budget", $("#aggregate")]]);
  let readFigure = params().get("figure");
  function revealReadFigure() {
    const fold = readFigures.get(readFigure);
    if (route() !== "read" || !fold) return false;
    fold.open = true;
    const target = readFigure === "budget" ? $("#budget-explorer") : fold;
    target.scrollIntoView({block:"start", behavior:"instant"});
    return true;
  }
  function fromURL() {
    const p = params(), env = worlds.find(w => w === "world_" + String(p.get("world")).padStart(2, "0"));
    return {
      env: env ?? showcase.env, t: evalDays.includes(+p.get("day")) ? +p.get("day") : showcase.t,
      agent: p.get("agent") === "A" ? "A" : "B", source: SOURCES.includes(p.get("source")) ? p.get("source") : "facilities:draft",
      dept: DEPTS.includes(p.get("dept")) ? p.get("dept") : showcase.dept, mode: p.get("mode") === "full" ? "full" : "causal",
      raised: p.get("raised") === "1", edit: SOURCES.includes(p.get("edit")) ? p.get("edit") : null,
    };
  }
  const state = fromURL();
  let active = namedTab(), requestedAgent = state.agent, initialized = false, labStarted = false;
  const updateURL = (hash = location.hash, push = false) => {
    const u = new URL(location.href), query = new URLSearchParams();
    const values = { world: +state.env.split("_")[1], day: state.t, agent: state.agent, source: state.source, dept: state.dept, raised: state.raised ? 1 : 0, mode: state.mode };
    for (const [key,val] of Object.entries(values)) query.set(key,val);
    if (hash.split("?")[0] === "#read" && readFigures.has(readFigure)) query.set("figure",readFigure);
    if ((hash.split("?")[0] || "#top") === "#timeline" && loom.s.edit) query.set("edit",loom.s.edit);
    u.hash = (hash.split("?")[0] || "#top") + "?" + query.toString();
    if (u.href !== location.href) history[push ? "pushState" : "replaceState"](null,"",u);
    return u.href;
  };

  const showCase = initCase(changes => {
    if (changes.agent && changes.agent !== state.agent) {
      selectCase(state.env, state.t, changes.agent);
      return;
    }
    Object.assign(state,changes); if (loom.d) { showCase(loom,state); updateURL(); }
  });
  for (const [name, fold] of readFigures) {
    fold.addEventListener("toggle", () => {
      if (!initialized || active !== "read") return;
      if (fold.open) readFigure = name;
      else if (readFigure === name) readFigure = null;
      updateURL();
    });
  }
  const loom = new Loom(s => {
    Object.assign(state,{ env:s.env,t:s.t,mode:s.mode,agent:requestedAgent });
    if (initialized) sync();
  });
  loom.onEdit = source => {
    if (!initialized) return;
    if (source) { state.source = source; showCase(loom,state); }
    updateURL();
  };
  const read = initRead(man,idx,sweep,selectCase);
  const cause = initCause(loom);
  const find = initFind(man,agent => { selectCase(state.env,state.t,agent); });
  const lab = initLab();
  initAudit(man,idx,async (env,t,agent) => {
    await selectCase(env,t,agent);
    openTab("timeline",true,true);
    const record = idx.rows.find(r => r.dep === env + "_" + agent && r.t === t);
    if (record?.iv) {
      const draft = record.truth.find(k => k.endsWith(":draft"));
      if (draft) { state.source = draft; if (loom.s.edit !== draft) loom.edit(draft); showCase(loom,state); updateURL(); }
    }
  });

  function sync() {
    worldMenu.value = state.env;
    read.follow(state); find.follow(state); cause.follow(state);
    showCase(loom,state);
    document.querySelectorAll("[data-mode]").forEach(b => b.setAttribute("aria-pressed",String(b.dataset.mode === state.mode)));
    if (initialized) updateURL();
  }
  async function selectCase(env,t,agent) {
    requestedAgent = agent === "A" ? "A" : "B";
    loom.introRun++;
    if (env !== loom.s.env || t !== loom.s.t || loom.loading) {
      await loom.load(env,t);
    } else {
      state.agent = requestedAgent;
      sync();
    }
  }

  function openTab(name, navigate, scroll) {
    if (!tabNames.includes(name)) return;
    if (active !== name) { read.stop?.(); find.stop?.(); loom.introRun++; }
    active = name;
    for (const pane of document.querySelectorAll("[data-pane]")) pane.hidden = pane.dataset.pane !== name;
    tabs.forEach(a => {
      if (a.dataset.tab === name) a.setAttribute("aria-current","page");
      else a.removeAttribute("aria-current");
    });
    const worldOnly = name === "cause" || name === "find";
    worldLabel.hidden = !worldOnly;
    $("#read-dep").closest("label").hidden = worldOnly;
    $("#read-day").closest("label").hidden = worldOnly;
    $("#read-play").hidden = worldOnly;
    $("#case-toolbar").hidden = name === "audit" || name === "lab";
    $("#link-fallback").hidden = true;
    if (name === "timeline" && loom.d) { loom.layout(); loom.renderLabels(); loom.kick(); }
    if (name === "lab" && !labStarted) { labStarted = true; lab.start(); }
    if (navigate) updateURL("#" + name,true);
    if (scroll) $("#workbench").scrollIntoView({ block:"start" });
    else {
      // The tab bar sticks to the top; when it is stuck, start the new panel just below it.
      const heading = $(".work-heading");
      const top = heading.getBoundingClientRect().bottom + scrollY + parseFloat(getComputedStyle(heading).marginBottom);
      if (scrollY > top) scrollTo({ top, behavior: "instant" });
    }
  }

  $("#mode").onclick = e => { const b = e.target.closest("[data-mode]"); if (b) { loom.introRun++; loom.setMode(b.dataset.mode); } };
  $("#replay").onclick = () => { read.stop?.(); loom.clearEdit(); loom.intro(); };
  worldMenu.onchange = () => selectCase(worldMenu.value,state.t,state.agent);
  document.addEventListener("click",e => {
    const a = e.target.closest("a[href^='#']");
    if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    const name = a.hash.slice(1);
    if (["cite","top","workbench"].includes(name)) {
      e.preventDefault(); updateURL("#" + name,true);
      document.getElementById(name).scrollIntoView({block:"start"});
      return;
    }
    if (tabNames.includes(name)) {
      e.preventDefault();
      openTab(name,true,!a.hasAttribute("data-tab"));
      if (a.id === "inspect-inputs") {
        read.inspect("pcmci_plus");
        $("#ctx").scrollIntoView({block:"center"});
        $("#ctx").setAttribute("tabindex","-1"); $("#ctx").focus({preventScroll:true});
      }
    }
  });
  addEventListener("popstate",async () => {
    const next = fromURL(), destination = route();
    readFigure = params().get("figure");
    Object.assign(state, { source:next.source, dept:next.dept, raised:next.raised });
    await selectCase(next.env,next.t,next.agent);
    if (loom.s.mode !== next.mode) loom.setMode(next.mode);
    openTab(namedTab(),false,false);
    if (destination === "timeline" && next.edit !== loom.s.edit) {
      if (next.edit) loom.edit(next.edit); else loom.clearEdit();
    }
    if (["cite","top","workbench"].includes(destination)) document.getElementById(destination).scrollIntoView({block:"start"});
    if (tabNames.includes(destination) && !revealReadFigure()) $("#workbench").scrollIntoView({ block:"start" });
  });
  $("#copy-case").onclick = () => {
    const value = updateURL("#" + active);
    copyText(value,$("#copy-case"),() => {
      $("#link-fallback").hidden = false; $("#link-value").value = value; $("#link-value").focus(); $("#link-value").select();
    });
  };
  $("#copy-bib").onclick = () => copyText($("#bib").textContent,$("#copy-bib"),() => {
    const s = getSelection(); s.removeAllRanges(); s.selectAllChildren($("#bib"));
  });

  const initialMode = state.mode;
  openTab(active,false,false);
  await loom.load(state.env,state.t);
  if (initialMode === "full") loom.setMode("full",0);
  if (active === "timeline" && state.edit) loom.edit(state.edit);
  initialized = true;
  sync();
  if (tabNames.includes(route()) && !revealReadFigure()) $("#workbench").scrollIntoView({block:"start",behavior:"instant"});
  else if (["cite","workbench"].includes(route())) document.getElementById(route()).scrollIntoView({block:"start",behavior:"instant"});
}

initNightTrain();
boot().catch(error => {
  const notice = $("#boot-error");
  notice.hidden = false;
  notice.textContent = location.protocol === "file:" && !window.CM_ARCHIVE
    ? "For a double-click launch, open the standalone Causal Memory HTML. The editable source runs on a local web server."
    : "The experiment data could not be opened. Reload the page or check that the data folder is available.";
  console.error(error);
});

