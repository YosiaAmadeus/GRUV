"use client";

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";

export type AuthStatus = "loading" | "authenticated" | "unauthenticated" | "stalled";

/**
 * next-auth's "loading" has no timeout: if /api/auth/session hangs (bad Wi-Fi, a stale service worker),
 * spinners would spin forever. After a few seconds this reports "stalled" so the UI can offer a way out.
 */
export function useAuthStatus(): { session: ReturnType<typeof useSession>["data"]; status: AuthStatus } {
  const { data, status } = useSession();
  const [stalled, setStalled] = useState(false);

  useEffect(() => {
    if (status !== "loading") return;
    const timer = setTimeout(() => setStalled(true), 6000);
    return () => clearTimeout(timer);
  }, [status]);

  return { session: data, status: status === "loading" && stalled ? "stalled" : status };
}
