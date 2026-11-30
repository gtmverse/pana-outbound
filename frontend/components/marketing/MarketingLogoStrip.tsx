const LOGOS = ["Northwind", "Contoso", "Fabrikam", "Tailwind", "Globex", "Initech"];

export function MarketingLogoStrip() {
  return (
    <section className="border-b border-zinc-100 bg-white py-12">
      <div className="mx-auto max-w-6xl px-5 sm:px-8">
        <p className="text-center text-xs font-semibold uppercase tracking-[0.2em] text-zinc-400">
          Trusted by event teams worldwide
        </p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-6 sm:gap-10">
          {LOGOS.map((name) => (
            <span
              key={name}
              className="text-sm font-semibold uppercase tracking-wide text-zinc-300 transition-colors hover:text-zinc-500"
            >
              {name}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}
