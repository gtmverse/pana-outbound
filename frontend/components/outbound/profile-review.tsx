/** Setup step 2: review what Atlas learned from the website, card by card. */
import { useState, type ReactNode } from "react";
import { Check, ChevronDown, Globe, Info, Pencil, Plus } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ListInput } from "@/components/outbound/outbound-ui";
import { AgentAvatar } from "@/components/outbound/agents";
import { AgentLine, DarkCard, MONO_LABEL, SetupCard, SmallButton, StepTitle } from "@/components/outbound/setup-ui";
import { cn } from "@/lib/utils";
import type { CompanyProfile } from "@/lib/outbound";

type Key = "glance" | "sell" | "why" | "proof" | "who" | "competitors";

const host = (url: string) => url.replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");
const tones = (t: string) => t.split(/[,/·]|\band\b/).map((x) => x.trim()).filter(Boolean);

/** Logo from the site itself; falls back to its favicon, then the first letter. */
export function CompanyLogo({ profile, size = 32 }: { profile: CompanyProfile; size?: number }) {
  const site = profile.website_url ? host(profile.website_url) : "";
  const sources = [profile.logo_url, site ? `https://${site}/favicon.ico` : ""].filter(Boolean) as string[];
  const [i, setI] = useState(0);
  const letter = (profile.company_name || site || "?").charAt(0).toUpperCase();
  if (i >= sources.length) {
    return (
      <span className="flex shrink-0 items-center justify-center rounded-lg bg-gray-950 text-xs font-bold text-white" style={{ width: size, height: size }}>
        {letter}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={sources[i]}
      alt={`${profile.company_name || site} logo`}
      referrerPolicy="no-referrer"
      onError={() => setI((n) => n + 1)}
      onLoad={(e) => {
        // Some sites answer /favicon.ico with a 1×1 or blank image.
        if (e.currentTarget.naturalWidth < 8) setI((n) => n + 1);
      }}
      className="shrink-0 rounded-lg border border-gray-200 bg-white object-contain p-0.5 dark:border-border"
      style={{ width: size, height: size }}
    />
  );
}

function Chip({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-xs text-gray-800 dark:border-border dark:bg-card dark:text-foreground">
      {children}
    </span>
  );
}

export function ProfileReview({
  profile,
  onField,
}: {
  profile: CompanyProfile;
  onField: <K extends keyof CompanyProfile>(k: K, v: CompanyProfile[K]) => void;
}) {
  const [editing, setEditing] = useState<Key | null>(null);
  const [fullDesc, setFullDesc] = useState(false);
  const toggle = (k: Key) => setEditing((e) => (e === k ? null : k));
  const edit = (k: Key, label = "Edit") => (
    <SmallButton onClick={() => toggle(k)}>
      {editing === k ? <Check className="h-3 w-3" /> : label === "Add" ? <Plus className="h-3 w-3" /> : <Pencil className="h-3 w-3" />}
      {editing === k ? "Done" : label}
    </SmallButton>
  );

  const site = profile.website_url ? host(profile.website_url) : "";
  const analyzedLabel = profile.analyzed_at
    ? `on ${new Date(profile.analyzed_at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}`
    : "";
  const vp = profile.value_props ?? [];
  const proof = profile.proof_points ?? [];
  const who = profile.target_customers ?? [];
  const comp = profile.competitors ?? [];
  const toneList = tones(profile.tone || "");

  const checks = [
    { label: "Company and tone", ok: !!profile.company_name && !!toneList.length, value: `${toneList.length} tone${toneList.length === 1 ? "" : "s"}` },
    { label: "What you sell", ok: !!(profile.summary || profile.offering), value: profile.offering ? "Written" : "Missing" },
    { label: "Why customers buy", ok: vp.length > 0, value: `${vp.length} reason${vp.length === 1 ? "" : "s"}` },
    { label: "Proof points", ok: proof.length > 0, value: `${proof.length} fact${proof.length === 1 ? "" : "s"}` },
    { label: "Who you sell to", ok: who.length > 0, value: `${who.length} type${who.length === 1 ? "" : "s"}` },
  ];
  const strength = checks.filter((c) => c.ok).length + (comp.length ? 1 : 0);
  const exampleLine = vp[0] ? `“…${vp[0].charAt(0).toLowerCase()}${vp[0].slice(1).replace(/\.$/, "")}.”` : "“…one line that ties their problem to what you do.”";

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="space-y-4">
        <StepTitle
          eyebrow={<AgentLine>{site ? <><span className="font-medium text-gray-800 dark:text-foreground">Atlas</span> read {site}</> : <><span className="font-medium text-gray-800 dark:text-foreground">Atlas</span> set up your profile</>}</AgentLine>}
          title="Check what we learned"
          subtitle="Quill uses this in every email. Fix anything that's off."
        />

        <SetupCard title="At a glance" subtitle="Your company and how emails should sound." action={edit("glance")}>
          {editing === "glance" ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="cp-name">Company name</Label>
                <Input id="cp-name" value={profile.company_name} onChange={(e) => onField("company_name", e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cp-tone">Tone of voice</Label>
                <Input id="cp-tone" value={profile.tone} placeholder="Ambitious, outcome-oriented" onChange={(e) => onField("tone", e.target.value)} />
              </div>
            </div>
          ) : (
            <div className="grid gap-4 border-t border-gray-100 pt-4 sm:grid-cols-2 dark:border-border">
              <div>
                <p className={MONO_LABEL}>Company</p>
                <div className="mt-2 flex items-center gap-2.5">
                  <CompanyLogo profile={profile} size={36} />
                  <div>
                    <p className="text-sm font-medium text-gray-950 dark:text-foreground">{profile.company_name || "Not set"}</p>
                    {site ? <p className="flex items-center gap-1 font-mono text-[11px] text-gray-500"><Globe className="h-3 w-3" />{site}</p> : null}
                  </div>
                </div>
              </div>
              <div>
                <p className={MONO_LABEL}>Tone of voice</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {toneList.length ? toneList.map((t) => <Chip key={t}>{t}</Chip>) : <span className="text-xs text-gray-400">Not set</span>}
                </div>
              </div>
            </div>
          )}
        </SetupCard>

        <SetupCard title="What you sell" subtitle="In Atlas's words. Shorter is better. Quill quotes this." action={edit("sell")}>
          {editing === "sell" ? (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="cp-summary">Summary</Label>
                <Textarea id="cp-summary" rows={3} value={profile.summary} onChange={(e) => onField("summary", e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cp-offering">Products and what they do</Label>
                <Textarea id="cp-offering" rows={3} value={profile.offering} onChange={(e) => onField("offering", e.target.value)} />
              </div>
            </div>
          ) : (
            <div className="border-t border-gray-100 pt-4 dark:border-border">
              <p className={MONO_LABEL}>Summary</p>
              <p className="mt-1.5 text-[15px] leading-relaxed text-gray-900 dark:text-foreground">{profile.summary || "Not set"}</p>
              {profile.offering ? (
                <>
                  <p className={cn(MONO_LABEL, "mt-4")}>Products</p>
                  <p className={cn("mt-1.5 text-sm leading-relaxed text-gray-600", !fullDesc && "line-clamp-2")}>{profile.offering}</p>
                  {profile.offering.length > 160 ? (
                    <button type="button" onClick={() => setFullDesc((v) => !v)} className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-gray-700 hover:text-gray-950">
                      {fullDesc ? "Show less" : "Show full description"}
                      <ChevronDown className={cn("h-3 w-3 transition", fullDesc && "rotate-180")} />
                    </button>
                  ) : null}
                </>
              ) : null}
            </div>
          )}
        </SetupCard>

        <SetupCard title="Why customers buy" count={vp.length} subtitle="Value propositions Quill leads with." action={edit("why")}>
          {editing === "why" ? (
            <ListInput id="cp-vp" value={vp} onChange={(v) => onField("value_props", v)} />
          ) : vp.length ? (
            <ul className="space-y-2.5 border-t border-gray-100 pt-4 dark:border-border">
              {vp.map((v) => (
                <li key={v} className="flex items-start gap-2.5 text-sm text-gray-900 dark:text-foreground">
                  <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#c8f04a] text-[#14331f]">
                    <Check className="h-2.5 w-2.5" strokeWidth={3} />
                  </span>
                  {v}
                </li>
              ))}
            </ul>
          ) : (
            <Empty>No reasons yet. Add two or three.</Empty>
          )}
        </SetupCard>

        <SetupCard title="Proof points" count={proof.length} subtitle="Facts Quill can use as evidence." action={edit("proof")}>
          {editing === "proof" ? (
            <ListInput id="cp-proof" value={proof} onChange={(v) => onField("proof_points", v)} />
          ) : proof.length ? (
            <ol className="divide-y divide-gray-100 border-t border-gray-100 dark:divide-border dark:border-border">
              {proof.map((p, i) => (
                <li key={p} className="flex gap-4 py-3 text-sm text-gray-900 dark:text-foreground">
                  <span className="font-mono text-xs text-gray-400">{String(i + 1).padStart(2, "0")}</span>
                  {p}
                </li>
              ))}
            </ol>
          ) : (
            <Empty>No proof points yet. Customers, numbers or results help most.</Empty>
          )}
        </SetupCard>

        <SetupCard title="Who you sell to" count={who.length} subtitle="Atlas turns these into segments next." action={edit("who")}>
          {editing === "who" ? (
            <ListInput id="cp-who" value={who} onChange={(v) => onField("target_customers", v)} />
          ) : who.length ? (
            <div className="flex flex-wrap gap-2 border-t border-gray-100 pt-4 dark:border-border">
              {who.map((w) => <Chip key={w}>{w}</Chip>)}
            </div>
          ) : (
            <Empty>No customer types yet.</Empty>
          )}
        </SetupCard>

        <SetupCard
          title="Competitors"
          subtitle="Optional, but it helps Quill write sharper comparisons."
          action={edit("competitors", comp.length ? "Edit" : "Add")}
          className={!comp.length && editing !== "competitors" ? "border-amber-200 dark:border-amber-800" : undefined}
        >
          {editing === "competitors" ? (
            <ListInput id="cp-comp" value={comp} onChange={(v) => onField("competitors", v)} />
          ) : comp.length ? (
            <div className="flex flex-wrap gap-2">{comp.map((c) => <Chip key={c}>{c}</Chip>)}</div>
          ) : (
            <p className="flex items-center gap-2 rounded-xl bg-amber-100/70 px-4 py-3 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              <Info className="h-3.5 w-3.5" /> None found on your site. Add two or three, or skip this.
            </p>
          )}
        </SetupCard>
      </div>

      {/* right rail */}
      <aside className="space-y-3 lg:sticky lg:top-6 lg:self-start">
        <DarkCard className="p-4">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-[13px] font-semibold">Profile strength</p>
              <p className="text-[11px] text-[#c8f04a]">{strength >= 5 ? "Strong enough to start" : strength >= 3 ? "Good start, add a little more" : "Add more so Quill has material"}</p>
            </div>
            <p className="text-3xl font-semibold leading-none text-[#c8f04a]">
              {strength}
              <span className="text-base text-white/50">/6</span>
            </p>
          </div>
          <div className="mt-3 flex gap-1">
            {Array.from({ length: 6 }).map((_, i) => (
              <span key={i} className={cn("h-1 flex-1 rounded-full", i < strength ? "bg-[#c8f04a]" : "bg-white/15")} />
            ))}
          </div>
          {!comp.length ? (
            <div className="mt-4 flex items-center gap-3 rounded-xl bg-[#e9f6c8] px-3 py-2.5 text-[#14331f]">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#14331f]/10 text-xs font-bold">⇅</span>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold">Competitors</p>
                <p className="text-[11px] opacity-70">Missing · optional</p>
              </div>
              <button type="button" onClick={() => setEditing("competitors")} className="inline-flex h-7 items-center gap-1 rounded-lg bg-[#c8f04a] px-2.5 text-xs font-semibold">
                <Plus className="h-3 w-3" /> Add
              </button>
            </div>
          ) : null}
          <ul className="mt-3 divide-y divide-white/10">
            {checks.map((c) => (
              <li key={c.label} className="flex items-center gap-2 py-2 text-xs">
                <Check className={cn("h-3.5 w-3.5", c.ok ? "text-[#c8f04a]" : "text-white/25")} strokeWidth={3} />
                <span className="flex-1 text-white/90">{c.label}</span>
                <span className="text-white/50">{c.value}</span>
              </li>
            ))}
          </ul>
        </DarkCard>

        <div className="rounded-2xl border border-gray-200 bg-white p-4 dark:border-border dark:bg-card">
          <p className="flex items-center gap-2 text-[13px] font-semibold text-gray-950 dark:text-foreground">
            <AgentAvatar id="quill" size="xs" /> How Quill uses this
          </p>
          <p className="mt-2 text-xs text-gray-500">Each email pairs one value proposition with one proof point.</p>
          <div className="mt-3 rounded-xl bg-gray-50 p-3 dark:bg-background/40">
            <p className={MONO_LABEL}>Example line</p>
            <p className="mt-1 text-xs leading-relaxed text-gray-800 dark:text-foreground">{exampleLine}</p>
          </div>
        </div>
        <div className="rounded-2xl border border-gray-200 bg-white p-4 dark:border-border dark:bg-card">
          <p className="flex items-center gap-2 text-[13px] font-semibold text-gray-950 dark:text-foreground">
            <Globe className="h-3.5 w-3.5 text-gray-400" /> Where this came from
          </p>
          <p className="mt-1.5 text-xs leading-relaxed text-gray-500">
            {site ? (
              <>
                Atlas read the home page and up to a few key pages of <span className="font-medium text-gray-700 dark:text-foreground">{site}</span>
                {analyzedLabel ? ` ${analyzedLabel}` : ""}, then wrote this summary with AI. Nothing else is used.
              </>
            ) : (
              "Atlas wrote this from the description you gave."
            )}{" "}
            Your edits replace it and are what Quill uses.
          </p>
        </div>
        <p className="flex items-center gap-1.5 px-1 text-[11px] text-gray-400">
          <Check className="h-3 w-3" /> Editing this page is free.
        </p>
      </aside>
    </div>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="border-t border-gray-100 pt-4 text-xs text-gray-400 dark:border-border">{children}</p>;
}
