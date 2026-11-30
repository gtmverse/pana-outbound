import Head from "next/head";
import Link from "next/link";
import { Link2Off } from "lucide-react";

export async function getServerSideProps(context) {
  return {
    props: {
      reason: context.query.reason || null,
    },
  };
}

export default function LinkUnavailable({ reason }) {
  let message = "This link is no longer available.";
  if (reason === "not_found") {
    message = "This event could not be found or has been removed.";
  } else if (reason === "missing") {
    message = "The organizer has not provided this link yet.";
  } else if (reason === "invalid") {
    message = "This link appears to be invalid.";
  }

  return (
    <>
      <Head>
        <title>Link Unavailable · Pana Outbound</title>
        <meta name="robots" content="noindex, nofollow" />
      </Head>
      <div className="relative min-h-screen overflow-hidden bg-[#fafafa]">
        {/* Background gradient dots/grid copied from existing 404 styling to match branding */}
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
              src="/images/pana-space.svg"
              alt="Pana Outbound"
              className="h-8 w-auto object-contain sm:h-9"
            />
          </Link>

          <div className="w-full max-w-lg text-center">
            <div className="mb-4 flex justify-center">
              <span className="inline-flex items-center gap-2 rounded-full border border-orange-200/80 bg-orange-50/90 px-3 py-1.5 text-sm font-medium text-orange-800 shadow-sm">
                <Link2Off className="h-4 w-4" aria-hidden />
                Link Unavailable
              </span>
            </div>
            
            <h1 className="mt-6 text-2xl font-bold tracking-tight text-[#1a1a1a] sm:text-3xl">
              {message}
            </h1>
            <p className="mt-4 text-base leading-relaxed text-[#4a4a4a] sm:text-lg">
              If you believe this is an error, please contact the event organizer directly. 
              <br className="hidden sm:block" />
              You can now safely close this window and return to WhatsApp.
            </p>
          </div>
        </div>
      </div>
    </>
  );
}
