import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { clampBpm, isCountInBars, isSubdivision, isSupportedSig, type BeatUnit, type CountInBars, type Subdivision } from "@/lib/music";

export interface SettingsValues {
  /** Used for free tempo (after leaving a setlist) and as defaults for new songs. */
  defaultBpm: number;
  defaultBeats: number;
  defaultBeatUnit: BeatUnit;
  defaultSubdivision: Subdivision;
  /** Count-in cue (spoken count-in before the click) for Free Tempo and as the starting point for new songs. */
  defaultCountIn: boolean;
  /**
   * How many bars the count-in lasts. One bar just counts every beat; two bars start with a half-time "intro" bar; three
   * and four open with "Intro" and count "1 • 2 •" before the last bar. A section's cue in a chart is two bars at most.
   */
  countInBars: CountInBars;
  /** When a song with a chart reaches its last bar, carry straight on with the next song in the setlist. */
  autoAdvance: boolean;
  stageHighContrast: boolean;
  stageShowNext: boolean;
  /** Stage: the Exit button has to be held for a moment, so a stray touch can't leave the stage. */
  stageHoldToExit: boolean;
  /** Keep the screen awake while playing and on the stage screen. */
  wakeLock: boolean;
}

export const DEFAULT_SETTINGS: SettingsValues = {
  defaultBpm: 120,
  defaultBeats: 4,
  defaultBeatUnit: 4,
  defaultSubdivision: 1,
  defaultCountIn: false,
  countInBars: 2,
  autoAdvance: true,
  stageHighContrast: true,
  stageShowNext: true,
  stageHoldToExit: true,
  wakeLock: true,
};

interface SettingsState extends SettingsValues {
  update: (patch: Partial<SettingsValues>) => void;
  reset: () => void;
}

function sanitize(raw: unknown): Partial<SettingsValues> {
  if (!raw || typeof raw !== "object") return {};
  const r = raw as Record<string, unknown>;
  const out: Partial<SettingsValues> = {};
  if (typeof r.defaultBpm === "number") out.defaultBpm = clampBpm(r.defaultBpm);
  if (typeof r.defaultBeats === "number" && (r.defaultBeatUnit === 4 || r.defaultBeatUnit === 8) && isSupportedSig(r.defaultBeats, r.defaultBeatUnit)) {
    out.defaultBeats = r.defaultBeats;
    out.defaultBeatUnit = r.defaultBeatUnit;
  }
  if (isSubdivision(r.defaultSubdivision)) out.defaultSubdivision = r.defaultSubdivision;
  if (isCountInBars(r.countInBars)) out.countInBars = r.countInBars;
  for (const key of ["defaultCountIn", "autoAdvance", "stageHighContrast", "stageShowNext", "stageHoldToExit", "wakeLock"] as const) {
    if (typeof r[key] === "boolean") out[key] = r[key] as boolean;
  }
  return out;
}

export const useSettings = create<SettingsState>()(
  persist(
    (set) => ({
      ...DEFAULT_SETTINGS,
      update: (patch) => set(patch),
      reset: () => set(DEFAULT_SETTINGS),
    }),
    {
      name: "gruv-settings",
      version: 1,
      storage: createJSONStorage(() => localStorage),
      skipHydration: true, // rehydrated by MetronomeController after mount (avoids SSR mismatch)
      partialize: (s): SettingsValues => ({
        defaultBpm: s.defaultBpm,
        defaultBeats: s.defaultBeats,
        defaultBeatUnit: s.defaultBeatUnit,
        defaultSubdivision: s.defaultSubdivision,
        defaultCountIn: s.defaultCountIn,
        countInBars: s.countInBars,
        autoAdvance: s.autoAdvance,
        stageHighContrast: s.stageHighContrast,
        stageShowNext: s.stageShowNext,
        stageHoldToExit: s.stageHoldToExit,
        wakeLock: s.wakeLock,
      }),
      merge: (persisted, current) => ({ ...current, ...sanitize(persisted) }),
    },
  ),
);
