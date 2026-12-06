import { readFileSync } from "node:fs";
import type { NextConfig } from "next";
import withPWAInit from "@ducanh2912/next-pwa";

const withPWA = withPWAInit({
  dest: "public",
  disable: process.env.NODE_ENV === "development", // PWA hanya aktif saat production (build) agar tidak mengganggu proses dev
  register: true,
  // Never hard-reload when the network comes back: a reload would kill the metronome mid-song.
  reloadOnOnline: false,
  // Serve the start page from the precache so launching on a bad venue connection doesn't hang.
  dynamicStartUrl: false,
  // Pages reached by in-app navigation are cached too, so every route opens offline.
  cacheOnFrontEndNav: true,
  // Design sources and starter-template leftovers don't need to be downloaded by the service worker.
  publicExcludes: ["!noprecache/**/*", "!logo/gruv-*master*", "!logo/*-v1.png", "!*.svg", "!splash/**/*"],
  extendDefaultRuntimeCaching: true,
  workboxOptions: {
    runtimeCaching: [
      // Session/CSRF responses must never be served from a cache.
      { urlPattern: /\/api\/auth\/.*/, handler: "NetworkOnly" },
    ],
  },
});

// The version shown in Settings → About comes from package.json, so there is one place to bump.
const { version } = JSON.parse(readFileSync("./package.json", "utf8")) as { version: string };

const nextConfig: NextConfig = {
  env: { NEXT_PUBLIC_APP_VERSION: version },
  // Dev only: lets you open `npm run dev` from a phone/tablet on the same Wi-Fi (e.g. http://192.168.1.9:3000).
  // Without this Next blocks its dev scripts for non-localhost hosts and the page never becomes interactive.
  allowedDevOrigins: ["192.168.*.*", "10.*.*.*"],
};

export default withPWA(nextConfig);
