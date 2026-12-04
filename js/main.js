import { $, getJSON } from "./common.js";
import { initPair } from "./pair.js";
import { initDraftResults, initRead, initSourceResults } from "./read.js";

async function boot() {
  const index = await getJSON("data/index.json");
  initRead(index);
  initSourceResults(index);
  initDraftResults(index);

  // Bookmarks from the earlier workbench open the corresponding results table.
  function followLocation() {
    const [route, search] = location.hash.slice(1).split("?");
    if (!route) return;
    const oldSections = {timeline: "audit", find: "audit", cause: "audit", lab: "workbench"};
    const target = route === "read" && new URLSearchParams(search).get("figure") === "replay"
      ? "audit" : oldSections[route] || route;
    const element = document.getElementById(target);
    if (!element) return;
    if (target !== route || search) history.replaceState(null, "", "#" + target);
    if (element instanceof HTMLDetailsElement) element.open = true;
    element.scrollIntoView({block: "start", behavior: "instant"});
  }
  addEventListener("hashchange", followLocation);
  $("#copy-bib").onclick = async () => {
    try {
      await navigator.clipboard.writeText($("#bib").textContent);
      $("#copy-bib").textContent = "Copied";
      setTimeout(() => { $("#copy-bib").textContent = "Copy citation"; }, 1500);
    } catch {
      const selection = getSelection();
      selection.removeAllRanges(); selection.selectAllChildren($("#bib"));
    }
  };
  followLocation();
  $("#workbench").dataset.ready = "true";
}

function reportError(error) {
  const notice = $("#boot-error");
  notice.hidden = false;
  notice.textContent = "The experiment data could not be opened. Reload the page.";
  console.error(error);
}
initPair().catch(reportError);
boot().catch(reportError);
