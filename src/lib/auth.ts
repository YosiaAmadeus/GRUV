import { NextAuthOptions } from "next-auth";
import GoogleProvider from "next-auth/providers/google";
import { PrismaAdapter } from "@auth/prisma-adapter";
import { prisma } from "./prisma";

/**
 * Invite-only list, kept in the AllowedEmail table. Checked at sign-in and again on every server action,
 * so removing a row takes effect immediately. If the database can't be reached, nobody is let in.
 */
export async function isAllowedEmail(email: string | null | undefined): Promise<boolean> {
  if (!email) return false;
  try {
    const row = await prisma.allowedEmail.findUnique({ where: { email: email.toLowerCase() }, select: { email: true } });
    return !!row;
  } catch {
    return false;
  }
}

export const authOptions: NextAuthOptions = {
  adapter: PrismaAdapter(prisma),
  providers: [
    GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID as string,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET as string,
      // Always show Google's account picker, so signing in after Sign out (or on a shared phone) asks which account.
      authorization: { params: { prompt: "select_account" } },
    }),
  ],
  session: {
    strategy: "jwt",
  },
  callbacks: {
    async signIn({ user }) {
      return await isAllowedEmail(user.email);
    },
    // Expose the database user id (JWT "sub") so server actions don't have to look users up by email.
    async session({ session, token }) {
      if (session.user && token.sub) session.user.id = token.sub;
      return session;
    },
  },
  pages: {
    signIn: "/",
  },
};