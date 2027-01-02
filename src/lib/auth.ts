import { NextAuthOptions } from "next-auth";
import GoogleProvider from "next-auth/providers/google";
import { PrismaAdapter } from "@auth/prisma-adapter";
import { prisma } from "./prisma";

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
    // Anyone with a Google account can sign up (the first sign-in makes the account). The account is found by its email,
    // so one without an email address is turned away. (Until 2027-01 sign-in was limited to the AllowedEmail table.)
    async signIn({ user }) {
      return !!user.email;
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