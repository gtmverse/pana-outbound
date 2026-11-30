import Link from "next/link";
import { Button } from "@/components/ui/button";

export function MarketingNav() {
  return (
    <header className="sticky top-0 z-50 border-b border-white/10 bg-zinc-950/80 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5 sm:px-8">
        <Link href="/" className="flex items-center gap-2.5">
          <img src="/images/pana-space-icon.svg" alt="" className="h-8 w-8" />
          <span className="text-sm font-semibold tracking-tight text-white">Pana Space</span>
        </Link>
        <nav className="hidden items-center gap-8 text-sm text-zinc-400 md:flex">
          <a href="#features" className="transition-colors hover:text-white">
            Features
          </a>
          <a href="#how-it-works" className="transition-colors hover:text-white">
            How it works
          </a>
          <a href="#testimonials" className="transition-colors hover:text-white">
            Testimonials
          </a>
        </nav>
        <div className="flex items-center gap-3">
          <Link
            href="/login"
            className="hidden text-sm font-medium text-zinc-300 transition-colors hover:text-white sm:inline"
          >
            Log in
          </Link>
          <Link href="/login">
            <Button size="sm" className="rounded-lg bg-white text-zinc-900 hover:bg-zinc-100">
              Get started
            </Button>
          </Link>
        </div>
      </div>
    </header>
  );
}
