"use client";

import { useEffect, useState } from "react";

const SEEN_KEY = "gruv-splash";
/** How long the logo and tagline stay up at least, so the tagline can actually be read. */
const MIN_MS = 1100;

/**
 * Launch screen for the installed app: the logo with its tagline. Android's own splash can only show the app icon,
 * so this takes over right after it. It is plain HTML + CSS, on screen from the first paint, shown only when the app
 * runs as an installed app (never in a browser tab), once per launch, and never when a refresh returns you to Stage.
 * See layout.tsx for the pre-paint script that hides it on later page loads.
 */
export function Splash() {
  const [done, setDone] = useState(false);

  useEffect(() => {
    try {
      sessionStorage.setItem(SEEN_KEY, "1"); // a refresh in this launch skips the splash
    } catch {
      // storage blocked: it may show again after a refresh, which is harmless
    }
    const timer = window.setTimeout(() => requestAnimationFrame(() => setDone(true)), MIN_MS);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <div className="app-splash" data-done={done} aria-hidden="true">
      <div className="app-splash-box">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo/gruv-wordmark.png" alt="" width={720} height={201} className="app-splash-logo" />
        <p className="app-splash-tagline">Stage-Ready Chart Sequencer</p>
      </div>
    </div>
  );
}
