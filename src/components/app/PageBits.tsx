"use client";

import { LoaderCircle, LogIn } from "lucide-react";
import { signIn } from "next-auth/react";
import { useAuthStatus } from "@/lib/useAuthStatus";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { useLibrary } from "@/lib/store/library";

export function PageHeader({ eyebrow, title, description, actions }: { eyebrow?: string; title: string; description?: string; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1 className="mt-1 text-2xl font-bold md:text-4xl">{title}</h1>
        {description && <p className="mt-1 max-w-prose text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions}
    </div>
  );
}

/** Renders children only when signed in and the library has loaded; otherwise a matching state. */
export function LibraryGate({ children }: { children: ReactNode }) {
  const { status } = useAuthStatus();
  const libStatus = useLibrary((s) => s.status);
  const error = useLibrary((s) => s.error);
  const offline = useLibrary((s) => s.offline);
  const load = useLibrary((s) => s.load);

  if (status === "stalled") {
    return (
      <div className="panel flex flex-col items-start gap-3 p-6">
        <h2 className="text-lg font-bold">Couldn&apos;t check your sign-in</h2>
        <p className="text-sm text-muted-foreground">The server isn&apos;t answering. Check your connection and try again.</p>
        <Button variant="surface" onClick={() => window.location.reload()}>
          Reload
        </Button>
      </div>
    );
  }
  if (status === "unauthenticated") {
    return (
      <div className="panel flex flex-col items-start gap-3 p-6">
        <h2 className="text-lg font-bold">Sign in to see your music</h2>
        <p className="max-w-prose text-sm text-muted-foreground">Setlists and songs are saved to your account so they follow you from laptop to phone.</p>
        <Button size="lg" onClick={() => signIn("google")}>
          <LogIn /> Sign in with Google
        </Button>
      </div>
    );
  }
  if (status === "loading" || libStatus === "idle" || libStatus === "loading") {
    return (
      <div className="flex justify-center py-16 text-muted-foreground" role="status" aria-label="Loading">
        <LoaderCircle className="size-6 animate-spin" />
      </div>
    );
  }
  if (libStatus === "error") {
    return (
      <div className="panel flex flex-col items-start gap-3 p-6">
        <h2 className="text-lg font-bold">Couldn&apos;t load your music</h2>
        <p className="text-sm text-muted-foreground">{error}</p>
        <Button variant="surface" onClick={() => void load()}>
          Try again
        </Button>
      </div>
    );
  }
  return (
    <>
      {offline && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
          <span>
            <span className="font-semibold">Offline.</span> Showing your last synced setlists; changes can&apos;t be saved until you&apos;re back online.
          </span>
          <Button variant="surface" size="sm" onClick={() => void load()}>
            Retry
          </Button>
        </div>
      )}
      {children}
    </>
  );
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "Delete",
  busy,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  description: ReactNode;
  confirmLabel?: string;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog open={open} onClose={onClose} title={title} description={description}>
      <div className="flex gap-2">
        <Button variant="surface" size="lg" className="flex-1" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="destructive" size="lg" className="flex-1" disabled={busy} onClick={onConfirm}>
          {busy ? <LoaderCircle className="animate-spin" /> : confirmLabel}
        </Button>
      </div>
    </Dialog>
  );
}
