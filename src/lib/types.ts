import type { Setlist, Track } from "@prisma/client";

export type { Track };

export type SetlistWithTracks = Setlist & { tracks: Track[] };

export type ActionResult<T = null> = { ok: true; data: T } | { ok: false; error: string };
