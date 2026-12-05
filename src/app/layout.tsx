import type { Metadata, Viewport } from "next";
import { JetBrains_Mono, Manrope, Space_Grotesk } from "next/font/google";
import "./globals.css";
import NextAuthProvider from "../components/providers/NextAuthProvider";
import { AppShell } from "@/components/app/AppShell";
import { InstallPrompt } from "@/components/app/InstallPrompt";
import { MetronomeController } from "@/components/app/MetronomeController";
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
  title: { default: "GRUV — Stage-Ready Sequencer", template: "%s — GRUV" },
  description: "Stage-ready sequencer for drummers",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "GRUV", statusBarStyle: "black-translucent" },
  icons: {
    icon: [
      { url: "/logo/favicon-16.png", sizes: "16x16", type: "image/png" },
      { url: "/logo/favicon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/logo/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: [{ url: "/logo/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${manrope.variable} ${spaceGrotesk.variable} ${jetbrainsMono.variable}`}>
      <body className="antialiased">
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
