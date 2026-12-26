"use client";

import Link from "next/link";
import { ChevronLeft, ChevronRight, LoaderCircle, LogIn, Save } from "lucide-react";
import { signIn } from "next-auth/react";
import { useAuthStatus } from "@/lib/useAuthStatus";
import { Button } from "@/components/ui/Button";
import { Select } from "@/components/ui/Select";
import { cn } from "@/lib/cn";
import { formatBpm, formatDuration, sigLabel } from "@/lib/music";
import { useLibrary } from "@/lib/store/library";
import { usePlayer } from "@/lib/store/player";
import { useCurrentTrack } from "@/lib/store/selectors";

export function PlaySetlistPanel({ onSaveNew, saveNewDisabled }: { onSaveNew?: () => void; saveNewDisabled?: boolean }) {
  const { status } = useAuthStatus();
  const libStatus = useLibrary((s) => s.status);
  const setlists = useLibrary((s) => s.setlists);
  const load = useLibrary((s) => s.load);
  const currentTrackId = usePlayer((s) => s.currentTrackId);
  const selectSetlist = usePlayer((s) => s.selectSetlist);
  const exitSetlist = usePlayer((s) => s.exitSetlist);
  const switchTrack = usePlayer((s) => s.switchTrack);
  const step = usePlayer((s) => s.step);
  const { setlist } = useCurrentTrack();

  let body: React.ReactNode;
  if (status === "stalled") {
    body = (
      <div className="flex flex-col items-start gap-3 text-sm">
        <p className="text-muted-foreground">Couldn&apos;t check your sign-in. Check your connection.</p>
        <Button variant="surface" size="sm" onClick={() => window.location.reload()}>
          Reload
        </Button>
      </div>
    );
  } else if (status === "unauthenticated") {
    body = (
      <div className="flex flex-col items-start gap-3 text-sm text-muted-foreground">
        <p>Sign in to load your setlists. Without signing in, you can only use Free Tempo.</p>
        <Button variant="surface" onClick={() => signIn("google")}>
          <LogIn /> Sign in
        </Button>
      </div>
    );
  } else if (status === "loading" || libStatus === "idle" || libStatus === "loading") {
    body = (
      <div className="flex justify-center py-6 text-muted-foreground" role="status" aria-label="Loading setlists">
        <LoaderCircle className="animate-spin" />
      </div>
    );
  } else if (libStatus === "error") {
    body = (
      <div className="flex flex-col items-start gap-3 text-sm">
        <p className="text-muted-foreground">Couldn&apos;t load your setlists.</p>
        <Button variant="surface" size="sm" onClick={() => void load()}>
          Try again
        </Button>
      </div>
    );
  } else if (setlists.length === 0) {
    body = <p className="text-sm text-muted-foreground">No setlists yet. Create one to queue your songs.</p>;
  } else if (!setlist) {
    body = (
      <ul className="flex flex-col gap-1">
        {setlists.map((s) => (
          <li key={s.id}>
            <button
              type="button"
              onClick={() => selectSetlist(s.id)}
              className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left hover:bg-surface-2"
            >
              <span className="min-w-0 truncate text-sm font-semibold">{s.name}</span>
              <span className="font-mono text-xs text-muted-foreground">{s.tracks.length}</span>
            </button>
          </li>
        ))}
      </ul>
    );
  } else if (setlist.tracks.length === 0) {
    body = <p className="text-sm text-muted-foreground">This setlist has no songs yet. Add some from Setlists.</p>;
  } else {
    body = (
      <ol className="flex flex-col gap-1">
        {setlist.tracks.map((t, i) => {
          const active = t.id === currentTrackId;
          return (
            <li key={t.id}>
              <button
                type="button"
                onClick={() => switchTrack(setlist.id, t.id)}
                aria-current={active ? "true" : undefined}
                className={cn("flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left touch-manipulation", active ? "bg-primary-soft" : "hover:bg-surface-2")}
              >
                <span className={cn("w-4 font-mono text-xs", active ? "text-primary" : "text-muted-foreground")}>{i + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className={cn("block truncate text-sm font-semibold", active && "text-primary")}>{t.title}</span>
                  <span className="font-mono text-xs text-muted-foreground">
                    {[formatBpm(t.bpm), sigLabel(t.timeSignature, t.beatUnit), formatDuration(t.durationSec)].filter(Boolean).join(" · ")}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    );
  }

  return (
    <aside className="panel h-fit min-w-0 p-4 lg:sticky lg:top-8 lg:max-h-[calc(100dvh-4rem)] lg:overflow-y-auto">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="eyebrow">Setlist</div>
          <div className="truncate font-display font-bold">{setlist?.name ?? "None selected"}</div>
        </div>
        {setlist && (
          <div className="flex gap-1">
            <Button variant="surface" size="icon" className="size-10" disabled={setlist.tracks.length < 2} onClick={() => step(-1)} aria-label="Previous song">
              <ChevronLeft />
            </Button>
            <Button variant="surface" size="icon" className="size-10" disabled={setlist.tracks.length < 2} onClick={() => step(1)} aria-label="Next song">
              <ChevronRight />
            </Button>
          </div>
        )}
      </div>

      {setlist && setlists.length > 1 && (
        <div className="mb-3">
          <label htmlFor="switch-setlist" className="sr-only">
            Switch setlist
          </label>
          <Select id="switch-setlist" className="h-10" value={setlist.id} onChange={(e) => selectSetlist(e.target.value)}>
            {setlists.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </div>
      )}

      {body}

      {setlist && onSaveNew && (
        <Button variant="surface" size="sm" className="mt-3 w-full" disabled={saveNewDisabled} onClick={onSaveNew} title={saveNewDisabled ? "The setlist is full" : "Save the current tempo and settings as a new song"}>
          <Save /> Save as new song
        </Button>
      )}

      <div className="mt-3 flex items-center justify-between gap-3">
        <Link href="/setlists" className="text-sm font-semibold text-primary hover:underline">
          Manage setlists
        </Link>
        {setlist && (
          <button type="button" onClick={exitSetlist} className="text-sm text-muted-foreground hover:text-foreground">
            Free Tempo
          </button>
        )}
      </div>
    </aside>
  );
}
