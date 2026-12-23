/**
 * Illustrative agent console used on the auth panel and the landing page.
 * Static sample data: it shows what the team does, not live numbers.
 */
import {
  Calendar,
  Compass,
  Globe,
  Mail,
  MessageSquare,
  MessageSquareText,
  PenLine,
  Search,
  Send,
  Target,
  TrendingUp,
} from "lucide-react";
import { cn } from "@/lib/utils";


const AGENTS = [
  {
    name: "Atlas",
    role: "Strategist",
    detail: "Heads of Sales · SaaS 50–500",
    value: "92% fit",
    valueClass: "text-[#c8f04a]",
    icon: Compass,
    tone: "bg-[#8b7cf6]",
  },
  {
    name: "Scout",
    role: "Researcher",
    detail: "Prospects found, verified emails",
    value: "1,240",
    valueClass: "text-white",
    icon: Search,
    tone: "bg-[#5b9cf5]",
  },
  {
    name: "Quill",
    role: "Copywriter",
    detail: "Written for Priya at Lumen",
    value: "Personalized",
    valueClass: "text-white/55 text-[10px]",
    icon: PenLine,
    tone: "bg-[#f0a742]",
  },
  {
    name: "Relay",
    role: "Outreach",
    detail: "Sent today from your mailboxes",
    value: "120",
    valueClass: "text-white",
    icon: Send,
    tone: "bg-[#4fb87a]",
  },
  {
    name: "Echo",
    role: "Replies",
    detail: "Listening for replies",
    value: "Live",
    valueClass: "text-[#c8f04a] text-[10px]",
    icon: MessageSquareText,
    tone: "bg-[#e9618f]",
  },
];

export function FloatTile({ icon: Icon, className, accent, delay = 0 }) {
  return (
    <div
      className={cn(
        "absolute flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-white/[0.06] shadow-[0_10px_24px_-10px_rgba(0,0,0,0.6)] backdrop-blur-sm motion-safe:animate-[authFloat_7s_ease-in-out_infinite]",
        accent ? "text-[#c8f04a]" : "text-white/80",
        className,
      )}
      style={{ animationDelay: `${delay}s` }}
    >
      <Icon className="h-4 w-4" strokeWidth={1.75} />
    </div>
  );
}

export function AgentConsole() {
  return (
    <div className="relative w-[312px] rounded-2xl border border-white/10 bg-[#0d2416]/70 p-3 shadow-[0_30px_60px_-20px_rgba(0,0,0,0.7)] backdrop-blur-md">
      <div className="flex items-center gap-2">
        <div className="flex h-8 flex-1 items-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 font-mono text-[11px] text-white/85">
          <Globe className="h-3.5 w-3.5 text-white/50" strokeWidth={1.75} />
          acme.com
        </div>
        <span className="inline-flex h-6 items-center gap-1.5 rounded-full bg-[#c8f04a] px-2.5 text-[10px] font-semibold text-[#1d3a12]">
          <span className="h-1.5 w-1.5 rounded-full bg-[#1d3a12] motion-safe:animate-pulse" />
          Running
        </span>
      </div>

      <ul className="mt-2 divide-y divide-white/[0.06]">
        {AGENTS.map(({ name, role, detail, value, valueClass, icon: Icon, tone }) => (
          <li key={name} className="flex items-center gap-2.5 py-2.5">
            <span className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white", tone)}>
              <Icon className="h-3.5 w-3.5" strokeWidth={2} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] leading-tight text-white">
                <span className="font-semibold">{name}</span>
                <span className="text-white/45"> · {role}</span>
              </p>
              <p className="mt-0.5 truncate text-[10px] text-white/60">{detail}</p>
            </div>
            <span className={cn("shrink-0 font-mono text-[11px]", valueClass)}>{value}</span>
          </li>
        ))}
      </ul>

      <div className="mt-1 px-0.5 pb-1">
        <div className="flex items-center justify-between text-[10px]">
          <span className="font-medium text-white">Top fit · Heads of Sales</span>
          <span className="font-mono text-[#c8f04a]">92%</span>
        </div>
        <div className="relative mt-2 h-1.5 rounded-full bg-white/10">
          <div className="h-1.5 w-[92%] rounded-full bg-gradient-to-r from-[#3f8f43] to-[#c8f04a] shadow-[0_0_12px_rgba(200,240,74,0.5)]" />
          <span className="absolute left-[92%] top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-[0_0_0_3px_rgba(200,240,74,0.35)]" />
        </div>
        <div className="mt-1.5 flex justify-between font-mono text-[9px] text-white/40">
          <span>0</span>
          <span>50</span>
          <span>100</span>
        </div>
      </div>
    </div>
  );
}

/** The console with floating icon tiles around it. */
export function AgentConsoleScene({ className }) {
  return (
    <div className={cn("relative", className)}>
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
      <FloatTile icon={Mail} className="-left-[52px] -top-[44px]" delay={0} />
      <FloatTile icon={Send} accent className="-right-[44px] -top-[56px]" delay={1.2} />
      <FloatTile icon={Calendar} className="-right-[64px] top-[132px]" delay={2.1} />
      <FloatTile icon={Target} accent className="-left-[70px] top-[178px]" delay={0.8} />
      <FloatTile icon={MessageSquare} className="-left-[52px] bottom-[34px]" delay={1.7} />
      <FloatTile icon={TrendingUp} accent className="-right-[48px] bottom-[42px]" delay={2.6} />
      <AgentConsole />
    </div>
  );
}

/** Green glow + dotted orbits behind a dark-green surface. */
export function BrandBackdrop() {
  return (
    <>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(120% 70% at 50% 110%, rgba(74,158,72,0.85) 0%, rgba(38,99,46,0.55) 35%, transparent 70%), radial-gradient(60% 40% at 20% 0%, rgba(74,140,60,0.35) 0%, transparent 70%)",
        }}
      />
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full opacity-[0.12]"
        viewBox="0 0 600 800"
        preserveAspectRatio="xMidYMid slice"
        fill="none"
        stroke="white"
        strokeWidth="1"
        strokeDasharray="2 6"
      >
        <circle cx="300" cy="330" r="190" />
        <circle cx="300" cy="330" r="300" />
        <circle cx="300" cy="330" r="420" />
      </svg>
    </>
  );
}
