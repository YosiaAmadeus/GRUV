import { create } from "zustand";
import * as actions from "@/actions/setlist";
import type { ActionResult, SetlistWithTracks } from "@/lib/types";
import type { ChartSection } from "@/lib/chart";
import type { NoteInput, NoteMode, TrackInput, TrackSettingsInput } from "@/lib/validation";
import { toast } from "./toast";

type Status = "idle" | "loading" | "ready" | "error";

interface LibraryState {
  status: Status;
  setlists: SetlistWithTracks[];
  error: string | null;
  /** True when the list on screen is the last saved copy because the server couldn't be reached. */
  offline: boolean;
  /** True while a create/update/delete request is in flight (disable buttons to avoid double submits). */
  pending: boolean;

  load: () => Promise<void>;
  clear: () => void;

  createSetlist: (name: string) => Promise<string | null>;
  renameSetlist: (id: string, name: string) => Promise<boolean>;
  duplicateSetlist: (id: string) => Promise<string | null>;
  deleteSetlist: (id: string) => Promise<boolean>;
  addTrack: (setlistId: string, input: TrackInput) => Promise<string | null>;
  updateTrack: (trackId: string, input: TrackInput) => Promise<boolean>;
  updateTrackSettings: (trackId: string, settings: TrackSettingsInput) => Promise<boolean>;
  deleteTrack: (trackId: string) => Promise<boolean>;
  /** Replace a song's chart sections and bar notes. */
  saveTrackChart: (trackId: string, chart: { sections: ChartSection[]; notes: NoteInput[]; noteMode: NoteMode }) => Promise<boolean>;
  /** Save a new song order. The list updates immediately; a failed save restores the server's order. */
  reorderTracks: (setlistId: string, orderedIds: string[]) => Promise<boolean>;
}

let loadSeq = 0;

const CACHE_KEY = "gruv-library-cache";

// Last successful load, kept so setlists still open when the venue Wi-Fi doesn't.
// Cleared on sign-out. (Dates come back as strings; nothing in the UI reads them.)
function readCache(): SetlistWithTracks[] | null {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(CACHE_KEY) ?? "null");
    return Array.isArray(parsed) ? (parsed as SetlistWithTracks[]) : null;
  } catch {
    return null;
  }
}
function writeCache(setlists: SetlistWithTracks[] | null) {
  try {
    if (setlists) localStorage.setItem(CACHE_KEY, JSON.stringify(setlists));
    else localStorage.removeItem(CACHE_KEY);
  } catch {
    // storage unavailable
  }
}

export const useLibrary = create<LibraryState>((set, get) => {
  /** Run a mutation, report errors as toasts, and reload on success. Returns the action data or null. */
  async function mutate<T>(call: () => Promise<ActionResult<T>>, success?: string): Promise<{ data: T } | null> {
    set({ pending: true });
    try {
      const res = await call();
      if (!res.ok) {
        toast.error(res.error);
        return null;
      }
      await get().load();
      if (success) toast.success(success);
      return { data: res.data };
    } catch {
      toast.error("Couldn't reach the server. Check your connection and try again.");
      return null;
    } finally {
      set({ pending: false });
    }
  }

  return {
    status: "idle",
    setlists: [],
    error: null,
    offline: false,
    pending: false,

    load: async () => {
      const seq = ++loadSeq;
      if (get().status !== "ready") set({ status: "loading", error: null });
      try {
        // A server action has no built-in timeout; don't let a stalled connection leave a spinner up forever.
        const res = await Promise.race([
          actions.getMySetlists(),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), 15000)),
        ]);
        if (seq !== loadSeq) return; // a newer load finished first
        if (res.ok) {
          writeCache(res.data);
          set({ status: "ready", setlists: res.data, error: null, offline: false });
        } else {
          set({ status: "error", error: res.error, offline: false });
        }
      } catch {
        if (seq !== loadSeq) return;
        const cached = readCache();
        if (cached) set({ status: "ready", setlists: cached, error: null, offline: true });
        else set({ status: "error", error: "Couldn't load your setlists. Check your connection and try again.", offline: false });
      }
    },

    clear: () => {
      loadSeq++;
      writeCache(null);
      set({ status: "idle", setlists: [], error: null, offline: false, pending: false });
    },

    createSetlist: async (name) => (await mutate(() => actions.createSetlist(name), "Setlist created"))?.data.id ?? null,
    renameSetlist: async (id, name) => !!(await mutate(() => actions.renameSetlist(id, name), "Setlist renamed")),
    duplicateSetlist: async (id) => (await mutate(() => actions.duplicateSetlist(id), "Setlist duplicated"))?.data.id ?? null,
    deleteSetlist: async (id) => !!(await mutate(() => actions.deleteSetlist(id), "Setlist deleted")),
    addTrack: async (setlistId, input) => (await mutate(() => actions.addTrack(setlistId, input), "Song added"))?.data.id ?? null,
    updateTrack: async (trackId, input) => !!(await mutate(() => actions.updateTrack(trackId, input), "Song saved")),
    updateTrackSettings: async (trackId, settings) =>
      !!(await mutate(() => actions.updateTrackSettings(trackId, settings), "Song updated")),
    deleteTrack: async (trackId) => !!(await mutate(() => actions.deleteTrack(trackId), "Song deleted")),
    saveTrackChart: async (trackId, chart) => !!(await mutate(() => actions.saveTrackChart(trackId, chart), "Chart saved")),
    reorderTracks: async (setlistId, orderedIds) => {
      const setlist = get().setlists.find((s) => s.id === setlistId);
      if (!setlist) return false;
      const byId = new Map(setlist.tracks.map((t) => [t.id, t]));
      const tracks = orderedIds.map((id, order) => ({ ...byId.get(id)!, order })).filter((t) => t.id);
      if (tracks.length !== setlist.tracks.length) return false;
      const before = get().setlists;
      set({ setlists: before.map((s) => (s.id === setlistId ? { ...s, tracks } : s)) });
      writeCache(get().setlists);
      try {
        const res = await actions.reorderTracks(setlistId, orderedIds);
        if (res.ok) return true;
        toast.error(res.error);
      } catch {
        toast.error("Couldn't save the new order. Check your connection and try again.");
      }
      // Put the real order back: first from what we had (a failed load can fall back to the offline copy, which must not keep the unsaved order), then from the server.
      set({ setlists: before });
      writeCache(before);
      await get().load();
      return false;
    },
  };
});
