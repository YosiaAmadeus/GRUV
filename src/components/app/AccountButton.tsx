"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";
import { LoaderCircle, LogIn, UserRound } from "lucide-react";
import { signIn } from "next-auth/react";
import { useAuthStatus } from "@/lib/useAuthStatus";
import { cn } from "@/lib/cn";

/** Someone who isn't signed in: a plain figure in place of a photo. */
export function GuestAvatar({ className }: { className?: string }) {
  return (
    <span className={cn("grid size-7 shrink-0 place-items-center rounded-full bg-accent text-muted-foreground", className)}>
      <UserRound className="size-[60%]" />
    </span>
  );
}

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

/**
 * Signed in: your photo and name, which open Settings (that is where you sign out). Signed out: Continue with Google
 * (signs up or in, see SignInButton), or with `signedOut="guest"` the same box as "Guest", which opens Settings (where
 * that button is). `showStatus` adds an Online/Offline line under the name.
 */
export function AccountButton({
  className,
  compact = false,
  showStatus = false,
  signedOut = "button",
}: {
  className?: string;
  compact?: boolean;
  showStatus?: boolean;
  signedOut?: "button" | "guest";
}) {
  const { session, status } = useAuthStatus();
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);

  if (status === "loading") {
    return (
      <div className={cn("grid h-9 place-items-center", className)} aria-label="Loading account">
        <LoaderCircle className="size-4 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!session && signedOut === "button") {
    return (
      <button
        type="button"
        onClick={() => signIn("google")}
        aria-label="Continue with Google"
        className={cn(
          "inline-flex h-9 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-border bg-surface-2 px-3",
          "text-sm font-semibold touch-manipulation hover:bg-accent",
          className,
        )}
      >
        {/* A phone narrower than 360 px has room for "Continue" next to the logo, not the whole line. */}
        <LogIn className="size-4" />
        <span>
          Continue<span className="max-[359px]:hidden">&nbsp;with Google</span>
        </span>
      </button>
    );
  }

  const name = session ? (session.user?.name ?? session.user?.email ?? "Account") : "Guest";
  return (
    <Link
      href="/settings"
      aria-label={session ? `Account: ${name}. Open settings` : "Guest, not signed in. Open settings to sign in"}
      title={session ? "Account and settings" : "Not signed in"}
      className={cn(
        "flex items-center gap-2 rounded-lg border border-border bg-surface-2 py-1 pl-1.5 pr-3 touch-manipulation transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        compact && "pr-1.5",
        className,
      )}
    >
      {session ? <UserAvatar image={session.user?.image} name={name} /> : <GuestAvatar />}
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
