import { forwardRef, useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  CalendarCheck,
  CalendarDays,
  Check,
  Compass,
  Eye,
  EyeOff,
  ScanLine,
  Send,
  Sparkles,
  Users,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export const authInputClass =
  "h-12 w-full rounded-xl border border-[#d4d4d1] bg-[#fff] px-4 text-[15px] text-[#111] transition-colors placeholder:text-[#9a9a96] hover:border-[#bdbdb9] focus-visible:border-[#111] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-black/5 focus-visible:ring-offset-0 md:text-[15px]";

export const authPrimaryButtonClass =
  "flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#f6d243] text-[16px] font-semibold text-[#111] transition-all hover:bg-[#f2c825] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60";

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

const AUTH_TAB_STORAGE_KEY = "auth:lastTab";

export function AuthShell({ children, side }) {
  return (
    <div className="flex min-h-screen bg-[#fff] text-[#111] [color-scheme:light]">
      <AuthCarousel />
      <div className="flex w-full flex-col px-6 py-6 sm:px-10 lg:w-[48%] lg:shrink-0 lg:px-16 lg:py-10">
        <Link href="/" className="inline-flex w-fit items-center lg:hidden">
          <img
            src="/images/pana-space.svg"
            alt="pana.space Logo"
            className="h-7 w-auto"
          />
        </Link>
        <div className="flex flex-1 items-center justify-center py-10">
          <div
            className={cn(
              "w-full max-w-[460px] rounded-[28px] border border-[#ededeb] bg-[#fff] px-6 py-8 duration-500 sm:px-9 sm:py-10 ease-out animate-in fade-in motion-reduce:animate-none",
              side === "signup"
                ? "slide-in-from-right-6"
                : side === "signin"
                  ? "slide-in-from-left-6"
                  : "slide-in-from-bottom-2",
            )}
          >
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}

export function AuthHeader({ title, subtitle }) {
  return (
    <div className="mb-7 space-y-2.5">
      <h1 className="text-[36px] font-semibold leading-[1.1] tracking-[-0.03em] text-[#111]">
        {title}
      </h1>
      {subtitle ? (
        <p className="text-[15px] leading-relaxed text-[#6b6b67]">{subtitle}</p>
      ) : null}
    </div>
  );
}

export function AuthTabs({ active, signinHref = "/login", signupHref = "/signup" }) {
  // Each tab is its own page, so the pill would just appear in place. Start it
  // where the previous page left it and slide across before first paint.
  const [indicator, setIndicator] = useState(active);
  const [animate, setAnimate] = useState(false);
  // Read once per mount: Strict Mode re-runs effects, and a second read would
  // see the value we just wrote and leave the pill on the old tab.
  const previousRef = useRef(undefined);

  useIsomorphicLayoutEffect(() => {
    if (previousRef.current === undefined) {
      previousRef.current = null;
      try {
        previousRef.current = sessionStorage.getItem(AUTH_TAB_STORAGE_KEY);
        sessionStorage.setItem(AUTH_TAB_STORAGE_KEY, active);
      } catch {
        // storage unavailable — skip the slide
      }
    }
    const previous = previousRef.current;
    if (!previous || previous === active) {
      setIndicator(active);
      return undefined;
    }
    setAnimate(false);
    setIndicator(previous);
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => {
        setAnimate(true);
        setIndicator(active);
      });
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, [active]);

  const handleTabClick = (key) => {
    if (key === active) return;
    // The pill moves now; tell the next page it's already there.
    try {
      sessionStorage.setItem(AUTH_TAB_STORAGE_KEY, key);
    } catch {
      // ignore
    }
    setAnimate(true);
    setIndicator(key);
  };

  const tab = (key, href, label) => (
    <Link
      href={href}
      onClick={() => handleTabClick(key)}
      aria-current={active === key ? "page" : undefined}
      className={cn(
        "relative z-10 flex h-9 flex-1 items-center justify-center rounded-lg text-sm font-medium transition-colors duration-300",
        indicator === key ? "text-[#111]" : "text-[#77776f] hover:text-[#111]",
      )}
    >
      {label}
    </Link>
  );
  return (
    <nav className="relative mb-10 flex w-full gap-1 rounded-xl bg-[#f4f4f2] p-1">
      <span
        aria-hidden="true"
        className={cn(
          "absolute bottom-1 left-1 top-1 w-[calc(50%-6px)] rounded-lg bg-[#fff] shadow-[0_1px_3px_rgba(0,0,0,0.08),0_0_0_1px_rgba(0,0,0,0.04)] motion-reduce:transition-none",
          animate && "transition-transform duration-[400ms] ease-[cubic-bezier(0.22,1,0.36,1)]",
        )}
        style={{
          transform:
            indicator === "signup" ? "translateX(calc(100% + 4px))" : "translateX(0)",
        }}
      />
      {tab("signin", signinHref, "Sign in")}
      {tab("signup", signupHref, "Sign up")}
    </nav>
  );
}

export function GoogleButton({ children, ...props }) {
  return (
    <button
      type="button"
      className="flex h-12 w-full items-center justify-center gap-3 rounded-xl border border-[#ededeb] bg-[#fafafa] text-[15px] font-medium text-[#111] transition-all hover:border-[#dcdcd9] hover:bg-[#f4f4f2] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
      {...props}
    >
      <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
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
    <div className="my-6 flex items-center gap-4">
      <div className="h-px flex-1 bg-[#ececea]" />
      <span className="text-[13px] text-[#77776f]">
        {label}
      </span>
      <div className="h-px flex-1 bg-[#ececea]" />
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
        className={cn(authInputClass, "pr-12", className)}
        {...props}
      />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-[#9a9a96] transition-colors hover:bg-[#f4f4f2] hover:text-[#111]"
        aria-label={visible ? "Hide password" : "Show password"}
      >
        {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  );
});

export function AuthField({ label, htmlFor, action, children }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <label htmlFor={htmlFor} className="text-[14px] font-medium text-[#111]">
          {label}
        </label>
        {action}
      </div>
      {children}
    </div>
  );
}

export function AuthFooterLinks({ links }) {
  return (
    <p className="mt-7 flex justify-center gap-6 text-[13px]">
      {links.map(([label, href]) => (
        <Link
          key={href}
          href={href}
          className="text-[#9a9a96] underline decoration-[#d6d6d3] underline-offset-4 transition-colors hover:text-[#111] hover:decoration-[#111]"
        >
          {label}
        </Link>
      ))}
    </p>
  );
}

export function AuthError({ children }) {
  if (!children) return null;
  return (
    <div className="rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
      {children}
    </div>
  );
}

export function AuthLegal({ termsHref, privacyHref, termsLabel = "Terms of Service" }) {
  const linkClass =
    "text-[#55554f] underline decoration-[#d6d6d3] underline-offset-2 transition-colors hover:text-[#111] hover:decoration-[#111]";
  return (
    <p className="mt-8 text-center text-xs leading-relaxed text-[#9a9a96]">
      By continuing, you agree to Pana Outbound{" "}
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

// Catmull-Rom → cubic Bézier, clamped so curves never dip below the baseline.
function smoothPath(values, width, height, max) {
  const pts = values.map((v, i) => [
    (i / (values.length - 1)) * width,
    height - (v / max) * height,
  ]);
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] || p2;
    const c1y = Math.min(height, p1[1] + (p2[1] - p0[1]) / 6);
    const c2y = Math.min(height, p2[1] - (p3[1] - p1[1]) / 6);
    d += ` C${p1[0] + (p2[0] - p0[0]) / 6},${c1y} ${p2[0] - (p3[0] - p1[0]) / 6},${c2y} ${p2[0]},${p2[1]}`;
  }
  return d;
}


const PIPELINE_SERIES = [1.4, 2.2, 2.6, 2.5, 3.1, 4.4, 3.8, 3.5, 4.2, 5.1, 5.6];

function FloatChip({ icon: Icon, tone, children, className, delay = 0 }) {
  return (
    <div
      className={cn(
        "absolute flex items-center gap-2 whitespace-nowrap rounded-full bg-[#fff] py-1.5 pl-1.5 pr-3.5 text-[12px] font-medium text-[#1f1f1f] shadow-[0_6px_20px_-6px_rgba(0,0,0,0.14),0_0_0_1px_rgba(0,0,0,0.04)] motion-safe:animate-[authFloat_6s_ease-in-out_infinite]",
        className,
      )}
      style={{ animationDelay: `${delay}s` }}
    >
      <span className={cn("flex h-6 w-6 items-center justify-center rounded-full", tone)}>
        <Icon className="h-3.5 w-3.5" strokeWidth={2} />
      </span>
      {children}
    </div>
  );
}

const floatCard =
  "absolute rounded-2xl bg-[#fff] shadow-[0_24px_48px_-16px_rgba(0,0,0,0.16),0_0_0_1px_rgba(0,0,0,0.04)]";

function PipelineCard() {
  const w = 236;
  const h = 84;
  const line = smoothPath(PIPELINE_SERIES, w, h, 6.4);
  const mx = (5 / (PIPELINE_SERIES.length - 1)) * w;
  const my = h - (PIPELINE_SERIES[5] / 6.4) * h;
  return (
    <div className={cn(floatCard, "left-0 top-[64px] w-[280px] -rotate-[7deg] p-5")}>
      <p className="text-[12px] text-[#6b6b67]">Pipeline from events</p>
      <p className="mt-1 text-[24px] font-semibold tracking-[-0.02em]">$1.25M</p>
      <svg viewBox={`0 0 ${w} ${h}`} className="mt-2 h-[84px] w-full overflow-visible">
        <defs>
          <linearGradient id="authPipelineFill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#f5c518" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#f5c518" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={`${line} L${w},${h} L0,${h} Z`} fill="url(#authPipelineFill)" />
        <path d={line} fill="none" stroke="#f2bf0f" strokeWidth="2" />
        <line x1={mx} x2={mx} y1={my} y2={h - 4} stroke="#c99a00" strokeWidth="1.2" />
        <circle cx={mx} cy={my} r="3.5" fill="#c99a00" />
      </svg>
    </div>
  );
}

function RoiCard() {
  const r = 34;
  const c = 2 * Math.PI * r;
  return (
    <div className={cn(floatCard, "right-[18px] top-[150px] flex w-[168px] rotate-[8deg] flex-col items-center px-5 pb-5 pt-6")}>
      <svg viewBox="0 0 96 96" className="h-[100px] w-[100px] -rotate-90">
        <circle cx="48" cy="48" r={r} fill="none" stroke="#ede4ff" strokeWidth="22" />
        <circle
          cx="48"
          cy="48"
          r={r}
          fill="none"
          stroke="#a764f5"
          strokeWidth="22"
          strokeDasharray={`${c * 0.78} ${c}`}
        />
      </svg>
      <p className="mt-3 text-[22px] font-semibold tracking-[-0.02em]">312%</p>
      <p className="text-[12px] text-[#6b6b67]">Event ROI</p>
    </div>
  );
}

const DISCOVER_EVENTS = [
  ["SaaS Connect", "San Francisco · Mar 12", 94, "bg-orange-50 text-[#ff5400]"],
  ["RevOps Summit", "Austin · Apr 3", 88, "bg-blue-50 text-blue-600"],
  ["FinTech Week", "London · May 20", 76, "bg-emerald-50 text-emerald-600"],
];

function DiscoverCard() {
  return (
    <div className={cn(floatCard, "left-0 top-[52px] w-[284px] -rotate-[5deg] p-5")}>
      <p className="text-[12px] text-[#6b6b67]">Recommended events</p>
      <div className="mt-3 space-y-3">
        {DISCOVER_EVENTS.map(([name, meta, score, tone]) => (
          <div key={name} className="flex items-center gap-3">
            <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-xl", tone)}>
              <CalendarDays className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1 leading-tight">
              <p className="truncate text-[13px] font-medium">{name}</p>
              <p className="truncate text-[11px] text-[#8a8a85]">{meta}</p>
              <div className="mt-1.5 h-1 rounded-full bg-[#f1f1ef]">
                <div className="h-1 rounded-full bg-[#f2bf0f]" style={{ width: `${score}%` }} />
              </div>
            </div>
            <span className="text-[12px] font-semibold">{score}%</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function AudienceCard() {
  return (
    <div className={cn(floatCard, "-right-[12px] top-[178px] w-[172px] rotate-[7deg] p-5")}>
      <p className="text-[12px] text-[#6b6b67]">ICP attendees</p>
      <p className="mt-1 text-[24px] font-semibold tracking-[-0.02em]">2,480</p>
      <div className="mt-3 flex -space-x-2">
        {["bg-blue-100", "bg-violet-100", "bg-amber-100", "bg-emerald-100", "bg-rose-100"].map((tone) => (
          <span key={tone} className={cn("h-7 w-7 rounded-full ring-2 ring-white", tone)} />
        ))}
      </div>
      <p className="mt-3 text-[11px] font-medium text-emerald-600">+38% vs last year</p>
    </div>
  );
}

function NotesCard() {
  return (
    <div className={cn(floatCard, "left-0 top-[56px] w-[290px] -rotate-[6deg] p-5")}>
      <div className="flex items-center gap-2">
        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-violet-50 text-violet-600">
          <Sparkles className="h-3.5 w-3.5" />
        </span>
        <p className="text-[13px] font-medium">AI meeting notes</p>
      </div>
      <div className="mt-4 space-y-2">
        <div className="h-2 w-full rounded-full bg-[#f1f1ef]" />
        <div className="h-2 w-[86%] rounded-full bg-[#f1f1ef]" />
        <div className="h-2 w-[64%] rounded-full bg-[#f1f1ef]" />
      </div>
      <p className="mt-4 text-[11px] font-medium uppercase tracking-[0.06em] text-[#9a9a96]">
        Next steps
      </p>
      <div className="mt-2 space-y-2 text-[12px]">
        {["Send pricing deck", "Book technical demo"].map((item) => (
          <div key={item} className="flex items-center gap-2">
            <span className="flex h-4 w-4 items-center justify-center rounded bg-[#f2bf0f] text-white">
              <Check className="h-3 w-3" strokeWidth={3} />
            </span>
            {item}
          </div>
        ))}
      </div>
    </div>
  );
}

function CampaignCard() {
  return (
    <div className={cn(floatCard, "right-[14px] top-[176px] w-[180px] rotate-[7deg] p-5")}>
      <p className="text-[12px] text-[#6b6b67]">Follow-up campaign</p>
      <p className="mt-1 text-[24px] font-semibold tracking-[-0.02em]">68%</p>
      <p className="text-[11px] text-[#8a8a85]">open rate</p>
      <div className="mt-3 flex h-12 items-end gap-1.5">
        {[40, 55, 48, 72, 64, 90].map((v, i) => (
          <span
            key={i}
            className={cn("flex-1 rounded-sm", i === 5 ? "bg-[#f2bf0f]" : "bg-[#fbeeb4]")}
            style={{ height: `${v}%` }}
          />
        ))}
      </div>
    </div>
  );
}

const AUTH_SLIDES = [
  {
    title: "Capture. Sync. Follow up.",
    body: "Scan any badge, card or QR code and send enriched leads to your CRM in seconds.",
    art: (
      <>
        <PipelineCard />
        <RoiCard />
        <FloatChip icon={ScanLine} tone="bg-blue-50 text-blue-600" className="left-[150px] top-0" delay={0}>
          Badge scanned
        </FloatChip>
        <FloatChip icon={CalendarCheck} tone="bg-rose-50 text-rose-500" className="right-0 top-[86px]" delay={1.2}>
          Demo booked
        </FloatChip>
        <FloatChip icon={Check} tone="bg-emerald-100 text-emerald-600" className="left-[40px] top-[262px]" delay={2.4}>
          Synced to CRM
        </FloatChip>
      </>
    ),
  },
  {
    title: "Find events worth the trip.",
    body: "Discover conferences where your buyers will be, ranked by ICP fit and expected pipeline.",
    art: (
      <>
        <DiscoverCard />
        <AudienceCard />
        <FloatChip icon={Compass} tone="bg-orange-50 text-[#ff5400]" className="left-[170px] top-0" delay={0}>
          94% ICP match
        </FloatChip>
        <FloatChip icon={Users} tone="bg-violet-50 text-violet-600" className="left-[30px] top-[280px]" delay={1.6}>
          Team assigned
        </FloatChip>
      </>
    ),
  },
  {
    title: "Turn every meeting into revenue.",
    body: "AI notes, demo bookings and follow-up campaigns, so no conversation goes cold.",
    art: (
      <>
        <NotesCard />
        <CampaignCard />
        <FloatChip icon={Sparkles} tone="bg-violet-50 text-violet-600" className="left-[170px] top-0" delay={0}>
          Notes summarized
        </FloatChip>
        <FloatChip icon={Send} tone="bg-emerald-100 text-emerald-600" className="left-[44px] top-[288px]" delay={1.4}>
          Follow-up sent
        </FloatChip>
      </>
    ),
  },
];

const SLIDE_INTERVAL_MS = 5000;

function AuthCarousel() {
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused) return undefined;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return undefined;
    const id = setTimeout(() => setActive((i) => (i + 1) % AUTH_SLIDES.length), SLIDE_INTERVAL_MS);
    return () => clearTimeout(id);
  }, [active, paused]);

  return (
    <aside
      className="relative hidden flex-1 p-4 lg:flex"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <style jsx global>{`
        @keyframes authFloat {
          0%,
          100% {
            transform: translateY(0);
          }
          50% {
            transform: translateY(-6px);
          }
        }
      `}</style>
      <div className="relative flex w-full flex-col overflow-hidden rounded-[28px] bg-[#fffdf2] bg-[radial-gradient(120%_90%_at_100%_100%,#ffe78f_0%,#fff3c4_38%,rgba(255,251,234,0)_72%)] px-10 pb-10 pt-9">
        <Link href="/" className="relative z-10 inline-flex w-fit items-center">
          <img src="/images/pana-space.svg" alt="Pana Outbound" className="h-7 w-auto" />
        </Link>

        <div className="relative flex flex-1 items-center justify-center" aria-hidden="true">
          {AUTH_SLIDES.map((slide, i) => (
            <div
              key={slide.title}
              className={cn(
                "absolute h-[340px] w-[460px] scale-90 transition-all duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none xl:scale-100",
                i === active ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-4 opacity-0",
              )}
            >
              {slide.art}
            </div>
          ))}
        </div>

        <div className="relative grid text-center" aria-live="polite">
          {AUTH_SLIDES.map((slide, i) => (
            <div
              key={slide.title}
              className={cn(
                "[grid-area:1/1] transition-opacity duration-500 motion-reduce:transition-none",
                i === active ? "opacity-100" : "pointer-events-none opacity-0",
              )}
              aria-hidden={i !== active}
            >
              <h2 className="text-[34px] font-semibold leading-[1.15] tracking-[-0.03em] text-[#111] xl:text-[38px]">
                {slide.title}
              </h2>
              <p className="mx-auto mt-3 max-w-[440px] text-[15px] leading-relaxed text-[#6b6b67]">
                {slide.body}
              </p>
            </div>
          ))}
        </div>

        <div className="mt-8 flex justify-center gap-2">
          {AUTH_SLIDES.map((slide, i) => (
            <button
              key={slide.title}
              type="button"
              onClick={() => setActive(i)}
              aria-label={`Show slide ${i + 1}: ${slide.title}`}
              aria-current={i === active}
              className={cn(
                "h-1.5 rounded-full transition-all duration-500",
                i === active ? "w-7 bg-[#f5c518]" : "w-2 bg-[#fbe38a] hover:bg-[#f5d55a]",
              )}
            />
          ))}
        </div>
      </div>
    </aside>
  );
}
