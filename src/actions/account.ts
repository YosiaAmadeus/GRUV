"use server";

import { getServerSession } from "next-auth";
import { authOptions, isAllowedEmail } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import type { ActionResult } from "@/lib/types";

/** When the signed-in user's account was created (ISO text), for the "Member since" line in Settings. */
export async function getMyAccount(): Promise<ActionResult<{ createdAt: string }>> {
  try {
    const session = await getServerSession(authOptions);
    const email = session?.user?.email;
    if (!email || !(await isAllowedEmail(email))) return { ok: false, error: "Please sign in first." };
    const user = await prisma.user.findUnique({ where: { email }, select: { createdAt: true } });
    if (!user) return { ok: false, error: "Account not found." };
    return { ok: true, data: { createdAt: user.createdAt.toISOString() } };
  } catch (error) {
    console.error("[account action]", error);
    return { ok: false, error: "Couldn't load your account." };
  }
}
