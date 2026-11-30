import { useState } from "react";
import { Copy, ExternalLink, Linkedin, Loader2, Mail, UserCheck } from "lucide-react";
import { copyTextToClipboard } from "@/lib/copyToClipboard";
import { cn } from "@/lib/utils";
import {
  EVIDENCE_KIND_LABELS,
  evidenceKindOf,
  evidenceTierOf,
  fitBandOf,
  type EvidenceTier,
  type FitBand,
  type ProspectContact,
} from "@/lib/eventProspects";

const AVATAR_COLORS = [
  "bg-emerald-600",
  "bg-indigo-600",
  "bg-orange-600",
  "bg-sky-600",
  "bg-rose-600",
  "bg-teal-600",
  "bg-violet-600",
];

export function avatarColor(name: string) {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash);
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

export function initialsOf(name: string) {
  const parts = (name || "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function platformOf(url: string): "linkedin" | "x" | null {
  if (/linkedin\.com/i.test(url)) return "linkedin";
  if (/(^|\/\/|\.)(x|twitter)\.com/i.test(url)) return "x";
  return null;
}

export function ProspectAvatar({
  c,
  size = "md",
  showPlatform = false,
}: {
  c: Pick<ProspectContact, "name" | "avatarUrl" | "profileUrl">;
  size?: "sm" | "md" | "lg";
  showPlatform?: boolean;
}) {
  const [broken, setBroken] = useState(false);
  const platform = showPlatform ? platformOf(c.profileUrl) : null;
  const box = size === "lg" ? "h-12 w-12 text-sm" : size === "sm" ? "h-7 w-7 text-[10px]" : "h-9 w-9 text-xs";
  return (
    <div className="relative shrink-0">
      {c.avatarUrl && !broken ? (
        <img src={c.avatarUrl} alt="" onError={() => setBroken(true)} className={cn("rounded-full object-cover", box)} />
      ) : (
        <div className={cn("flex items-center justify-center rounded-full font-semibold text-white", box, avatarColor(c.name))}>
          {initialsOf(c.name)}
        </div>
      )}
      {platform && (
        <span
          className={cn(
            "absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full ring-2 ring-white dark:ring-gray-950",
            platform === "linkedin" ? "bg-[#0A66C2]" : "bg-black",
          )}
        >
          {platform === "linkedin" ? (
            <Linkedin className="h-3 w-3 fill-white text-white" strokeWidth={0} />
          ) : (
            <span className="text-[9px] font-bold leading-none text-white">𝕏</span>
          )}
        </span>
      )}
    </div>
  );
}

/** Overlapping faces, e.g. for "Sarah, Daniel and 5 others". */
export function AvatarStack({ people, max = 4 }: { people: ProspectContact[]; max?: number }) {
  const shown = people.slice(0, max);
  const rest = people.length - shown.length;
  return (
    <div className="flex items-center -space-x-1">
      {shown.map((p) => (
        <div key={p.key} className="rounded-full ring-2 ring-white dark:ring-gray-950" title={p.name}>
          <ProspectAvatar c={p} size="sm" />
        </div>
      ))}
      {rest > 0 ? (
        <span className="flex h-7 min-w-7 items-center justify-center rounded-full bg-gray-100 px-1.5 text-[10px] font-semibold text-gray-600 ring-2 ring-white dark:bg-gray-800 dark:text-gray-300 dark:ring-gray-950">
          +{rest}
        </span>
      ) : null}
    </div>
  );
}

export function CompanyLogo({ name }: { name: string }) {
  return (
    <div
      className={cn(
        "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[11px] font-bold text-white",
        avatarColor(name),
      )}
    >
      {initialsOf(name)}
    </div>
  );
}

const FIT_TONE: Record<FitBand, { bar: string; text: string; label: string }> = {
  strong: { bar: "bg-emerald-500", text: "text-emerald-700 dark:text-emerald-400", label: "Strong" },
  partial: { bar: "bg-amber-500", text: "text-amber-700 dark:text-amber-400", label: "Partial" },
  weak: { bar: "bg-gray-400", text: "text-gray-600 dark:text-gray-400", label: "Weak" },
  unscored: { bar: "bg-gray-300", text: "text-gray-400", label: "Not scored" },
};

export function fitTone(band: FitBand) {
  return FIT_TONE[band];
}

/** Score plus a short bar; "est." when the score is inferred before unlock. */
export function FitBar({ score, estimate }: { score: number | null; estimate?: boolean }) {
  const band = fitBandOf(score);
  const tone = FIT_TONE[band];
  if (score == null) return <span className="text-xs text-gray-400">Not scored</span>;
  return (
    <div
      className="flex items-center gap-2"
      title={`${tone.label} ICP fit${estimate ? " (estimated from title and company)" : ""}`}
    >
      <span className={cn("w-7 text-sm font-semibold tabular-nums", tone.text)}>{score}</span>
      <span className="h-1.5 w-12 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">
        <span className={cn("block h-full rounded-full", tone.bar)} style={{ width: `${score}%` }} />
      </span>
      {estimate ? <span className="text-[10px] text-gray-400">est.</span> : null}
    </div>
  );
}

const TIER_META: Record<EvidenceTier, { label: string; className: string; dot: string }> = {
  confirmed: {
    label: "Confirmed",
    className: "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300",
    dot: "bg-emerald-500",
  },
  signal: {
    label: "Social signal",
    className: "bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300",
    dot: "bg-amber-500",
  },
  fit: {
    label: "ICP match only",
    className: "bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300",
    dot: "bg-gray-400",
  },
};

export const EVIDENCE_TIER_LABELS: Record<EvidenceTier, string> = {
  confirmed: TIER_META.confirmed.label,
  signal: TIER_META.signal.label,
  fit: TIER_META.fit.label,
};

export function EvidenceTierBadge({ tier }: { tier: EvidenceTier }) {
  const meta = TIER_META[tier];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium",
        meta.className,
      )}
    >
      <span className={cn("h-1.5 w-1.5 rounded-full", meta.dot)} />
      {meta.label}
    </span>
  );
}

export function relativeDay(iso?: string | null): string {
  if (!iso) return "";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  const days = Math.max(0, Math.round((Date.now() - t) / 86_400_000));
  if (days === 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 30) return `${days} days ago`;
  return new Date(t).toLocaleDateString("en-GB", { month: "short", day: "numeric" });
}

/** What they did, in plain words, with how sure we are and when underneath. */
export function EvidenceCell({ c }: { c: ProspectContact }) {
  const tier = evidenceTierOf(c);
  const meta = TIER_META[tier];
  const platform = c.platform === "twitter" ? "X" : c.platform === "linkedin" ? "LinkedIn" : "";
  const when = relativeDay(c.signalDate);
  const detail = [meta.label, [platform, when].filter(Boolean).join(", ")].filter(Boolean).join(" · ");
  return (
    <div className="min-w-0">
      <p className="flex items-center gap-1.5 whitespace-nowrap text-[13px] text-gray-800 dark:text-gray-200">
        <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", meta.dot)} aria-hidden />
        {EVIDENCE_KIND_LABELS[evidenceKindOf(c)]}
      </p>
      <p className="mt-0.5 whitespace-nowrap pl-3 text-xs text-gray-500">{detail}</p>
    </div>
  );
}

/** Email state for a contact, with the reveal action when it is still hidden. */
export function ContactCell({
  c,
  onReveal,
  canReveal,
}: {
  c: ProspectContact;
  onReveal: () => void;
  canReveal: boolean;
}) {
  if (c.contactStatus === "lead") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
        <UserCheck className="h-3 w-3" /> In leads
      </span>
    );
  }
  if (c.contactStatus === "enriching") {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700">
        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Revealing…
      </span>
    );
  }
  if (c.contactStatus === "failed") {
    return (
      <div className="space-y-0.5 whitespace-nowrap">
        <span
          className="block text-xs text-gray-500"
          title="The person was matched, but the data provider has no email or phone on file."
        >
          No email on file
        </span>
        {c.profileUrl && (
          <a
            href={c.profileUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
          >
            <ExternalLink className="h-3 w-3" /> Open profile
          </a>
        )}
      </div>
    );
  }
  if (c.contactStatus === "unlocked") {
    if (!c.email) return <span className="whitespace-nowrap text-xs text-gray-900 dark:text-gray-100">{c.phone}</span>;
    return (
      <div className="flex items-center gap-1.5">
        <span className="block max-w-[170px] truncate text-[13px] text-gray-900 dark:text-gray-100" title={c.email}>
          {c.email}
        </span>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            copyTextToClipboard(c.email, "Email copied");
          }}
          className="rounded p-0.5 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-gray-800"
          title="Copy email"
          aria-label={`Copy ${c.name}'s email`}
        >
          <Copy className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }
  if (!canReveal) return <span className="text-xs text-gray-400">Hidden</span>;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onReveal();
      }}
      title="Look up a verified work email and phone · 2 credits"
      className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border border-gray-200 bg-white px-2.5 text-xs font-medium text-gray-700 shadow-2xs transition-colors hover:border-primary/40 hover:bg-primary/5 hover:text-primary dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200"
    >
      <Mail className="h-3.5 w-3.5" /> Reveal email
    </button>
  );
}

/** Checkbox row for the filter rail. */
export function RailCheck({
  id,
  label,
  count,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  count: number;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label htmlFor={id} className="flex cursor-pointer items-center gap-2 py-1 text-sm text-gray-700 dark:text-gray-200">
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4 rounded border-gray-300 accent-primary"
      />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <span className="text-xs tabular-nums text-gray-400">{count}</span>
    </label>
  );
}

export function RailGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-gray-500">{title}</p>
      {children}
    </div>
  );
}
