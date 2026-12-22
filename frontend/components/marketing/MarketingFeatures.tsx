import { AGENTS, AgentAvatar, type AgentId } from "@/components/outbound/agents";
import { BadgeCheck, Gauge, type LucideIcon } from "lucide-react";

const TEAM: { id: AgentId; title: string; description: string }[] = [
  {
    id: "atlas",
    title: "Finds your buyers",
    description: "Turns your website into target segments and moves budget toward the ones that reply.",
  },
  {
    id: "scout",
    title: "Researches every prospect",
    description: "Searches a large B2B database for the decision makers in each segment.",
  },
  {
    id: "quill",
    title: "Writes a personal email for each",
    description: "Every first line is researched and written for that person and their company.",
  },
  {
    id: "relay",
    title: "Sends from your mailbox",
    description: "Paced sending from your own address, so emails land like you wrote them.",
  },
  {
    id: "echo",
    title: "Handles the replies",
    description: "Sorts every reply, answers questions, offers your booking link and honours unsubscribes.",
  },
];

const EXTRAS: { icon: LucideIcon; title: string; description: string }[] = [
  {
    icon: BadgeCheck,
    title: "Verified contacts only",
    description: "Prospects without a verified email are skipped, so you don't pay to bounce.",
  },
  {
    icon: Gauge,
    title: "You set the budget",
    description: "Cap credits per day or in total, or let it run until your credits run out.",
  },
];

export function MarketingFeatures() {
  return (
    <section id="features" className="scroll-mt-20 pb-20 sm:pb-28">
      <div className="mx-auto max-w-6xl px-5 sm:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-[13px] font-semibold uppercase tracking-[0.14em] text-[#3f8f43]">Your team</p>
          <h2 className="mt-3 text-[34px] font-semibold leading-[1.1] tracking-[-0.03em] text-[#111] sm:text-[44px]">
            An outbound team of five agents
          </h2>
          <p className="mt-4 text-[16px] leading-relaxed text-[#6b6e68]">
            Strategy, research, copywriting, sending and replies, handled for you.
          </p>
        </div>

        <ul className="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {TEAM.map(({ id, title, description }) => {
            const a = AGENTS[id];
            return (
              <li
                key={id}
                className="rounded-[22px] border border-white bg-white p-6 shadow-[0_1px_2px_rgba(16,24,16,0.04),0_20px_40px_-28px_rgba(16,40,20,0.3)] transition-all duration-300 hover:-translate-y-0.5"
              >
                <div className="flex items-center gap-3">
                  <AgentAvatar id={id} size="lg" />
                  <p className="text-[14px] text-[#111]">
                    <span className="font-semibold">{a.name}</span>
                    <span className="text-[#a0a39d]"> · {a.role}</span>
                  </p>
                </div>
                <h3 className="mt-6 text-[17px] font-semibold text-[#111]">{title}</h3>
                <p className="mt-2 text-[14px] leading-relaxed text-[#6b6e68]">{description}</p>
              </li>
            );
          })}
          <li className="flex flex-col gap-5 rounded-[22px] border border-[#dfe7d8] bg-[#eef3ea] p-6">
            {EXTRAS.map(({ icon: Icon, title, description }) => (
              <div key={title} className="flex gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-[#2f6b35]">
                  <Icon className="h-4 w-4" />
                </span>
                <div>
                  <h3 className="text-[15px] font-semibold text-[#111]">{title}</h3>
                  <p className="mt-1 text-[13px] leading-relaxed text-[#6b6e68]">{description}</p>
                </div>
              </div>
            ))}
          </li>
        </ul>
      </div>
    </section>
  );
}
