"use client";

import Link from "next/link";
import { LogIn, UserPlus } from "lucide-react";
import { signIn } from "next-auth/react";
import { Button, type ButtonSize } from "@/components/ui/Button";

const link = "font-semibold text-foreground underline underline-offset-2 hover:text-primary";

/**
 * Sign up and Sign in. Both go through Google, where a first sign-in makes the account; they are told apart for
 * people who are new to GRUV. Signing up agrees to the terms and the privacy policy.
 */
export function SignInButtons({ size = "default" }: { size?: ButtonSize }) {
  return (
    <div className="flex flex-col items-start gap-2">
      <div className="flex flex-wrap gap-2">
        <Button size={size} onClick={() => signIn("google")}>
          <UserPlus /> Sign up
        </Button>
        <Button variant="surface" size={size} onClick={() => signIn("google")}>
          <LogIn /> Sign in
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        With your Google account. By signing up you agree to the{" "}
        <Link href="/terms" className={link}>
          Terms
        </Link>{" "}
        and the{" "}
        <Link href="/privacy" className={link}>
          Privacy Policy
        </Link>
        .
      </p>
    </div>
  );
}
