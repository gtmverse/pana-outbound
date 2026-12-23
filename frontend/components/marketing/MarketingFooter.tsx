import Link from "next/link";
import { BrandLogo } from "@/components/brand-logo";
import { BRAND_NAME } from "@/lib/brand";

export function MarketingFooter() {
  return (
    <footer className="py-10 text-[#6b6e68]">
      <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-6 px-5 sm:flex-row sm:px-8">
        <BrandLogo onLight size="sm" />
        <nav className="flex flex-wrap items-center justify-center gap-6 text-[14px]">
          <a href="#how-it-works" className="transition-colors hover:text-[#111]">
            How it works
          </a>
          <a href="#features" className="transition-colors hover:text-[#111]">
            Features
          </a>
          <Link href="/login" className="transition-colors hover:text-[#111]">
            Log in
          </Link>
        </nav>
        <p className="text-[12px] text-[#a0a39d]">
          © {new Date().getFullYear()} {BRAND_NAME}. All rights reserved.
        </p>
      </div>
    </footer>
  );
}
