import type { Setlist, Track as PrismaTrack, TrackNote, TrackSection } from "@prisma/client";

export type { TrackNote, TrackSection };

/** `notes` and `sections` are optional because a copy of the library saved before they existed doesn't have them. */
export type Track = PrismaTrack & { notes?: TrackNote[]; sections?: TrackSection[] };

export type SetlistWithTracks = Setlist & { tracks: Track[] };

export type ActionResult<T = null> = { ok: true; data: T } | { ok: false; error: string };
