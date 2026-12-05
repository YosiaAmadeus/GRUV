"use client";

import { CircleAlert, CircleCheck, Info, X } from "lucide-react";
import { useToasts } from "@/lib/store/toast";
import { cn } from "@/lib/cn";

export function Toaster() {
  const toasts = useToasts((s) => s.toasts);
  const dismiss = useToasts((s) => s.dismiss);

  return (
    <div
      aria-live="polite"
      className="app-toaster pointer-events-none fixed inset-x-0 z-[60] flex flex-col items-center gap-2 px-4"
    >
      {toasts.map((t) => {
        const Icon = t.kind === "error" ? CircleAlert : t.kind === "success" ? CircleCheck : Info;
        return (
          <div
            key={t.id}
            role={t.kind === "error" ? "alert" : "status"}
            className="gruv-toast pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-xl border border-border bg-popover px-4 py-3 text-sm shadow-2xl"
          >
            <Icon
              className={cn(
                "mt-0.5 size-4 shrink-0",
                t.kind === "error" ? "text-stop" : t.kind === "success" ? "text-primary" : "text-muted-foreground",
              )}
            />
            <p className="flex-1 leading-snug">{t.message}</p>
            <button
              type="button"
              onClick={() => dismiss(t.id)}
              aria-label="Dismiss notification"
              className="-m-1 grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
