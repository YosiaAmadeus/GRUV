import { MetronomeEngine } from "./MetronomeEngine";

let engine: MetronomeEngine | null = null;

/** The single app-wide engine. It lives outside React so playback survives page navigation. */
export function getEngine(): MetronomeEngine {
  if (!engine) engine = new MetronomeEngine();
  return engine;
}
