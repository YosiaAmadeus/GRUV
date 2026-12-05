"use client";

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import type { Session } from "next-auth";

export type AuthStatus = "loading" | "authenticated" | "unauthenticated" | "stalled";

const HINT_KEY = "gruv-session-hint";

function readHint(): Session | null {
  try {
    const raw = localStorage.getItem(HINT_KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}
function writeHint(session: Session | null) {
  try {
    if (session) localStorage.setItem(HINT_KEY, JSON.stringify({ user: session.user, expires: session.expires }));
    else localStorage.removeItem(HINT_KEY);
  } catch {
    // storage blocked: offline sign-in memory just isn't kept
  }
}

type ProbeAnswer = "signed-in" | "signed-out" | "unreachable";

let lastProbe: { at: number; result: Promise<ProbeAnswer> } | null = null;

/** Asks the server whether you are signed in. Components share one answer for a few seconds instead of each asking. */
function probeServer(): Promise<ProbeAnswer> {
  if (lastProbe && Date.now() - lastProbe.at < 3000) return lastProbe.result;
  const result = fetch("/api/auth/session", { cache: "no-store" })
    .then(async (res): Promise<ProbeAnswer> => {
      if (!res.ok) return "unreachable";
      const body = (await res.json()) as { user?: unknown } | null;
      return body && body.user ? "signed-in" : "signed-out";
    })
    .catch((): ProbeAnswer => "unreachable");
  lastProbe = { at: Date.now(), result };
  return result;
}

/**
 * next-auth's "loading" has no timeout: if /api/auth/session hangs (bad Wi-Fi, a stale service worker),
 * spinners would spin forever. After a few seconds this reports "stalled" so the UI can offer a way out.
 *
 * It also keeps the app usable with no network: next-auth reports "unauthenticated" whenever the session check
 * can't reach the server, which would hide your saved setlists. We remember who was signed in on this device and,
 * only when the server can't be reached at all, keep showing that person. The server still checks every action,
 * and a real answer from the server (signed out) always wins and forgets the memory.
 */
export function useAuthStatus(): { session: ReturnType<typeof useSession>["data"]; status: AuthStatus } {
  const { data, status, update } = useSession();
  const [stalled, setStalled] = useState(false);
  // null = not asked yet, true = the server could not be reached, false = the server answered
  const [serverUnreachable, setServerUnreachable] = useState<boolean | null>(null);
  // Only looked at while next-auth says "unauthenticated", which never happens on the very first render (it starts as "loading").
  const hint = status === "unauthenticated" ? readHint() : null;

  useEffect(() => {
    if (status !== "loading") return;
    const timer = setTimeout(() => setStalled(true), 6000);
    return () => clearTimeout(timer);
  }, [status]);

  // Remember a confirmed sign-in.
  useEffect(() => {
    if (status === "authenticated" && data) writeHint(data);
  }, [status, data]);

  // next-auth says "unauthenticated": ask the server ourselves, to tell "signed out" from "can't reach the server".
  useEffect(() => {
    if (status !== "unauthenticated") return;
    let cancelled = false;
    void probeServer().then((answer) => {
      if (cancelled) return;
      if (answer === "unreachable") return setServerUnreachable(true);
      if (answer === "signed-in") return void update(); // next-auth was behind: let it pick up the real session
      writeHint(null); // the server answered and said: not signed in
      setServerUnreachable(false);
    });
    return () => {
      cancelled = true;
    };
  }, [status, update]);

  // When the connection comes back, ask the server again so the real session replaces the remembered one.
  useEffect(() => {
    const onOnline = () => {
      setServerUnreachable(null);
      void update();
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [update]);

  if (status === "unauthenticated" && hint) {
    // Someone was signed in here before: wait for the server's answer before treating this as a sign-out.
    if (serverUnreachable === null) return { session: null, status: "loading" };
    if (serverUnreachable) return { session: hint, status: "authenticated" };
  }
  return { session: data, status: status === "loading" && stalled ? "stalled" : status };
}
