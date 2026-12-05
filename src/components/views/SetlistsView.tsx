"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowDown, ArrowUp, Copy, ListMusic, LoaderCircle, Pencil, Play, Plus, Trash2 } from "lucide-react";
import { ConfirmDialog, LibraryGate, PageHeader } from "@/components/app/PageBits";
import { SongDialog } from "@/components/app/SongDialog";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Input } from "@/components/ui/Field";
import { cn } from "@/lib/cn";
import { formatDuration, sigLabel } from "@/lib/music";
import { useLibrary } from "@/lib/store/library";
import { usePlayer } from "@/lib/store/player";
import type { Track } from "@/lib/types";
import { LIMITS } from "@/lib/validation";

type NameDialog = { mode: "create" } | { mode: "rename"; id: string; name: string } | null;

function NameForm({ initial, submitLabel, onSubmit, onClose }: { initial: string; submitLabel: string; onSubmit: (name: string) => Promise<boolean>; onClose: () => void }) {
  const [name, setName] = useState(initial);
  const [saving, setSaving] = useState(false);
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (saving || !name.trim()) return;
        setSaving(true);
        const ok = await onSubmit(name);
        setSaving(false);
        if (ok) onClose();
      }}
    >
      <Input autoFocus aria-label="Setlist name" value={name} maxLength={LIMITS.setlistNameMax} onChange={(e) => setName(e.target.value)} placeholder="e.g. Sunday Worship" />
      <div className="flex gap-2">
        <Button variant="surface" size="lg" className="flex-1" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" size="lg" className="flex-1" disabled={saving || !name.trim()}>
          {saving ? <LoaderCircle className="animate-spin" /> : submitLabel}
        </Button>
      </div>
    </form>
  );
}

function Content() {
  const router = useRouter();
  const lib = useLibrary();
  const selectSetlist = usePlayer((s) => s.selectSetlist);
  const loadTrack = usePlayer((s) => s.loadTrack);
  const playing = usePlayer((s) => s.playing);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [nameDialog, setNameDialog] = useState<NameDialog>(null);
  const [songDialog, setSongDialog] = useState<{ track: Track | null } | null>(null);
  const [toDelete, setToDelete] = useState<{ kind: "setlist" | "track"; id: string; label: string } | null>(null);

  // Derived, not synced: falls back to the first setlist when nothing (or a deleted one) is selected.
  const selected = lib.setlists.find((s) => s.id === selectedId) ?? lib.setlists[0] ?? null;

  const atSetlistLimit = lib.setlists.length >= LIMITS.setlists;
  const atTrackLimit = !!selected && selected.tracks.length >= LIMITS.tracksPerSetlist;

  function playSetlist(id: string, trackId?: string) {
    if (playing) usePlayer.getState().stop();
    if (trackId) loadTrack(id, trackId);
    else selectSetlist(id);
    router.push("/");
  }

  return (
    <>
      <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
        <section aria-label="Your setlists" className="flex min-w-0 flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="eyebrow">
              Setlists · {lib.setlists.length}/{LIMITS.setlists}
            </h2>
            <Button size="sm" disabled={atSetlistLimit || lib.pending} onClick={() => setNameDialog({ mode: "create" })} title={atSetlistLimit ? `Limit of ${LIMITS.setlists} setlists reached` : undefined}>
              <Plus /> New
            </Button>
          </div>
          {lib.setlists.length === 0 ? (
            <div className="panel flex flex-col items-start gap-3 p-5 text-sm text-muted-foreground">
              <ListMusic className="size-6 text-primary" />
              <p>You don&apos;t have a setlist yet. Create one, then add the songs you play live.</p>
            </div>
          ) : (
            <ul className="flex flex-col gap-2">
              {lib.setlists.map((s) => {
                const active = s.id === selected?.id;
                return (
                  <li key={s.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedId(s.id)}
                      aria-current={active ? "true" : undefined}
                      className={cn(
                        "flex w-full items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left touch-manipulation transition-colors",
                        active ? "border-primary/40 bg-primary-soft" : "border-border bg-surface hover:bg-surface-2",
                      )}
                    >
                      <span className="min-w-0">
                        <span className={cn("block truncate font-semibold", active && "text-primary")}>{s.name}</span>
                        <span className="font-mono text-xs text-muted-foreground">
                          {s.tracks.length} / {LIMITS.tracksPerSetlist} songs
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section aria-label="Songs in setlist" className="min-w-0">
          {selected ? (
            <div className="panel p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="eyebrow">Setlist</div>
                  <h2 className="truncate text-xl font-bold">{selected.name}</h2>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" disabled={selected.tracks.length === 0} onClick={() => playSetlist(selected.id)}>
                    <Play className="fill-current" /> Play
                  </Button>
                  <Button variant="surface" size="sm" onClick={() => setNameDialog({ mode: "rename", id: selected.id, name: selected.name })}>
                    <Pencil /> Rename
                  </Button>
                  <Button variant="surface" size="sm" disabled={atSetlistLimit || lib.pending} onClick={() => void lib.duplicateSetlist(selected.id)} title={atSetlistLimit ? `Limit of ${LIMITS.setlists} setlists reached` : undefined}>
                    <Copy /> Duplicate
                  </Button>
                  <Button variant="surface" size="sm" className="text-stop" onClick={() => setToDelete({ kind: "setlist", id: selected.id, label: selected.name })}>
                    <Trash2 /> Delete
                  </Button>
                </div>
              </div>

              {selected.tracks.length === 0 ? (
                <p className="mt-6 rounded-lg bg-surface-2 px-4 py-6 text-center text-sm text-muted-foreground">No songs yet. Add your first one.</p>
              ) : (
                <ol className="mt-4 flex flex-col gap-1">
                  {selected.tracks.map((t, i) => (
                    <li key={t.id} className="flex items-center gap-2 rounded-lg px-2 py-2 hover:bg-surface-2">
                      <span className="w-6 text-center font-mono text-xs text-muted-foreground">{i + 1}</span>
                      <button type="button" onClick={() => playSetlist(selected.id, t.id)} className="min-w-0 flex-1 rounded-md text-left touch-manipulation" aria-label={`Play ${t.title}`}>
                        <span className="block truncate text-sm font-semibold">{t.title}</span>
                        <span className="block truncate font-mono text-xs text-muted-foreground">
                          {[t.artist, `${t.bpm} BPM`, sigLabel(t.timeSignature, t.beatUnit), formatDuration(t.durationSec)].filter(Boolean).join(" · ")}
                        </span>
                      </button>
                      <div className="flex shrink-0 items-center">
                        <Button variant="ghost" size="icon" aria-label={`Move ${t.title} up`} disabled={i === 0 || lib.pending} onClick={() => void lib.moveTrack(t.id, -1)}>
                          <ArrowUp />
                        </Button>
                        <Button variant="ghost" size="icon" aria-label={`Move ${t.title} down`} disabled={i === selected.tracks.length - 1 || lib.pending} onClick={() => void lib.moveTrack(t.id, 1)}>
                          <ArrowDown />
                        </Button>
                        <Button variant="ghost" size="icon" aria-label={`Edit ${t.title}`} onClick={() => setSongDialog({ track: t })}>
                          <Pencil />
                        </Button>
                        <Button variant="ghost" size="icon" aria-label={`Delete ${t.title}`} className="text-stop" onClick={() => setToDelete({ kind: "track", id: t.id, label: t.title })}>
                          <Trash2 />
                        </Button>
                      </div>
                    </li>
                  ))}
                </ol>
              )}

              <Button className="mt-4 w-full" variant="surface" size="lg" disabled={atTrackLimit || lib.pending} onClick={() => setSongDialog({ track: null })}>
                <Plus /> {atTrackLimit ? `Setlist is full (${LIMITS.tracksPerSetlist} songs)` : "Add song"}
              </Button>
            </div>
          ) : (
            <div className="panel p-6 text-sm text-muted-foreground">Select or create a setlist to manage its songs.</div>
          )}
        </section>
      </div>

      <Dialog open={!!nameDialog} onClose={() => setNameDialog(null)} title={nameDialog?.mode === "rename" ? "Rename setlist" : "New setlist"}>
        {nameDialog && (
          <NameForm
            key={nameDialog.mode === "rename" ? nameDialog.id : "new"}
            initial={nameDialog.mode === "rename" ? nameDialog.name : ""}
            submitLabel={nameDialog.mode === "rename" ? "Save" : "Create"}
            onClose={() => setNameDialog(null)}
            onSubmit={async (name) => {
              if (nameDialog.mode === "rename") return lib.renameSetlist(nameDialog.id, name);
              const id = await lib.createSetlist(name);
              if (id) setSelectedId(id);
              return !!id;
            }}
          />
        )}
      </Dialog>

      <SongDialog
        open={!!songDialog}
        track={songDialog?.track}
        onClose={() => setSongDialog(null)}
        onSubmit={async (input) => {
          if (songDialog?.track) return lib.updateTrack(songDialog.track.id, input);
          return selected ? !!(await lib.addTrack(selected.id, input)) : false;
        }}
      />

      <ConfirmDialog
        open={!!toDelete}
        title={toDelete?.kind === "setlist" ? "Delete setlist?" : "Delete song?"}
        description={
          toDelete?.kind === "setlist" ? (
            <>“{toDelete.label}” and all of its songs will be permanently deleted.</>
          ) : (
            <>“{toDelete?.label}” will be permanently deleted from this setlist.</>
          )
        }
        busy={lib.pending}
        onClose={() => setToDelete(null)}
        onConfirm={async () => {
          if (!toDelete) return;
          const ok = toDelete.kind === "setlist" ? await lib.deleteSetlist(toDelete.id) : await lib.deleteTrack(toDelete.id);
          if (ok) setToDelete(null);
        }}
      />
    </>
  );
}

export function SetlistsView() {
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-5 md:px-8 md:py-8">
      <PageHeader eyebrow="Manage" title="Setlists" description="Build the running order for each gig. Open a setlist on the Play page to practice or perform it." />
      <LibraryGate>
        <Content />
      </LibraryGate>
    </div>
  );
}
