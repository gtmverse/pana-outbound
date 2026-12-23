/**
 * Multichannel sequence plan (email + LinkedIn), shared by the launch step and
 * the sequence editor. Rules mirror backend services/channels.clean_steps.
 */
import type { ChannelAction, ChannelStep } from "@/lib/outbound";

export const MAX_STEPS = 10;
export const MAX_WAIT = 30;
export const NOTE_MAX = 280;
export const WRITE_COST = 2;

export const CHANNEL_OF: Record<ChannelAction, "email" | "linkedin"> = {
  email: "email",
  view_profile: "linkedin",
  invite: "linkedin",
  message: "linkedin",
};

export const mk = (action: ChannelAction, wait_days: number): ChannelStep => ({
  channel: CHANNEL_OF[action],
  action,
  wait_days,
});

export const PRESETS: { id: string; title: string; desc: string; steps: ChannelStep[] }[] = [
  { id: "email", title: "Email only", desc: "3 emails over a week", steps: [mk("email", 0), mk("email", 3), mk("email", 4)] },
  {
    id: "multi",
    title: "Email + LinkedIn",
    desc: "6 touches on 2 channels",
    steps: [mk("view_profile", 0), mk("email", 1), mk("invite", 1), mk("email", 3), mk("message", 2), mk("email", 4)],
  },
  {
    id: "linkedin-first",
    title: "LinkedIn first",
    desc: "Warm up, then email",
    steps: [mk("view_profile", 0), mk("invite", 1), mk("message", 3), mk("email", 2), mk("email", 4)],
  },
];

export const shape = (steps: ChannelStep[]) => JSON.stringify(steps.map((s) => [s.action, s.wait_days]));
export const presetOf = (steps: ChannelStep[]) => PRESETS.find((p) => shape(p.steps) === shape(steps))?.id ?? "custom";

export function planProblems(steps: ChannelStep[]): string[] {
  const out: string[] = [];
  if (!steps.some((s) => s.channel === "email")) out.push("Add at least one email step.");
  if (steps.length > MAX_STEPS) out.push(`Keep the sequence to ${MAX_STEPS} steps or fewer.`);
  const invites = steps.map((s, i) => (s.action === "invite" ? i : -1)).filter((i) => i >= 0);
  if (invites.length > 1) out.push("Send one connection request per sequence.");
  if (steps.some((s, i) => s.action === "message" && !invites.some((j) => j < i)))
    out.push("A LinkedIn message needs a connection request before it.");
  if (steps.some((s) => s.action === "invite" && (s.text?.length ?? 0) > NOTE_MAX))
    out.push(`Keep the connection note under ${NOTE_MAX} characters.`);
  return out;
}

export function stepProblem(steps: ChannelStep[], i: number): string {
  const s = steps[i];
  const before = steps.slice(0, i);
  if (s.action === "message" && !before.some((p) => p.action === "invite")) return "Needs a connection request before it.";
  if (s.action === "invite" && before.some((p) => p.action === "invite")) return "Only one connection request per sequence.";
  if (s.action === "invite" && (s.text?.length ?? 0) > NOTE_MAX) return `Keep the note under ${NOTE_MAX} characters.`;
  return "";
}

/** Same rule as the backend's needs_copy. */
export function needsCopy(s: ChannelStep): boolean {
  if (s.action === "email") return !(s.subject?.trim() && s.body?.trim());
  if (s.action === "message") return !s.text?.trim();
  if (s.action === "invite") return s.text === undefined;
  return false;
}

/** Keep written copy when the shape changes (preset switch): emails and messages by order, the invite note. */
export function carryCopy(from: ChannelStep[], to: ChannelStep[]): ChannelStep[] {
  const emails = from.filter((s) => s.action === "email" && !needsCopy(s));
  const messages = from.filter((s) => s.action === "message" && !needsCopy(s));
  const invite = from.find((s) => s.action === "invite" && s.text !== undefined);
  let e = 0;
  let m = 0;
  return to.map((s) => {
    if (s.action === "email" && emails[e]) {
      const src = emails[e++];
      return { ...s, subject: src.subject, body: src.body };
    }
    if (s.action === "message" && messages[m]) return { ...s, text: messages[m++].text };
    if (s.action === "invite" && invite) return { ...s, text: invite.text };
    return { ...s };
  });
}

export function withDays<T extends ChannelStep>(steps: T[]): (T & { day: number })[] {
  let day = 0;
  return steps.map((s) => {
    day += s.wait_days;
    return { ...s, day };
  });
}

export const SAMPLE_PROSPECT: Record<string, string> = {
  first_name: "Alex",
  last_name: "Rivera",
  company: "Northwind",
  job_title: "Head of Sales",
  lead_first_name: "Alex",
  lead_company: "Northwind",
  lead_title: "Head of Sales",
  sender_name: "You",
  personalized_line: "Saw Northwind just opened a second office. Congrats.",
};

/** Fields each channel's engine fills in (email: Quill/email engine; LinkedIn: render_linkedin_content). */
export const FIELDS_BY_CHANNEL: Record<"email" | "linkedin", string[]> = {
  email: ["lead_first_name", "lead_company", "lead_title", "sender_name"],
  linkedin: ["first_name", "company", "job_title"],
};

/** Fill {first_name}-style fields (single or double braces) with a sample prospect. */
export const renderSample = (t: string) =>
  t.replace(/\{\{?\s*([a-z_]+)\s*\}?\}/g, (m, k: string) => SAMPLE_PROSPECT[k] ?? m);

/** One plain sentence describing what the plan does. */
export function describePlan(steps: ChannelStep[]): string {
  const emails = steps.filter((s) => s.channel === "email").length;
  const li = steps.length - emails;
  const days = withDays(steps).at(-1)?.day ?? 0;
  const parts = [`${steps.length} steps over ${days} day${days === 1 ? "" : "s"}`];
  parts.push(li ? `${emails} email${emails === 1 ? "" : "s"} and ${li} LinkedIn touch${li === 1 ? "" : "es"}` : `${emails} email${emails === 1 ? "" : "s"}`);
  let text = parts.join(": ") + ".";
  if (steps.some((s) => s.action === "invite") && steps.some((s) => s.action === "message"))
    text += " LinkedIn messages only go to people who accept your request.";
  text += " Any reply stops the rest.";
  return text;
}
