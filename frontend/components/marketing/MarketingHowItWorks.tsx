import { CalendarCheck, Globe, Mail, type LucideIcon } from "lucide-react";

const STEPS: { icon: LucideIcon; title: string; description: string }[] = [
  {
    icon: Globe,
    title: "Enter your website",
    description: "Atlas reads it, learns what you sell and proposes the segments most likely to buy.",
  },
  {
    icon: Mail,
    title: "Connect your mailbox",
    description: "Gmail or Outlook. Emails go out from your address, within safe daily limits.",
  },
  {
    icon: CalendarCheck,
    title: "Get replies and meetings",
    description: "Echo answers interested prospects, offers your booking link and stops when someone says no.",
  },
];

export function MarketingHowItWorks() {
  return (
    <section id="how-it-works" className="scroll-mt-20 py-20 sm:py-28">
      <div className="mx-auto max-w-6xl px-5 sm:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-[13px] font-semibold uppercase tracking-[0.14em] text-[#3f8f43]">How it works</p>
          <h2 className="mt-3 text-[34px] font-semibold leading-[1.1] tracking-[-0.03em] text-[#111] sm:text-[44px]">
            Three steps from you.
            <br />
            <span className="text-[#6b6e68]">Everything else runs by itself.</span>
          </h2>
        </div>
        <ol className="mt-14 grid gap-4 md:grid-cols-3">
          {STEPS.map(({ icon: Icon, title, description }, i) => (
            <li
              key={title}
              className="relative rounded-[22px] border border-white bg-white p-6 shadow-[0_1px_2px_rgba(16,24,16,0.04),0_20px_40px_-28px_rgba(16,40,20,0.3)]"
            >
              <div className="flex items-center justify-between">
                <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-[#f1fbd9] via-[#dff3b8] to-[#b9dfb2] text-[#2f6b35] shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_6px_14px_-6px_rgba(63,143,67,0.45)]">
                  <Icon className="h-5 w-5" strokeWidth={1.9} />
                </span>
                <span className="font-mono text-[12px] text-[#a0a39d]">0{i + 1}</span>
              </div>
              <h3 className="mt-8 text-[17px] font-semibold text-[#111]">{title}</h3>
              <p className="mt-2 text-[14px] leading-relaxed text-[#6b6e68]">{description}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
