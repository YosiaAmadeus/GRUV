import type { Metadata, Viewport } from "next";
import { JetBrains_Mono, Manrope, Space_Grotesk } from "next/font/google";
import "./globals.css";
import NextAuthProvider from "../components/providers/NextAuthProvider";
import { AppShell } from "@/components/app/AppShell";
import { InstallPrompt } from "@/components/app/InstallPrompt";
import { MetronomeController } from "@/components/app/MetronomeController";
import { Splash } from "@/components/app/Splash";
import { Toaster } from "@/components/ui/Toaster";

const manrope = Manrope({ subsets: ["latin"], variable: "--font-manrope", display: "swap" });
const spaceGrotesk = Space_Grotesk({ subsets: ["latin"], variable: "--font-space-grotesk", display: "swap" });
const jetbrainsMono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-jetbrains-mono", display: "swap" });

export const viewport: Viewport = {
  themeColor: "#0b0e0e",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export const metadata: Metadata = {
  title: { default: "GRUV — Stage-Ready Chart Sequencer", template: "%s — GRUV" },
  description: "Stage-ready chart sequencer for drummers",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "GRUV",
    statusBarStyle: "black-translucent",
    startupImage: [
    { url: "/splash/splash-1290x2796.png", media: "(device-width: 430px) and (device-height: 932px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)" },
    { url: "/splash/splash-1179x2556.png", media: "(device-width: 393px) and (device-height: 852px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)" },
    { url: "/splash/splash-1284x2778.png", media: "(device-width: 428px) and (device-height: 926px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)" },
    { url: "/splash/splash-1170x2532.png", media: "(device-width: 390px) and (device-height: 844px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)" },
    { url: "/splash/splash-1125x2436.png", media: "(device-width: 375px) and (device-height: 812px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)" },
    { url: "/splash/splash-828x1792.png", media: "(device-width: 414px) and (device-height: 896px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)" },
    { url: "/splash/splash-750x1334.png", media: "(device-width: 375px) and (device-height: 667px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)" },
    { url: "/splash/splash-1668x2388.png", media: "(device-width: 834px) and (device-height: 1194px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)" },
    { url: "/splash/splash-1640x2360.png", media: "(device-width: 820px) and (device-height: 1180px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)" },
    { url: "/splash/splash-2048x2732.png", media: "(device-width: 1024px) and (device-height: 1366px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)" },
    ],
  },
  icons: {
    icon: [
      // The tab icon is the G. on its own dark rounded tile, so it reads on light and dark tabs alike.
      { url: "/logo/favicon-16.png", sizes: "16x16", type: "image/png" },
      { url: "/logo/favicon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/logo/favicon-48.png", sizes: "48x48", type: "image/png" },
    ],
    apple: [{ url: "/logo/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning className={`${manrope.variable} ${spaceGrotesk.variable} ${jetbrainsMono.variable}`}>
      <head>
        {/* Before the first paint: if this tab was on Stage, hide the normal pages so a refresh doesn't flash them; skip the splash after its first showing. */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              'try{var d=document.documentElement;if(sessionStorage.getItem("gruv-stage")==="1")d.setAttribute("data-stage-restore","");if(sessionStorage.getItem("gruv-splash")==="1")d.setAttribute("data-splash-seen","")}catch(e){}',
          }}
        />
      </head>
      <body className="antialiased">
        <Splash />
        <NextAuthProvider>
          <MetronomeController />
          <AppShell>{children}</AppShell>
          <InstallPrompt />
          <Toaster />
        </NextAuthProvider>
      </body>
    </html>
  );
}
