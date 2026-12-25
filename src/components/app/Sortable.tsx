"use client";

import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical } from "lucide-react";
import { cn } from "@/lib/cn";

/**
 * A list whose rows are reordered by dragging their handle (mouse, touch) or with the keyboard. `ids` are the rows in order.
 * `disabled` keeps the rows where they are (the handles stay, dimmed).
 */
export function SortableList({
  id,
  ids,
  onReorder,
  disabled = false,
  className,
  children,
}: {
  id: string;
  ids: (string | number)[];
  onReorder: (orderedIds: (string | number)[]) => void;
  disabled?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  function onDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return;
    const from = ids.indexOf(active.id as string | number);
    const to = ids.indexOf(over.id as string | number);
    if (from < 0 || to < 0) return;
    onReorder(arrayMove(ids.slice(), from, to));
  }

  return (
    <DndContext id={id} sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
      <SortableContext items={ids} strategy={verticalListSortingStrategy} disabled={disabled}>
        <ol className={className}>{children}</ol>
      </SortableContext>
    </DndContext>
  );
}

/** One row of a SortableList. `children` gets the drag handle to put wherever it fits in the row. */
export function SortableRow({
  id,
  label,
  className,
  children,
}: {
  id: string | number;
  label: string;
  className?: string;
  children: (handle: React.ReactNode) => React.ReactNode;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id });
  const disabled = attributes["aria-disabled"];
  // Move vertically only, and never stretch the row while it is being dragged.
  const style = {
    transform: CSS.Transform.toString(transform ? { ...transform, x: 0, scaleX: 1, scaleY: 1 } : null),
    transition,
  };

  const handle = (
    <button
      type="button"
      ref={setActivatorNodeRef}
      {...attributes}
      {...listeners}
      disabled={disabled || undefined}
      aria-label={`Reorder ${label}. Press space to pick it up, then use the arrow keys.`}
      title="Drag to reorder"
      className="grid size-10 shrink-0 cursor-grab touch-none place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing disabled:pointer-events-none disabled:opacity-40"
    >
      <GripVertical className="size-5" />
    </button>
  );

  return (
    <li ref={setNodeRef} style={style} className={cn(className, isDragging && "relative z-10 shadow-xl ring-1 ring-primary/40")}>
      {children(handle)}
    </li>
  );
}
