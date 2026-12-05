import { create } from "zustand";

const STAGE_KEY = "gruv-stage";

interface UiState {
  /** Full-screen live "Stage" mode. */
  stage: boolean;
  setStage: (stage: boolean) => void;
  /** Re-open Stage after a page refresh (called once after mount, never during server rendering). */
  restoreStage: () => void;
}

/**
 * Stage is remembered for this tab only (sessionStorage): a refresh, or the browser reclaiming the page,
 * puts you straight back on stage, while a new visit starts normally.
 */
export const useUi = create<UiState>((set) => ({
  stage: false,
  setStage: (stage) => {
    try {
      if (stage) sessionStorage.setItem(STAGE_KEY, "1");
      else sessionStorage.removeItem(STAGE_KEY);
    } catch {
      // storage blocked: Stage still works, it just isn't remembered
    }
    set({ stage });
  },
  restoreStage: () => {
    try {
      if (sessionStorage.getItem(STAGE_KEY) === "1") return set({ stage: true });
    } catch {
      // nothing to restore
    }
    document.documentElement.removeAttribute("data-stage-restore"); // nothing to restore after all: show the normal pages
  },
}));
