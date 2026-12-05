import { create } from "zustand";

interface UiState {
  /** Full-screen live "Stage" mode. */
  stage: boolean;
  setStage: (stage: boolean) => void;
}

export const useUi = create<UiState>((set) => ({
  stage: false,
  setStage: (stage) => set({ stage }),
}));
