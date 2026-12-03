import { BadgeCheck, Gauge, MailCheck, MessageSquareReply, Target, TrendingUp } from "lucide-react";

const FEATURES = [
  {
    icon: Target,
    title: "Finds your buyers",
    description: "Turns your website into target segments and searches a large B2B database for the decision makers in them.",
  },
  {
    icon: BadgeCheck,
    title: "Verified contacts only",
    description: "Prospects without a verified email are skipped, so you don't pay to bounce.",
  },
  {
    icon: MailCheck,
    title: "A personal email for each",
    description: "Every first line is researched and written for that person and their company.",
  },
  {
    icon: MessageSquareReply,
    title: "Handles the replies",
    description: "Sorts every reply, answers questions, offers your booking link and honours unsubscribes.",
  },
  {
    icon: TrendingUp,
    title: "Doubles down on what works",
    description: "Shifts sending toward segments that reply and pauses the ones that don't.",
  },
  {
    icon: Gauge,
    title: "You set the budget",
    description: "Cap credits per day or in total — or let it run until your credits run out.",
  },
];

export function MarketingFeatures() {
  return (
    <section id="features" className="bg-zinc-50 py-20 sm:py-24">
      <div className="mx-auto max-w-6xl px-5 sm:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <h2 className="text-3xl font-semibold tracking-tight text-zinc-900 sm:text-4xl">
            An outbound team in one agent
          </h2>
          <p className="mt-4 text-base leading-relaxed text-zinc-600">
            Research, prospecting, copywriting, sending and replies — handled for you.
          </p>
        </div>
        <div className="mt-14 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map(({ icon: Icon, title, description }) => (
            <div
              key={title}
              className="rounded-2xl border border-zinc-100 bg-white p-6 shadow-sm transition-all duration-300 hover:-translate-y-0.5 hover:shadow-md"
            >
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
                <Icon className="h-5 w-5" />
              </div>
              <h3 className="mt-4 text-lg font-semibold text-zinc-900">{title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-zinc-600">{description}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
