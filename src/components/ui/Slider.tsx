import type { CSSProperties, ComponentProps } from "react";
import { cn } from "@/lib/cn";

type SliderProps = Omit<ComponentProps<"input">, "type" | "value" | "onChange" | "min" | "max"> & {
  value: number;
  min: number;
  max: number;
  onValueChange: (value: number) => void;
};

/** Native range input styled like the design's slider (see .gruv-range in globals.css). */
export function Slider({ value, min, max, step = 1, onValueChange, className, style, ...props }: SliderProps) {
  const fill = max > min ? ((value - min) / (max - min)) * 100 : 0;
  return (
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onValueChange(Number(e.target.value))}
      className={cn("gruv-range", className)}
      style={{ ...style, "--fill": `${Math.min(100, Math.max(0, fill))}%` } as CSSProperties}
      {...props}
    />
  );
}
