import type { ComponentProps } from "react";
import { cn } from "@/lib/cn";

const base =
  "inline-flex select-none touch-manipulation items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 aria-disabled:opacity-40 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0";

const variants = {
  default: "bg-primary text-primary-foreground shadow hover:bg-primary/90",
  destructive: "bg-destructive text-foreground shadow-sm hover:bg-destructive/90",
  outline: "border border-input bg-background shadow-sm hover:bg-accent",
  ghost: "hover:bg-accent",
  link: "text-primary underline-offset-4 hover:underline",
  surface: "border border-border bg-surface-2 text-foreground hover:bg-accent",
  play: "glow bg-primary font-bold text-primary-foreground hover:bg-primary/90",
  stop: "bg-stop font-bold text-stop-foreground hover:bg-stop/90",
  active: "border border-primary/40 bg-primary-soft text-primary hover:bg-primary-soft",
} as const;

const sizes = {
  default: "h-9 px-4 py-2",
  sm: "h-8 rounded-md px-3 text-xs",
  lg: "h-11 rounded-lg px-6 text-base",
  icon: "h-9 w-9",
  touch: "h-14 rounded-xl px-5 text-base [&_svg]:size-5",
  xl: "h-20 rounded-2xl px-8 text-lg [&_svg]:size-7",
} as const;

export type ButtonVariant = keyof typeof variants;
export type ButtonSize = keyof typeof sizes;

export function buttonClass(variant: ButtonVariant = "default", size: ButtonSize = "default", className?: string) {
  return cn(base, variants[variant], sizes[size], className);
}

export function Button({
  variant = "default",
  size = "default",
  className,
  type = "button",
  ...props
}: ComponentProps<"button"> & { variant?: ButtonVariant; size?: ButtonSize }) {
  return <button type={type} className={buttonClass(variant, size, className)} {...props} />;
}
