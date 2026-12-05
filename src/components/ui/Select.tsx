import type { ComponentProps } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/cn";

/** Native <select> styled like the design. Native keeps the OS picker on phones and stays accessible. */
export function Select({
  className,
  wrapperClassName,
  chevronClassName,
  children,
  ...props
}: ComponentProps<"select"> & { wrapperClassName?: string; chevronClassName?: string }) {
  return (
    <div className={cn("relative", wrapperClassName)}>
      <select
        className={cn(
          "h-12 w-full appearance-none truncate rounded-md border border-input bg-surface-2 pl-3 pr-9 text-sm text-foreground outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
          className,
        )}
        {...props}
      >
        {children}
      </select>
      <ChevronDown
        aria-hidden
        className={cn("pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground", chevronClassName)}
      />
    </div>
  );
}
