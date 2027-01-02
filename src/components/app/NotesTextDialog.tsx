"use client";

import { Copy, Share2 } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { toast } from "@/lib/store/toast";

/** A song's (or a setlist's) chart and bar notes as text (see lib/notesText), to copy or share. */
export function NotesTextDialog({ text, description, onClose }: { text: string; description: ReactNode; onClose: () => void }) {
  // Phones (and some desktops) can hand the text to another app: a chat, a notes app.
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Copied");
    } catch {
      toast.error("Couldn't copy. Select the text and copy it instead.");
    }
  }

  async function share() {
    try {
      await navigator.share({ text });
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError")) toast.error("Couldn't share. Copy it instead.");
    }
  }

  return (
    <Dialog open onClose={onClose} title="Notes as text" description={description}>
      <pre className="max-h-[50dvh] overflow-y-auto rounded-lg bg-surface-2 px-3 py-2 font-sans text-sm whitespace-pre-wrap wrap-break-word">
        {text}
      </pre>
      <div className="mt-5 flex gap-2">
        {canShare && (
          <Button variant="surface" size="lg" className="flex-1" onClick={() => void share()}>
            <Share2 /> Share
          </Button>
        )}
        <Button size="lg" className="flex-1" onClick={() => void copy()}>
          <Copy /> Copy
        </Button>
      </div>
    </Dialog>
  );
}
