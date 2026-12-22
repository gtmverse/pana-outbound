import { forwardRef, useState } from "react";
import Link from "next/link";
import { Eye, EyeOff } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { AgentConsoleScene, BrandBackdrop } from "@/components/brand/agent-console-mock";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export const authInputClass =
  "h-11 w-full rounded-lg border border-[#dcdfda] bg-[#fff] px-3.5 text-[14px] text-[#111] shadow-[0_1px_2px_rgba(16,24,16,0.04)] transition-colors placeholder:text-[#a0a39d] hover:border-[#c5c9c2] focus-visible:border-[#2f6b35] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#2f6b35]/10 focus-visible:ring-offset-0 md:text-[14px]";

export const authPrimaryButtonClass =
  "flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-[#3f8f43] to-[#1d4a27] text-[14px] font-semibold text-white shadow-[0_8px_20px_-8px_rgba(29,74,39,0.6),inset_0_1px_0_rgba(255,255,255,0.12)] transition-all hover:from-[#378039] hover:to-[#183f21] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60";

export const authLinkClass =
  "font-semibold text-[#111] underline decoration-[#111]/30 underline-offset-[3px] transition-colors hover:decoration-[#111]";

const PANEL_COPY = {
  signup: {
    title: "Type your website.",
    accent: "That's it.",
    body: "Five agents learn what you sell, find who buys it, write to each person and handle the replies.",
  },
  signin: {
    title: "A personal email",
    accent: "for every prospect.",
    body: "Researched, written and sent from your own mailboxes, on autopilot.",
  },
};

export function AuthShell({ children, side = "signin" }) {
  return (
    // card-light-scope restores light theme tokens when <html> has .dark, so
    // the global `.dark input { color: foreground }` rule doesn't paint
    // near-white text into these always-white inputs.
    <div className="card-light-scope flex min-h-screen bg-[#f6f7f5] text-[#111] [color-scheme:light]">
      <AuthPanel side={side} />
      <div className="flex w-full flex-col px-6 py-6 sm:px-10 lg:w-[46%] lg:shrink-0 lg:px-16 lg:py-10">
        <Link href="/" className="inline-flex w-fit items-center lg:hidden">
          <BrandLogo onLight size="sm" />
        </Link>
        <div className="flex flex-1 items-center justify-center py-10">
          <div className="w-full max-w-[400px] duration-500 ease-out animate-in fade-in slide-in-from-bottom-2 motion-reduce:animate-none">
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}

export function AuthHeader({ title, subtitle, badge }) {
  return (
    <div className="mb-6 space-y-2">
      {badge ? <div className="mb-4">{badge}</div> : null}
      <h1 className="text-[30px] font-semibold leading-[1.15] tracking-[-0.03em] text-[#111]">
        {title}
      </h1>
      {subtitle ? (
        <p className="text-[14px] leading-relaxed text-[#6b6e68]">{subtitle}</p>
      ) : null}
    </div>
  );
}

export function AuthCreditsBadge({ credits }) {
  return (
    <span className="inline-flex items-center gap-2 rounded-full border border-[#e3e6e0] bg-[#fff] py-1 pl-1 pr-3 text-[12px] font-medium text-[#3a3d37] shadow-[0_1px_2px_rgba(16,24,16,0.04)]">
      <span className="rounded-full bg-[#c8f04a] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#1d3a12]">
        {credits}
      </span>
      free credits to start
    </span>
  );
}

export function GoogleButton({ children, ...props }) {
  return (
    <button
      type="button"
      className="flex h-11 w-full items-center justify-center gap-2.5 rounded-lg border border-[#dcdfda] bg-[#fff] text-[14px] font-medium text-[#111] shadow-[0_1px_2px_rgba(16,24,16,0.04)] transition-all hover:border-[#c5c9c2] hover:bg-[#fafbf9] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
      {...props}
    >
      <svg className="h-[18px] w-[18px]" viewBox="0 0 24 24" aria-hidden="true">
        <path
          fill="#4285F4"
          d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
        />
        <path
          fill="#34A853"
          d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
        />
        <path
          fill="#FBBC05"
          d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
        />
        <path
          fill="#EA4335"
          d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
        />
      </svg>
      {children}
    </button>
  );
}

export function AuthDivider({ label = "or" }) {
  return (
    <div className="my-5 flex items-center gap-3">
      <div className="h-px flex-1 bg-[#e3e6e0]" />
      <span className="text-[12px] text-[#8a8d86]">{label}</span>
      <div className="h-px flex-1 bg-[#e3e6e0]" />
    </div>
  );
}

export const PasswordInput = forwardRef(function PasswordInput(
  { className, ...props },
  ref,
) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative w-full">
      <Input
        ref={ref}
        type={visible ? "text" : "password"}
        className={cn(authInputClass, "pr-11", className)}
        {...props}
      />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-[#8a8d86] transition-colors hover:bg-[#f1f3ef] hover:text-[#111]"
        aria-label={visible ? "Hide password" : "Show password"}
      >
        {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  );
});

export function AuthField({ label, htmlFor, hint, children }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={htmlFor} className="text-[13px] font-medium text-[#111]">
        {label}
      </label>
      {children}
      {hint ? <p className="text-[12px] text-[#8a8d86]">{hint}</p> : null}
    </div>
  );
}

export function AuthFooterLinks({ links }) {
  return (
    <p className="mt-5 flex items-center justify-center gap-1.5 text-[12px] text-[#8a8d86]">
      {links.map(([label, href], i) => (
        <span key={href} className="inline-flex items-center gap-1.5">
          {i > 0 ? <span aria-hidden="true">·</span> : null}
          <Link
            href={href}
            className="underline decoration-[#8a8d86]/40 underline-offset-[3px] transition-colors hover:text-[#111] hover:decoration-[#111]"
          >
            {label}
          </Link>
        </span>
      ))}
    </p>
  );
}

export function AuthError({ children }) {
  if (!children) return null;
  return (
    <div className="rounded-lg border border-red-100 bg-red-50 px-3.5 py-2.5 text-[13px] font-medium text-red-700">
      {children}
    </div>
  );
}

export function AuthLegal({ termsHref, privacyHref, termsLabel = "Terms of Service" }) {
  const linkClass =
    "text-[#3a3d37] underline decoration-[#3a3d37]/30 underline-offset-2 transition-colors hover:text-[#111] hover:decoration-[#111]";
  return (
    <p className="mt-5 text-center text-[12px] leading-relaxed text-[#8a8d86]">
      By creating an account, you agree to the{" "}
      <Link href={termsHref} className={linkClass}>
        {termsLabel}
      </Link>{" "}
      and{" "}
      <Link href={privacyHref} className={linkClass}>
        Privacy Policy
      </Link>
      .
    </p>
  );
}

/* ---------- Left panel ---------- */

function AuthPanel({ side }) {
  const copy = PANEL_COPY[side] || PANEL_COPY.signin;
  return (
    <aside className="relative hidden flex-1 p-4 lg:flex">
      <div className="relative flex w-full flex-col overflow-hidden rounded-[24px] bg-[#0b1f12] px-10 pb-10 pt-9 text-white">
        <BrandBackdrop />

        <Link href="/" className="relative z-10 inline-flex w-fit items-center">
          <BrandLogo inverted size="sm" />
        </Link>

        <div className="relative flex flex-1 items-center justify-center py-8" aria-hidden="true">
          <AgentConsoleScene />
        </div>

        <div className="relative">
          <h2 className="text-[34px] font-semibold leading-[1.1] tracking-[-0.03em] xl:text-[40px]">
            {copy.title}
            <br />
            <span className="text-[#c8f04a]">{copy.accent}</span>
          </h2>
          <p className="mt-3 max-w-[440px] text-[14px] leading-relaxed text-white/75">{copy.body}</p>
        </div>
      </div>
    </aside>
  );
}

