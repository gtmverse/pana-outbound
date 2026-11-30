import { Bot, CalendarDays, FileText, LayoutTemplate, Users } from "lucide-react";

const FEATURES = [
  {
    icon: CalendarDays,
    title: "Event planning",
    description:
      "Manage conferences, webinars, and trade shows with schedules, speakers, and budgets in one workspace.",
  },
  {
    icon: LayoutTemplate,
    title: "Landing page builder",
    description:
      "Drag-and-drop blocks, premium templates, and live preview — no code required.",
  },
  {
    icon: Bot,
    title: "AI-assisted design",
    description:
      "Generate and refine landing pages, forms, and social cards from a simple prompt.",
  },
  {
    icon: Users,
    title: "Lead capture",
    description:
      "Registration forms, QR codes, and lead routing that connect every touchpoint to your CRM.",
  },
  {
    icon: FileText,
    title: "Forms & templates",
    description:
      "Reusable email and landing templates that keep your brand consistent across every event.",
  },
];

export function MarketingFeatures() {
  return (
    <section id="features" className="bg-zinc-50 py-20 sm:py-24">
      <div className="mx-auto max-w-6xl px-5 sm:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <h2 className="text-3xl font-semibold tracking-tight text-zinc-900 sm:text-4xl">
            Everything your event team needs
          </h2>
          <p className="mt-4 text-base leading-relaxed text-zinc-600">
            From first announcement to post-event follow-up — built for marketers who move fast.
          </p>
        </div>
        <div className="mt-14 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map(({ icon: Icon, title, description }) => (
            <div
              key={title}
              className="rounded-2xl border border-zinc-100 bg-white p-6 shadow-sm transition-all duration-300 hover:-translate-y-0.5 hover:shadow-md"
            >
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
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
