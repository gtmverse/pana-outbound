import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import { ArrowLeft, Home, SearchX } from "lucide-react";
import { cn } from "@/lib/utils";

export default function Custom404() {
  const router = useRouter();

  return (
    <>
      <Head>
        <title>Page not found · Pana Olai</title>
        <meta name="robots" content="noindex, nofollow" />
      </Head>
      <div className="relative min-h-screen overflow-hidden bg-[#fafafa]">
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.35]"
          style={{
            backgroundImage: `
              radial-gradient(circle at 20% 30%, rgba(234, 88, 12, 0.12) 0%, transparent 45%),
              radial-gradient(circle at 80% 70%, rgba(59, 130, 246, 0.08) 0%, transparent 40%),
              linear-gradient(180deg, #fafafa 0%, #f4f4f5 100%)
            `,
          }}
        />
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.4]"
          style={{
            backgroundImage: `url("data:image/svg+xml,%3Csvg width='60' height='60' viewBox='0 0 60 60' xmlns='http://www.w3.org/2000/svg'%3E%3Cg fill='none' fill-rule='evenodd'%3E%3Cg fill='%239ca3af' fill-opacity='0.18'%3E%3Cpath d='M36 34v-4h-2v4h-4v2h4v4h2v-4h4v-2h-4zm0-30V0h-2v4h-4v2h4v4h2V6h4V4h-4zM6 34v-4H4v4H0v2h4v4h2v-4h4v-2H6zM6 4V0H4v4H0v2h4v4h2V6h4V4H6z'/%3E%3C/g%3E%3C/g%3E%3C/svg%3E")`,
          }}
        />

        <div className="relative z-10 flex min-h-screen flex-col items-center justify-center px-6 py-16">
          <Link
            href="/"
            className="mb-10 flex items-center justify-center opacity-90 transition-opacity hover:opacity-100"
          >
            <img
              src="/images/pana-olai-black.svg"
              alt="Pana Olai"
              className="h-8 w-auto object-contain sm:h-9"
            />
          </Link>

          <div className="w-full max-w-lg text-center">
            <div className="mb-2 flex justify-center">
              <span className="inline-flex items-center gap-2 rounded-full border border-orange-200/80 bg-orange-50/90 px-3 py-1 text-xs font-medium text-orange-800 shadow-sm">
                <SearchX className="h-3.5 w-3.5" aria-hidden />
                Not found
              </span>
            </div>
            <p
              className="select-none bg-gradient-to-br from-[#1a1a1a] via-[#374151] to-orange-600 bg-clip-text text-[5.5rem] font-bold leading-none tracking-tighter text-transparent tabular-nums sm:text-[6.5rem]"
              aria-hidden
            >
              404
            </p>
            <div className="-mt-2 mb-8 h-1 w-16 rounded-full bg-gradient-to-r from-orange-500 to-amber-400 mx-auto" />
            <h1 className="text-xl font-semibold tracking-tight text-[#1a1a1a] sm:text-2xl">
              This page doesn&apos;t exist
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-[#4a4a4a] sm:text-[15px]">
              The link may be broken, or the page may have been moved. Check the
              URL or return to your workspace.
            </p>

            <div
              className="mx-auto mt-10 grid w-full max-w-md grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4"
              role="group"
              aria-label="Navigation"
            >
              <Link
                href="/"
                className={cn(
                  "inline-flex h-11 w-full min-h-[44px] items-center justify-center gap-2 rounded-lg px-4",
                  "bg-orange-600 text-sm font-semibold text-white shadow-sm",
                  "transition-colors hover:bg-primary/90",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-[#fafafa]",
                  "[&_svg]:size-4 [&_svg]:shrink-0",
                )}
              >
                <Home className="size-4" aria-hidden />
                <span className="leading-none">Go to home</span>
              </Link>
              <button
                type="button"
                onClick={() => router.back()}
                className={cn(
                  "inline-flex h-11 w-full min-h-[44px] items-center justify-center gap-2 rounded-lg px-4",
                  "border-2 border-gray-300 bg-white text-sm font-semibold text-[#1a1a1a] shadow-sm",
                  "transition-colors hover:border-gray-400 hover:bg-gray-50",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#fafafa]",
                  "[&_svg]:size-4 [&_svg]:shrink-0",
                )}
              >
                <ArrowLeft className="size-4" aria-hidden />
                <span className="leading-none">Go back</span>
              </button>
            </div>

            <p className="mt-12 text-xs text-[#9ca3af]">
              Need help?{" "}
              <Link
                href="/login"
                className="font-medium text-primary underline-offset-4 hover:underline"
              >
                Sign in
              </Link>
            </p>
          </div>
        </div>
      </div>
    </>
  );
}
