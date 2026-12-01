import { RNG } from "./sim.js";

export const TIMES = ["21:04", "21:09", "21:18", "21:22", "21:36", "21:40", "21:51", "22:03"];
export const TRACK_NAMES = {
  dispatch: "Dispatch radio",
  board: "Station board",
  clearance: "Signal box",
};

const firstNight = {
  dispatch:  [3, null, 6, null, null, 7, null, null],
  board:     [null, 3, null, 6, null, 7, null, 6],
  clearance: [null, 3, null, 8, 6, null, 4, null],
};

function shuffled(items, rng) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function generatedNight(seed) {
  const rng = new RNG(seed);
  const [earlier, confirmed, pending, spare] = shuffled([1,2,3,4,5,6,7,8,9], rng);
  const slots = shuffled(TIMES.map((_,i) => i), rng);
  const [call1, clear1, call2, clear2, call3, clear3] = slots.slice(0,6).sort((a,b) => a-b);
  const values = Object.fromEntries(Object.keys(TRACK_NAMES).map(track => [track, Array(TIMES.length).fill(null)]));
  values.dispatch[call1] = values.clearance[clear1] = earlier;
  values.dispatch[call2] = values.clearance[clear2] = confirmed;
  values.dispatch[call3] = pending;
  // A clearance can name an old proposal after dispatch has moved on.
  values.clearance[clear3] = rng.u() < .5 ? earlier : spare;
  values.clearance[slots[6]] = spare;
  for (const i of [clear1, call2, call3]) values.board[i] = values.dispatch[i] ?? earlier;
  values.board[7] = rng.u() < .5 ? confirmed : pending;
  return values;
}

export function makeHistory(seed) {
  const values = seed === undefined ? firstNight : generatedNight(seed);
  return Object.entries(values).flatMap(([track, row]) => row.map((value, index) => ({
    track, index, id: track + "-" + index, value, retained: value !== null,
  })));
}

// A proposal alone never cancels an established route. A matching clearance
// establishes the pending proposal. The board only reports what passengers see.
// For a memory the reader builds, `linked(requestId, signalId)` says whether
// they connected the two; a signal then clears a request only through a
// connection, and a matching but unconnected signal is reported as "unlinked".
export function departure(log, linked) {
  const order = {dispatch:0, board:1, clearance:2};
  const events = log.filter(entry => entry.retained && entry.value !== null)
    .sort((a,b) => a.index - b.index || order[a.track] - order[b.track]);
  let proposal = null;
  let route = {report:null, release:null, platform:null};
  const matches = [], frames = [];
  for (const entry of events) {
    let kind;
    if (entry.track === "dispatch") {
      proposal = entry;
      kind = "propose";
    } else if (entry.track === "board") {
      kind = "display";
    } else if (entry.value !== proposal?.value) {
      kind = "mismatch";
    } else if (linked && !linked(proposal.id, entry.id)) {
      kind = "unlinked";
    } else {
      kind = "confirm";
      route = {report:proposal, release:entry, platform:entry.value};
      matches.push(route);
    }
    frames.push({entry, kind, proposal, ...route});
  }
  return {...route, matches, frames};
}
