"use client";

import { LoaderCircle, LogIn, LogOut } from "lucide-react";
import { signIn, signOut } from "next-auth/react";
import { useAuthStatus } from "@/lib/useAuthStatus";
import { cn } from "@/lib/cn";

export function AccountButton({ className, compact = false }: { className?: string; compact?: boolean }) {
  const { session, status } = useAuthStatus();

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
    <div className={cn("flex items-center gap-2 rounded-lg border border-border bg-surface-2 py-1 pl-1.5 pr-1", className)}>
      {session.user?.image ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={session.user.image} alt="" referrerPolicy="no-referrer" className="size-7 shrink-0 rounded-full" />
      ) : (
        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-primary-soft text-xs font-bold text-primary">
          {name.slice(0, 1).toUpperCase()}
        </span>
      )}
      {!compact && <span className="min-w-0 flex-1 truncate text-sm font-medium">{name.split(" ")[0]}</span>}
      <button
        type="button"
        onClick={() => signOut()}
        aria-label="Sign out"
        title="Sign out"
        className="grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground touch-manipulation hover:bg-accent hover:text-foreground"
      >
        <LogOut className="size-4" />
      </button>
    </div>
  );
}
