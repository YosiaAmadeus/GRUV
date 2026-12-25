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

// The song the metronome is playing can't be edited or deleted until it stops: a change would not reach the click
// that is already running (or would pull the song out from under it). Every other song stays editable, so the next
// one can be fixed while this one plays.

/** Shown when something tries to change the song that is playing. */
export const PLAYING_SONG_LOCKED = "This song is playing. Stop the metronome to change it.";
/** Shown when something tries to delete the setlist that is playing. */
export const PLAYING_SETLIST_LOCKED = "This setlist is playing. Stop the metronome to delete it.";

/** The id of the song the metronome is playing, or null while it is stopped. */
export function usePlayingTrackId() {
  return usePlayer((s) => (s.playing ? s.currentTrackId : null));
}

/** The id of the setlist the playing song belongs to, or null while the metronome is stopped. */
export function usePlayingSetlistId() {
  return usePlayer((s) => (s.playing ? s.activeSetlistId : null));
}

/** The same checks for event handlers, read at the moment of the click. */
export function isPlayingTrack(trackId: string | null | undefined): boolean {
  const p = usePlayer.getState();
  return p.playing && !!trackId && p.currentTrackId === trackId;
}
export function isPlayingSetlist(setlistId: string | null | undefined): boolean {
  const p = usePlayer.getState();
  return p.playing && !!setlistId && p.activeSetlistId === setlistId;
}
