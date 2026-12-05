import { useLibrary } from "./library";
import { usePlayer } from "./player";

/** The setlist currently loaded in the player (null in free tempo or while loading). */
export function useActiveSetlist() {
  const id = usePlayer((s) => s.activeSetlistId);
  return useLibrary((s) => (id ? (s.setlists.find((x) => x.id === id) ?? null) : null));
}

/** The loaded song with its position in the active setlist. */
export function useCurrentTrack() {
  const setlist = useActiveSetlist();
  const trackId = usePlayer((s) => s.currentTrackId);
  const index = setlist && trackId ? setlist.tracks.findIndex((t) => t.id === trackId) : -1;
  const track = setlist && index >= 0 ? setlist.tracks[index] : null;
  const count = setlist?.tracks.length ?? 0;
  // The setlist loops, so the song after the last one is the first (and vice versa).
  const wrap = (i: number) => (setlist && index >= 0 && count > 1 ? setlist.tracks[(i + count) % count] : null);
  const next = wrap(index + 1);
  const prev = wrap(index - 1);
  return { setlist, track, index, next, prev };
}
