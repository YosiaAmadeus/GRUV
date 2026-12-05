import { create } from "zustand";

/** The browser's "install this app" offer (Chrome, Edge and Android browsers send it; Safari does not). */
export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

interface InstallState {
  /** Set when the browser offers to install the app. It can only be used once. */
  promptEvent: BeforeInstallPromptEvent | null;
  /** True once the app has been installed during this visit. */
  installed: boolean;
  setPrompt: (event: BeforeInstallPromptEvent | null) => void;
  markInstalled: () => void;
  /** Show the browser's install dialog. */
  install: () => Promise<void>;
}

export const useInstall = create<InstallState>((set, get) => ({
  promptEvent: null,
  installed: false,
  setPrompt: (promptEvent) => set({ promptEvent }),
  markInstalled: () => set({ installed: true, promptEvent: null }),
  install: async () => {
    const event = get().promptEvent;
    if (!event) return;
    set({ promptEvent: null }); // a prompt event can only be used once
    try {
      await event.prompt();
      const choice = await event.userChoice;
      if (choice.outcome === "accepted") set({ installed: true });
    } catch {
      // the user closed the dialog, or the browser refused
    }
  },
}));
