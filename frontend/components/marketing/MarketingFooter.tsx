import Link from "next/link";
import { BRAND_NAME } from "@/lib/brand";

export function MarketingFooter() {
  return (
    <footer className="border-t border-zinc-800 bg-zinc-950 py-12 text-zinc-500">
      <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-6 px-5 sm:flex-row sm:px-8">
        <div className="flex items-center gap-2">
          <img src="/images/pana-space-icon.svg" alt="" className="h-6 w-6 opacity-80" />
          <span className="text-sm font-medium text-zinc-400">{BRAND_NAME}</span>
        </div>
        <nav className="flex flex-wrap items-center justify-center gap-6 text-sm">
          <a href="#features" className="transition-colors hover:text-zinc-300">
            Features
          </a>
          <Link href="/login" className="transition-colors hover:text-zinc-300">
            Log in
          </Link>
        </nav>
        <p className="text-xs text-zinc-600">
          © {new Date().getFullYear()} {BRAND_NAME}. All rights reserved.
        </p>
      </div>
    </footer>
  );
}
