"use client";

import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, NotebookPen, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import { formatBpm, formatDuration, sigLabel } from "@/lib/music";
import { PLAYING_SONG_LOCKED } from "@/lib/store/selectors";
import { toast } from "@/lib/store/toast";
import type { Track } from "@/lib/types";

interface RowProps {
  track: Track;
  index: number;
  /** The song is playing: its chart, details and delete stay shut (a tap says why) until the metronome stops. */
  locked: boolean;
  onPlay: (track: Track) => void;
  onEdit: (track: Track) => void;
  onNotes: (track: Track) => void;
  onDelete: (track: Track) => void;
}

function Row({ track, index, locked, onPlay, onEdit, onNotes, onDelete }: RowProps) {
  const guard = (run: (track: Track) => void) => () => (locked ? toast.info(PLAYING_SONG_LOCKED) : run(track));
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: track.id });
  // Move vertically only, and never stretch the row while it is being dragged.
  const style = { transform: CSS.Transform.toString(transform ? { ...transform, x: 0, scaleX: 1, scaleY: 1 } : null), transition };

  return (
    <li
      ref={setNodeRef}
      style={style}
      className={cn(
        "flex items-center gap-1 rounded-lg px-1 py-2 sm:gap-2 sm:px-2",
        isDragging ? "relative z-10 bg-surface-2 shadow-xl ring-1 ring-primary/40" : "hover:bg-surface-2",
      )}
    >
      {/* The handle is the only part that starts a drag, so scrolling the list with a finger still works. */}
      <button
        type="button"
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        aria-label={`Reorder ${track.title}. Press space to pick it up, then use the arrow keys.`}
        title="Drag to reorder"
        className="grid size-10 shrink-0 cursor-grab touch-none place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing"
      >
        <GripVertical className="size-5" />
      </button>
      <span className="w-5 text-center font-mono text-xs text-muted-foreground">{index + 1}</span>
      <button type="button" onClick={() => onPlay(track)} className="min-w-0 flex-1 rounded-md text-left touch-manipulation" aria-label={`Play ${track.title}`}>
        <span className="block truncate text-sm font-semibold">{track.title}</span>
        <span className="block truncate font-mono text-xs text-muted-foreground">
          {[`${formatBpm(track.bpm)} BPM`, sigLabel(track.timeSignature, track.beatUnit), formatDuration(track.durationSec)].filter(Boolean).join(" · ")}
        </span>
      </button>
      <div className="flex shrink-0 items-center">
        <Button
          variant="ghost"
          size="icon"
          aria-label={`Chart and notes for ${track.title}`}
          aria-disabled={locked || undefined}
          title={locked ? PLAYING_SONG_LOCKED : "Chart and bar notes"}
          className={track.sections?.length || track.notes?.length ? "text-primary" : undefined}
          onClick={guard(onNotes)}
        >
          <NotebookPen />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label={`Edit ${track.title}`}
          aria-disabled={locked || undefined}
          title={locked ? PLAYING_SONG_LOCKED : undefined}
          onClick={guard(onEdit)}
        >
          <Pencil />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label={`Delete ${track.title}`}
          aria-disabled={locked || undefined}
          title={locked ? PLAYING_SONG_LOCKED : undefined}
          className="text-stop"
          onClick={guard(onDelete)}
        >
          <Trash2 />
        </Button>
      </div>
    </li>
  );
}

/** The songs of a setlist, reorderable by dragging the handle (mouse, touch) or with the keyboard. */
export function SortableTrackList({
  tracks,
  lockedId,
  onReorder,
  onPlay,
  onEdit,
  onNotes,
  onDelete,
}: {
  tracks: Track[];
  /** The song that is playing, which can't be changed until the metronome stops. */
  lockedId: string | null;
  onReorder: (orderedIds: string[]) => void;
  onPlay: (track: Track) => void;
  onEdit: (track: Track) => void;
  onNotes: (track: Track) => void;
  onDelete: (track: Track) => void;
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const ids = tracks.map((t) => t.id);

  function onDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return;
    const from = ids.indexOf(String(active.id));
    const to = ids.indexOf(String(over.id));
    if (from < 0 || to < 0) return;
    onReorder(arrayMove(ids, from, to));
  }

  return (
    <DndContext id="setlist-tracks" sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        <ol className="mt-4 flex flex-col gap-1">
          {tracks.map((t, i) => (
            <Row key={t.id} track={t} index={i} locked={t.id === lockedId} onPlay={onPlay} onEdit={onEdit} onNotes={onNotes} onDelete={onDelete} />
          ))}
        </ol>
      </SortableContext>
    </DndContext>
  );
}
