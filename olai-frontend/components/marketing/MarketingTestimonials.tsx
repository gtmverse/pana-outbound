const QUOTES = [
  {
    quote:
      "We shipped our conference landing page in an afternoon. The templates look better than what our agency delivered last year.",
    author: "Sarah Chen",
    role: "Head of Marketing, Northwind",
  },
  {
    quote:
      "AI page generation saved us hours per event. Our team focuses on content instead of wrestling with design tools.",
    author: "Marcus Webb",
    role: "Events Director, Contoso",
  },
  {
    quote:
      "Lead capture from booth QR codes straight into our pipeline — exactly what we needed for trade show season.",
    author: "Elena Rossi",
    role: "Demand Gen, Fabrikam",
  },
];

export function MarketingTestimonials() {
  return (
    <section id="testimonials" className="bg-zinc-50 py-20 sm:py-24">
      <div className="mx-auto max-w-6xl px-5 sm:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <h2 className="text-3xl font-semibold tracking-tight text-zinc-900 sm:text-4xl">
            Loved by event marketers
          </h2>
        </div>
        <div className="mt-14 grid gap-6 md:grid-cols-3">
          {QUOTES.map(({ quote, author, role }) => (
            <blockquote
              key={author}
              className="rounded-2xl border border-zinc-100 bg-white p-6 shadow-sm"
            >
              <p className="text-sm leading-relaxed text-zinc-700">&ldquo;{quote}&rdquo;</p>
              <footer className="mt-5 border-t border-zinc-100 pt-4">
                <p className="text-sm font-semibold text-zinc-900">{author}</p>
                <p className="text-xs text-zinc-500">{role}</p>
              </footer>
            </blockquote>
          ))}
        </div>
      </div>
    </section>
  );
}
