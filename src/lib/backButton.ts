// The phone's Back button (and the browser's) moves through the page history. GRUV adds two kinds of history entries of
// its own, on the same address, so that Back does what a player expects:
//  - "guard": from the first tap, one sits on top of the first page of the visit, so Back can't leave GRUV by accident.
//    Back onto the first page is caught and a toast says what to do: press Back once more to leave or, while the
//    metronome plays, stop it first (Back can't leave GRUV then). Leaving with the Home button always works.
//  - "stage": opening the Stage adds one, so Back closes the Stage instead of leaving the page (or the app). Opened on the
//    first page, the Stage takes over the guard's entry, and gives it back when it closes.
// Browsers skip history entries that a page adds without being touched, so an entry is only added right after a tap or a
// key press. Until there is one (just after loading, or after Back reached the first page), it waits for the next.
// A browser may still skip the guard when one tap added it and also changed the page. Back then lands on the first page
// straight away, which is caught the same way, so the next press is the one that would leave.

import { usePlayer } from "@/lib/store/player";
import { useSettings } from "@/lib/store/settings";
import { toast } from "@/lib/store/toast";
import { useUi } from "@/lib/store/ui";

type Layer = "stage" | "guard";
const KEY = "gruvLayer";
const INPUT_EVENTS = ["pointerdown", "pointerup", "keydown"] as const;

let installed = false;
/** The layer of the entry we were on, so a Back press knows what it just left. */
let last: Layer | null = null;
/** A layer that couldn't be added yet (no recent tap); it is added on the next tap or key press. */
let pending: Layer | null = null;
/** Steps through the history that GRUV took itself. Their popstate only tidies up. Kept across a reinstall, as they may still arrive. */
let ownMoves = 0;
let ownMovesTimer = 0;

function layerOf(state: unknown): Layer | null {
  const value = state && typeof state === "object" ? (state as Record<string, unknown>)[KEY] : null;
  return value === "stage" || value === "guard" ? value : null;
}
const layerHere = () => layerOf(window.history.state);

/** Where this entry sits in the visit (0 = the first page, where Back leaves GRUV), or null when the browser can't tell. */
function entryIndex(): number | null {
  const nav = (window as unknown as { navigation?: { currentEntry?: { index: number } | null } }).navigation;
  const index = nav?.currentEntry?.index;
  return typeof index === "number" && index >= 0 ? index : null;
}

const playing = () => usePlayer.getState().playing;
const stageOpen = () => useUi.getState().stage;

/** True right after a tap or key press, when an entry the page adds is kept by the browser. */
function touchedJustNow(): boolean {
  const activation = (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation;
  return activation ? activation.isActive : true;
}

function addLayer(layer: Layer) {
  if (!touchedJustNow()) {
    pending = layer;
    return;
  }
  pending = null;
  window.history.pushState({ ...window.history.state, [KEY]: layer }, "");
  last = layer;
}

/** Turn the entry we are on into a layer (or another layer), without adding one. */
function mark(layer: Layer) {
  window.history.replaceState({ ...window.history.state, [KEY]: layer }, "");
  last = layer;
}

function move(delta: 1 | -1) {
  ownMoves++;
  window.clearTimeout(ownMovesTimer);
  ownMovesTimer = window.setTimeout(() => (ownMoves = 0), 1000); // a step that never happened mustn't swallow a real Back press
  if (delta > 0) window.history.forward();
  else window.history.back();
}

/**
 * Give the open Stage its entry. On the guard it takes over the guard's entry instead of adding one on top: a single tap
 * then never adds two entries (a browser could skip the first of them), and Back from the Stage still lands on the first page.
 */
function stageEntry() {
  const here = layerHere();
  if (here === "stage") return;
  if (here === "guard") mark("stage");
  else addLayer("stage");
}

/** Put the entries right after something changed: no Stage entry without the Stage, and a guard on the first page. */
function tidy(here: Layer | null) {
  if (here === "stage" && !stageOpen()) {
    if (entryIndex() === 1) mark("guard"); // the Stage was opened on the first page: its entry stays, as the guard
    else move(-1);
  } else if (!here && entryIndex() === 0) {
    pending = "guard"; // on the first page with nothing on top: the next tap adds the guard
  }
}

function onPlaying(now: boolean) {
  // Started without a tap (a headset button, say) before the guard was there: add it now, or on the next tap.
  if (now && !layerHere() && entryIndex() === 0) addLayer("guard");
}

function onStage(open: boolean) {
  if (open) {
    stageEntry();
    return;
  }
  if (pending === "stage") pending = null;
  // Closed with its button (or Esc): its entry goes too. Closed by Back: we are already off it.
  if (layerHere() !== "stage") return;
  if (entryIndex() === 1) mark("guard"); // it guards the first page again
  else move(-1);
}

function onPop() {
  const left = last;
  const here = layerHere();
  last = here;
  if (ownMoves > 0) {
    ownMoves--;
    tidy(here);
    return;
  }
  // Back on the Stage closes the Stage. While a song plays with "hold to exit" on, it doesn't: like a stray touch on the
  // Exit button, a stray swipe mustn't throw the drummer out mid-song.
  if (left === "stage" && here !== "stage" && stageOpen()) {
    if (playing() && useSettings.getState().stageHoldToExit) {
      move(1);
      toast.info("Hold the Exit button to leave the stage.");
      return;
    }
    useUi.getState().setStage(false);
    if (!here && entryIndex() === 0) move(1); // its entry was the guard of the first page: step back onto it (tidy marks it)
    return;
  }
  // Back onto the first page of the visit: the next press would leave GRUV.
  if (!here && entryIndex() === 0) {
    if (playing()) {
      move(1);
      toast.info("The metronome is playing, so Back won't leave GRUV. Stop it first.");
    } else {
      pending = "guard"; // a tap in between puts the guard back, and two presses are needed again
      toast.info("Press Back again to leave GRUV.");
    }
    return;
  }
  tidy(here);
}

/** A tap or key press: the moment to add a layer that had to wait. */
function onInput() {
  const want = pending;
  if (!want) return;
  pending = null;
  if (want === "stage") {
    if (stageOpen()) stageEntry();
  } else if (!layerHere() && entryIndex() === 0) {
    addLayer("guard");
  }
}

/** Start handling the Back button. Returns the function that stops it. Call after the Stage has been restored on load. */
export function installBackButton(): () => void {
  if (installed || typeof window === "undefined") return () => {};
  installed = true;
  last = layerHere();
  const offPlayer = usePlayer.subscribe((s, prev) => {
    if (s.playing !== prev.playing) onPlaying(s.playing);
  });
  const offUi = useUi.subscribe((s, prev) => {
    if (s.stage !== prev.stage) onStage(s.stage);
  });
  window.addEventListener("popstate", onPop);
  for (const type of INPUT_EVENTS) window.addEventListener(type, onInput, { capture: true, passive: true });
  // A reload keeps the entry we were on. The Stage may have come back on an entry that isn't its own, or the Stage's
  // entry may be left over with the Stage gone. On the first page the guard waits for the first tap.
  if (stageOpen() && layerHere() !== "stage") pending = "stage";
  else if (ownMoves === 0) tidy(last);
  return () => {
    installed = false;
    offPlayer();
    offUi();
    window.removeEventListener("popstate", onPop);
    for (const type of INPUT_EVENTS) window.removeEventListener(type, onInput, { capture: true });
    pending = null;
  };
}
