import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { clampBpm, isSoundKit, isSubdivision, isSupportedSig, type BeatUnit, type SoundKit, type Subdivision } from "@/lib/music";

export interface SettingsValues {
  /** Used for free tempo (after leaving a setlist) and as defaults for new songs. */
  defaultBpm: number;
  defaultBeats: number;
  defaultBeatUnit: BeatUnit;
  defaultSubdivision: Subdivision;
  defaultSound: SoundKit;
  /** Spoken "intro, 2, 1 2 3 4" during the count-in; off = clicks only. */
  countInVoice: boolean;
  stageHighContrast: boolean;
  stageShowNext: boolean;
  /** Keep the screen awake while playing and on the stage screen. */
  wakeLock: boolean;
}

export const DEFAULT_SETTINGS: SettingsValues = {
  defaultBpm: 120,
  defaultBeats: 4,
  defaultBeatUnit: 4,
  defaultSubdivision: 1,
  defaultSound: "digital",
  countInVoice: true,
  stageHighContrast: true,
  stageShowNext: true,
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
  if (isSoundKit(r.defaultSound)) out.defaultSound = r.defaultSound;
  for (const key of ["countInVoice", "stageHighContrast", "stageShowNext", "wakeLock"] as const) {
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
        defaultSound: s.defaultSound,
        countInVoice: s.countInVoice,
        stageHighContrast: s.stageHighContrast,
        stageShowNext: s.stageShowNext,
        wakeLock: s.wakeLock,
      }),
      merge: (persisted, current) => ({ ...current, ...sanitize(persisted) }),
    },
  ),
);
