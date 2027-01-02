"use server";

import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import type { ActionResult } from "@/lib/types";

/** When the signed-in user's account was created (ISO text), for the "Member since" line in Settings. */
export async function getMyAccount(): Promise<ActionResult<{ createdAt: string }>> {
  try {
    const session = await getServerSession(authOptions);
    const email = session?.user?.email;
    if (!email) return { ok: false, error: "Please sign in first." };
    const user = await prisma.user.findUnique({ where: { email }, select: { createdAt: true } });
    if (!user) return { ok: false, error: "Account not found." };
    return { ok: true, data: { createdAt: user.createdAt.toISOString() } };
  } catch (error) {
    console.error("[account action]", error);
    return { ok: false, error: "Couldn't load your account." };
  }
}

/**
 * Delete the signed-in user's account for good: the user row, and with it (the database cascades) the Google sign-in
 * details, every setlist and song, and their charts, bar notes and practice data. Recordings on the device are the
 * page's to remove. Signing in again later makes a new, empty account.
 */
export async function deleteMyAccount(): Promise<ActionResult> {
  try {
    const session = await getServerSession(authOptions);
    const email = session?.user?.email;
    const id = session?.user?.id ?? (email ? (await prisma.user.findUnique({ where: { email }, select: { id: true } }))?.id : undefined);
    if (!id) return { ok: false, error: "Please sign in first." };
    await prisma.user.delete({ where: { id } });
    return { ok: true, data: null };
  } catch (error) {
    console.error("[account action]", error);
    return { ok: false, error: "Couldn't delete your account. Please try again." };
  }
}
