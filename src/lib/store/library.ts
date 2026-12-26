import { create } from "zustand";
import * as actions from "@/actions/setlist";
import type { ActionResult, SetlistWithTracks, Track } from "@/lib/types";
import type { ChartSection } from "@/lib/chart";
import type { PracticeData } from "@/lib/practice";
import { copyRecording, deleteRecording, tidyRecordings } from "@/lib/recordings";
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
  /** Copy a song (chart, notes, marks) to the end of a setlist; its recording on this device is copied too. */
  copyTrack: (trackId: string, setlistId: string) => Promise<string | null>;
  /** Replace a song's chart sections and bar notes. */
  saveTrackChart: (trackId: string, chart: { sections: ChartSection[]; notes: NoteInput[]; noteMode: NoteMode }) => Promise<boolean>;
  /** Save a new song order. The list updates immediately; a failed save restores the server's order. */
  reorderTracks: (setlistId: string, orderedIds: string[]) => Promise<boolean>;
  /**
   * Save a song's practice marks (Practice page). Quiet when it works, since marks are saved as they are made. The song
   * in the list is updated when it works; when it doesn't, a toast says so.
   */
  saveTrackPractice: (trackId: string, data: PracticeData) => Promise<boolean>;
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

/** A deleted song's recording (Practice page) goes from this device too. */
function forgetRecordings(trackIds: string[]) {
  for (const id of trackIds) void deleteRecording(id).catch(() => {});
}

/** The account whose recordings were tidied up already (once per visit is enough). */
let tidied: string | null = null;

/** Clear the recordings of songs deleted on another device, once the account's songs have come from the server. */
function tidyOnce(setlists: SetlistWithTracks[]) {
  const owner = setlists[0]?.userId; // with no setlists there is no telling whose they are: try again next time
  if (!owner || tidied === owner) return;
  tidied = owner;
  const songs = new Set(setlists.flatMap((s) => s.tracks.map((t) => t.id)));
  void tidyRecordings(owner, songs).catch(() => {
    tidied = null;
  });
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
          tidyOnce(res.data);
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
    deleteSetlist: async (id) => {
      const trackIds = get().setlists.find((s) => s.id === id)?.tracks.map((t) => t.id) ?? [];
      const done = !!(await mutate(() => actions.deleteSetlist(id), "Setlist deleted"));
      if (done) forgetRecordings(trackIds);
      return done;
    },
    addTrack: async (setlistId, input) => (await mutate(() => actions.addTrack(setlistId, input), "Song added"))?.data.id ?? null,
    updateTrack: async (trackId, input) => !!(await mutate(() => actions.updateTrack(trackId, input), "Song saved")),
    updateTrackSettings: async (trackId, settings) =>
      !!(await mutate(() => actions.updateTrackSettings(trackId, settings), "Song updated")),
    deleteTrack: async (trackId) => {
      const done = !!(await mutate(() => actions.deleteTrack(trackId), "Song deleted"));
      if (done) forgetRecordings([trackId]);
      return done;
    },
    copyTrack: async (trackId, setlistId) => {
      const id = (await mutate(() => actions.copyTrack(trackId, setlistId), "Song copied"))?.data.id ?? null;
      const owner = get().setlists.find((s) => s.id === setlistId)?.userId;
      if (id) void copyRecording(trackId, id, owner).catch(() => {});
      return id;
    },
    saveTrackChart: async (trackId, chart) => !!(await mutate(() => actions.saveTrackChart(trackId, chart), "Chart saved")),
    saveTrackPractice: async (trackId, data) => {
      try {
        const res = await actions.saveTrackPractice(trackId, data);
        if (!res.ok) {
          toast.error(res.error);
          return false;
        }
        const setlists = get().setlists.map((s) => ({ ...s, tracks: s.tracks.map((t) => (t.id === trackId ? { ...t, practice: data as unknown as Track["practice"] } : t)) }));
        set({ setlists });
        writeCache(setlists);
        return true;
      } catch {
        toast.error("Couldn't save the marks. Check your connection and try again.");
        return false;
      }
    },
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
