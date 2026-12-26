import { MetronomeEngine } from "./MetronomeEngine";
import { PracticePlayer } from "./PracticePlayer";

let engine: MetronomeEngine | null = null;
let practice: PracticePlayer | null = null;

/** The single app-wide engine. It lives outside React so playback survives page navigation. */
export function getEngine(): MetronomeEngine {
  if (!engine) engine = new MetronomeEngine();
  return engine;
}

/** The Practice page's player: a song's recording with the click on top, through the same engine. */
export function getPractice(): PracticePlayer {
  if (!practice) practice = new PracticePlayer(getEngine());
  return practice;
}
