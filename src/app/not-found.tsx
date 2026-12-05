import Link from "next/link";
import { buttonClass } from "@/components/ui/Button";

export default function NotFound() {
  return (
    <div className="grid min-h-[70dvh] place-items-center px-4 text-center">
      <div>
        <h1 className="font-mono text-7xl font-bold">404</h1>
        <h2 className="mt-4 text-xl font-semibold">Off the grid</h2>
        <p className="mt-2 text-sm text-muted-foreground">This page doesn&apos;t exist.</p>
        <Link href="/" className={buttonClass("default", "lg", "mt-6")}>
          Back to Play
        </Link>
      </div>
    </div>
  );
}
