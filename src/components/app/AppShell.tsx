"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { AudioLines, Library, ListMusic, Play, Settings, Sparkles, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/cn";
import { useUi } from "@/lib/store/ui";
import { AccountButton } from "./AccountButton";
import { MiniPlayer } from "./MiniPlayer";
import { StageOverlay } from "./StageOverlay";

const NAV: { href: string; label: string; icon: LucideIcon }[] = [
  { href: "/", label: "Play", icon: Play },
  { href: "/setlists", label: "Setlists", icon: ListMusic },
  { href: "/library", label: "Library", icon: Library },
  { href: "/ai-studio", label: "AI Studio", icon: Sparkles },
  { href: "/settings", label: "Settings", icon: Settings },
];

function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <div className="grid size-8 place-items-center rounded-lg bg-primary text-primary-foreground">
        <AudioLines className="size-4" strokeWidth={2.5} />
      </div>
      {!compact && <span className="font-display text-lg font-bold tracking-[0.18em]">GRUV</span>}
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const stage = useUi((s) => s.stage);

  return (
    <>
      {/* The page tree stays mounted behind the stage so no state is lost; it is just hidden and inert. */}
      <div className={cn("min-h-dvh md:pl-60", stage && "hidden")} inert={stage}>
        <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-sidebar-border bg-sidebar p-4 md:flex">
          <div className="px-2 py-2">
            <Logo />
            <p className="mt-2 text-xs text-muted-foreground">Lock the tempo, find your Gruv.</p>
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
          <div className="mt-auto flex flex-col gap-3">
            <MiniPlayer vertical />
            <AccountButton />
          </div>
        </aside>

        <header className="pt-safe sticky top-0 z-20 border-b border-border bg-background/95 backdrop-blur md:hidden">
          <div className="flex h-14 items-center justify-between px-4">
            <Logo />
            <AccountButton />
          </div>
        </header>

        <main className="pb-[calc(10.5rem+env(safe-area-inset-bottom))] md:pb-10">{children}</main>

        <div className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-border bg-sidebar md:hidden">
          {pathname !== "/" && <MiniPlayer />}
          <nav aria-label="Main" className="grid grid-cols-5 border-t border-border first:border-t-0">
            {NAV.map(({ href, label, icon: Icon }) => {
              const active = isActive(pathname, href);
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-semibold touch-manipulation",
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
