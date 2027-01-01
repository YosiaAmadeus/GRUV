"use client";

import { useEffect, useState } from "react";
import { getPractice } from "@/lib/audio/engine";
import { usePractice } from "@/lib/store/practice";

/** Where the Practice recording is, every frame while it plays. Only for small parts of a page: it renders them every frame. */
export function usePracticePosition(): number {
  const playing = usePractice((s) => s.playing);
  const pausedAt = usePractice((s) => s.pausedAt);
  const [live, setLive] = useState(0);
  useEffect(() => {
    if (!playing) return;
    let id = 0;
    const frame = () => {
      setLive(getPractice().position());
      id = requestAnimationFrame(frame);
    };
    id = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(id);
  }, [playing]);
  return playing ? live : pausedAt;
}
