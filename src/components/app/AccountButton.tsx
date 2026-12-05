"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";
import { LoaderCircle, LogIn } from "lucide-react";
import { signIn } from "next-auth/react";
import { useAuthStatus } from "@/lib/useAuthStatus";
import { cn } from "@/lib/cn";

/** The user's Google photo, or their initial when there is none. */
export function UserAvatar({ image, name, className }: { image?: string | null; name: string; className?: string }) {
  if (image) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={image} alt="" referrerPolicy="no-referrer" className={cn("size-7 shrink-0 rounded-full", className)} />;
  }
  return (
    <span className={cn("grid size-7 shrink-0 place-items-center rounded-full bg-primary-soft text-xs font-bold text-primary", className)}>
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

function subscribeOnline(onChange: () => void) {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

/** Signed out: a Sign in button. Signed in: your photo and name, which open Settings (that is where you sign out). `showStatus` adds an Online/Offline line under the name. */
export function AccountButton({ className, compact = false, showStatus = false }: { className?: string; compact?: boolean; showStatus?: boolean }) {
  const { session, status } = useAuthStatus();
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);

  if (status === "loading") {
    return (
      <div className={cn("grid h-9 place-items-center", className)} aria-label="Loading account">
        <LoaderCircle className="size-4 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!session) {
    return (
      <button
        type="button"
        onClick={() => signIn("google")}
        className={cn(
          "inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-border bg-surface-2 px-3 text-sm font-semibold touch-manipulation hover:bg-accent",
          className,
        )}
      >
        <LogIn className="size-4" /> Sign in
      </button>
    );
  }

  const name = session.user?.name ?? session.user?.email ?? "Account";
  return (
    <Link
      href="/settings"
      aria-label={`Account: ${name}. Open settings`}
      title="Account and settings"
      className={cn(
        "flex items-center gap-2 rounded-lg border border-border bg-surface-2 py-1 pl-1.5 pr-3 touch-manipulation transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        compact && "pr-1.5",
        className,
      )}
    >
      <UserAvatar image={session.user?.image} name={name} />
      {!compact && (
        <span className="flex min-w-0 flex-1 flex-col leading-tight">
          <span className="truncate text-sm font-medium">{name.split(" ")[0]}</span>
          {showStatus && (
            <span className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
              <span aria-hidden className={cn("size-1.5 rounded-full", online ? "bg-primary" : "bg-warning")} />
              {online ? "Online" : "Offline"}
            </span>
          )}
        </span>
      )}
    </Link>
  );
}
