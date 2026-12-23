import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";

export function MarketingNav() {
  return (
    <header className="sticky top-0 z-50 border-b border-black/[0.05] bg-[#f6f7f5]/80 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5 sm:px-8">
        <Link href="/" className="flex items-center" aria-label="Home">
          <BrandLogo onLight size="sm" />
        </Link>
        <nav className="hidden items-center gap-8 text-[14px] text-[#5b5f58] md:flex">
          <a href="#how-it-works" className="transition-colors hover:text-[#111]">
            How it works
          </a>
          <a href="#features" className="transition-colors hover:text-[#111]">
            Features
          </a>
        </nav>
        <div className="flex items-center gap-2">
          <Link
            href="/login"
            className="hidden h-9 items-center rounded-full px-4 text-[14px] font-medium text-[#111] transition-colors hover:bg-black/[0.04] sm:inline-flex"
          >
            Log in
          </Link>
          <Link
            href="/signup"
            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-gradient-to-r from-[#3f8f43] to-[#1d4a27] px-4 text-[14px] font-semibold text-white shadow-[0_6px_16px_-8px_rgba(29,74,39,0.7)] transition-all hover:from-[#378039] hover:to-[#183f21]"
          >
            Get started <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>
    </header>
  );
}
