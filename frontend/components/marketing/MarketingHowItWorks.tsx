const STEPS = [
  {
    step: "01",
    title: "Create your event",
    description: "Set dates, venue, speakers, and goals. Pick a landing template or start with AI.",
  },
  {
    step: "02",
    title: "Publish your page",
    description: "Customize blocks, branding, and SEO. Share a link or QR code in seconds.",
  },
  {
    step: "03",
    title: "Capture & convert",
    description: "Collect registrations, track leads, and follow up with automated workflows.",
  },
];

export function MarketingHowItWorks() {
  return (
    <section id="how-it-works" className="bg-white py-20 sm:py-24">
      <div className="mx-auto max-w-6xl px-5 sm:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <h2 className="text-3xl font-semibold tracking-tight text-zinc-900 sm:text-4xl">
            How it works
          </h2>
          <p className="mt-4 text-base text-zinc-600">
            Go from idea to live event page in minutes, not days.
          </p>
        </div>
        <div className="mt-14 grid gap-8 md:grid-cols-3">
          {STEPS.map(({ step, title, description }) => (
            <div key={step} className="relative rounded-2xl border border-zinc-100 p-6">
              <span className="text-4xl font-bold text-indigo-100">{step}</span>
              <h3 className="mt-4 text-lg font-semibold text-zinc-900">{title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-zinc-600">{description}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
