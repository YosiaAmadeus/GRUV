"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Pencil, Play, Search, Trash2 } from "lucide-react";
import { ConfirmDialog, LibraryGate, PageHeader } from "@/components/app/PageBits";
import { SongDialog } from "@/components/app/SongDialog";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Field";
import { formatDuration, sigLabel } from "@/lib/music";
import { useLibrary } from "@/lib/store/library";
import { usePlayer } from "@/lib/store/player";
import type { Track } from "@/lib/types";

function Content() {
  const router = useRouter();
  const lib = useLibrary();
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<Track | null>(null);
  const [toDelete, setToDelete] = useState<Track | null>(null);

  const rows = useMemo(() => {
    const all = lib.setlists.flatMap((s) => s.tracks.map((t) => ({ track: t, setlistId: s.id, setlistName: s.name })));
    const q = query.trim().toLowerCase();
    const filtered = q ? all.filter((r) => `${r.track.title} ${r.track.artist ?? ""} ${r.setlistName}`.toLowerCase().includes(q)) : all;
    return filtered.sort((a, b) => a.track.title.localeCompare(b.track.title));
  }, [lib.setlists, query]);

  const total = lib.setlists.reduce((n, s) => n + s.tracks.length, 0);

  function play(setlistId: string, trackId: string) {
    if (usePlayer.getState().playing) usePlayer.getState().stop();
    usePlayer.getState().loadTrack(setlistId, trackId);
    router.push("/");
  }

  return (
    <>
      <div className="relative max-w-md">
        <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input aria-label="Search songs" className="pl-9" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search title, artist or setlist" />
      </div>

      {total === 0 ? (
        <div className="panel p-6 text-sm text-muted-foreground">Your songs will appear here once you add them to a setlist.</div>
      ) : rows.length === 0 ? (
        <div className="panel p-6 text-sm text-muted-foreground">No songs match “{query}”.</div>
      ) : (
        <ul className="grid gap-2 xl:grid-cols-2">
          {rows.map(({ track: t, setlistId, setlistName }) => (
            <li key={t.id} className="panel flex items-center gap-2 p-3">
              <button type="button" onClick={() => play(setlistId, t.id)} className="min-w-0 flex-1 rounded-md text-left touch-manipulation" aria-label={`Play ${t.title}`}>
                <span className="block truncate font-semibold">{t.title}</span>
                <span className="block truncate text-xs text-muted-foreground">{t.artist ? `${t.artist} · ` : ""}{setlistName}</span>
                <span className="font-mono text-xs text-muted-foreground">
                  {[`${t.bpm} BPM`, sigLabel(t.timeSignature, t.beatUnit), formatDuration(t.durationSec)].filter(Boolean).join(" · ")}
                </span>
              </button>
              <div className="flex shrink-0">
                <Button variant="ghost" size="icon" aria-label={`Play ${t.title}`} onClick={() => play(setlistId, t.id)}>
                  <Play />
                </Button>
                <Button variant="ghost" size="icon" aria-label={`Edit ${t.title}`} onClick={() => setEditing(t)}>
                  <Pencil />
                </Button>
                <Button variant="ghost" size="icon" aria-label={`Delete ${t.title}`} className="text-stop" onClick={() => setToDelete(t)}>
                  <Trash2 />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <SongDialog open={!!editing} track={editing} onClose={() => setEditing(null)} onSubmit={(input) => lib.updateTrack(editing!.id, input)} />
      <ConfirmDialog
        open={!!toDelete}
        title="Delete song?"
        description={<>“{toDelete?.title}” will be permanently deleted.</>}
        busy={lib.pending}
        onClose={() => setToDelete(null)}
        onConfirm={async () => {
          if (toDelete && (await lib.deleteTrack(toDelete.id))) setToDelete(null);
        }}
      />
    </>
  );
}

export function LibraryView() {
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-5 md:px-8 md:py-8">
      <PageHeader eyebrow="Browse" title="Library" description="Every song across all your setlists. Tap a song to play it." />
      <LibraryGate>
        <Content />
      </LibraryGate>
    </div>
  );
}
