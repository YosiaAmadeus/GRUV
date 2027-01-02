"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { Headphones, Library, ListMusic, Play, Settings, Sparkles, Square, Volume2, VolumeX, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/cn";
import { usePlayer } from "@/lib/store/player";
import { useUi } from "@/lib/store/ui";
import { useAuthStatus } from "@/lib/useAuthStatus";
import { AccountButton, GuestAvatar, UserAvatar } from "./AccountButton";
import { MiniPlayer } from "./MiniPlayer";
import { StageOverlay } from "./StageOverlay";

const NAV: { href: string; label: string; icon: LucideIcon }[] = [
  { href: "/", label: "Play", icon: Play },
  { href: "/practice", label: "Practice", icon: Headphones },
  { href: "/setlists", label: "Setlists", icon: ListMusic },
  { href: "/library", label: "Library", icon: Library },
  { href: "/ai-studio", label: "AI Studio", icon: Sparkles },
  { href: "/settings", label: "Settings", icon: Settings },
];

function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * Whether the metronome's own Play shows: not on the Play page (it is the page), and on the Practice page (which has a
 * player of its own) only while the metronome plays, so it can be stopped there.
 */
function useMetronomeControls(pathname: string) {
  const playing = usePlayer((s) => s.playing);
  return pathname !== "/" && (pathname !== "/practice" || playing);
}

/** The full GRUV logo (a small local file with a transparent background, so it also shows offline). */
function Logo() {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src="/logo/gruv-wordmark.png" alt="GRUV" width={720} height={201} className="h-7 w-auto shrink-0" />
  );
}

/** Slim icon-only navigation for landscape phones, where a sidebar or bottom bar would eat the screen. */
function Rail({ pathname }: { pathname: string }) {
  const playing = usePlayer((s) => s.playing);
  const muted = usePlayer((s) => s.muted);
  const togglePlay = usePlayer((s) => s.togglePlay);
  const toggleMute = usePlayer((s) => s.toggleMute);
  const showPlay = pathname !== "/practice" || playing;
  const { session, status } = useAuthStatus();

  const item = "grid size-10 shrink-0 place-items-center rounded-lg touch-manipulation [@media(max-height:419px)]:size-8";
  const name = session?.user?.name ?? session?.user?.email ?? "account";

  return (
    <aside
      aria-label="Navigation"
      className="app-rail fixed inset-y-0 left-0 z-30 w-16 flex-col items-center gap-1 overflow-y-auto border-r border-sidebar-border bg-sidebar py-2 [scrollbar-width:none]"
    >
      <Link
        href="/"
        aria-label="GRUV"
        className="mb-1 shrink-0 [@media(max-height:340px)]:hidden"
      >
        {/* The rail is too narrow for the full logo, so it shows the G. mark. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo/gruv-mark.png" alt="" width={256} height={256} className="size-8" />
      </Link>
      <nav aria-label="Main" className="flex flex-col items-center gap-1">
        {NAV.map(({ href, label, icon: Icon }) => {
          const active = isActive(pathname, href);
          return (
            <Link
              key={href}
              href={href}
              aria-label={label}
              title={label}
              aria-current={active ? "page" : undefined}
              className={cn(item, active ? "bg-primary-soft text-primary" : "text-muted-foreground hover:bg-sidebar-accent hover:text-foreground")}
            >
              <Icon className="size-5" />
            </Link>
          );
        })}
      </nav>
      <div className="mt-auto flex flex-col items-center gap-1 pt-2">
        <button
          type="button"
          onClick={toggleMute}
          aria-label={muted ? "Unmute" : "Mute"}
          aria-pressed={muted}
          className={cn(item, "border", muted ? "border-warning/50 text-warning" : "border-border bg-surface-2")}
        >
          {muted ? <VolumeX className="size-5" /> : <Volume2 className="size-5" />}
        </button>
        {showPlay && (
          <button
            type="button"
            onClick={togglePlay}
            aria-label={playing ? "Stop" : "Play"}
            className={cn(item, "font-bold", playing ? "bg-stop text-stop-foreground" : "bg-primary text-primary-foreground")}
          >
            {playing ? <Square className="size-5 fill-current" /> : <Play className="size-5 fill-current" />}
          </button>
        )}
        {status === "authenticated" ? (
          <Link href="/settings" aria-label={`Account: ${name}. Open settings`} title={name} className={cn(item, "hover:bg-sidebar-accent")}>
            <UserAvatar image={session?.user?.image} name={name} className="size-6" />
          </Link>
        ) : status === "loading" ? null : (
          <Link
            href="/settings"
            aria-label="Guest, not signed in. Open settings to sign in"
            title="Not signed in"
            className={cn(item, "hover:bg-sidebar-accent")}
          >
            <GuestAvatar className="size-6" />
          </Link>
        )}
      </div>
    </aside>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const stage = useUi((s) => s.stage);
  const mini = useMetronomeControls(pathname);

  return (
    <>
      {/* The page tree stays mounted behind the stage so no state is lost; it is just hidden and inert. */}
      <div className={cn("app-shell min-h-dvh", stage && "hidden")} inert={stage}>
        <aside className="app-sidebar fixed inset-y-0 left-0 z-30 w-60 flex-col overflow-y-auto border-r border-sidebar-border bg-sidebar p-4">
          <div className="flex flex-col items-center px-2 py-2 text-center">
            <Logo />
            {/* One line: it needs the sidebar's full inner width, so it steps out of the block's side padding. */}
            <p className="-mx-2 mt-2 whitespace-nowrap text-xs text-muted-foreground">Sequence your chart, own your Gruv.</p>
          </div>
          <nav aria-label="Main" className="mt-6 flex flex-col gap-1">
            {NAV.map(({ href, label, icon: Icon }) => {
              const active = isActive(pathname, href);
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex h-11 items-center gap-3 rounded-lg px-3 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    active ? "bg-primary-soft text-primary" : "text-muted-foreground hover:bg-sidebar-accent hover:text-foreground",
                  )}
                >
                  <Icon className="size-4" />
                  {label}
                  {active && <span className="ml-auto size-1.5 rounded-full bg-primary" />}
                </Link>
              );
            })}
          </nav>
          <div className="mt-auto flex flex-col gap-3 pt-6">
            {mini && <MiniPlayer vertical />}
            <AccountButton showStatus signedOut="guest" />
          </div>
        </aside>

        <Rail pathname={pathname} />

        <header className="app-header pt-safe sticky top-0 z-20 border-b border-border bg-background/95 backdrop-blur">
          <div className="flex h-14 items-center justify-between px-4 [@media(max-height:560px)]:h-11">
            <Logo />
            <AccountButton />
          </div>
        </header>

        <main className="app-main">{children}</main>

        <div className="app-bottombar pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-border bg-sidebar">
          {mini && <MiniPlayer />}
          <nav aria-label="Main" className="grid grid-cols-6 border-t border-border first:border-t-0">
            {NAV.map(({ href, label, icon: Icon }) => {
              const active = isActive(pathname, href);
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-semibold touch-manipulation [@media(max-height:560px)]:h-14",
                    active ? "text-primary" : "text-muted-foreground",
                  )}
                >
                  <Icon className="size-5" />
                  {label}
                </Link>
              );
            })}
          </nav>
        </div>
      </div>

      {stage && <StageOverlay />}
    </>
  );
}
