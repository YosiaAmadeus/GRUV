"use client";

import Link from "next/link";
import { LogIn } from "lucide-react";
import { signIn } from "next-auth/react";
import { Button, type ButtonSize } from "@/components/ui/Button";

const link = "font-semibold text-foreground underline underline-offset-2 hover:text-primary";

/**
 * One button for signing up and signing in: both go through Google, where a first sign-in makes the account. Going on
 * agrees to the terms and the privacy policy.
 */
export function SignInButton({ size = "default" }: { size?: ButtonSize }) {
  return (
    <div className="flex flex-col items-start gap-2">
      <Button size={size} onClick={() => signIn("google")}>
        <LogIn /> Continue with Google
      </Button>
      <p className="text-xs text-muted-foreground">
        New here or coming back, it&apos;s the same button: your account is made the first time. By continuing you agree to the{" "}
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
