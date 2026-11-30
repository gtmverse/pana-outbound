import { buildCalendlySchedulingUrlWithUtm } from "../calendlySchedulingUrl";

describe("buildCalendlySchedulingUrlWithUtm", () => {
  const env = process.env;

  beforeEach(() => {
    process.env = { ...env };
    delete process.env.NEXT_PUBLIC_APP_DOMAIN;
  });

  afterAll(() => {
    process.env = env;
  });

  it("appends UTM params with workspace event", () => {
    process.env.NEXT_PUBLIC_APP_DOMAIN = "events.pana.space";
    const url = buildCalendlySchedulingUrlWithUtm(
      "https://calendly.com/acme/30min",
      { id: "ef19f485-ac50-4bbc-9dac-fd2f7cf2e5a7", name: "Flutter Dev Meet 2025" },
    );
    expect(url).toContain("utm_source=pana");
    expect(url).toContain("utm_medium=demo_qr");
    expect(url).toContain("utm_content=ef19f485-ac50-4bbc-9dac-fd2f7cf2e5a7");
    expect(url).toContain("utm_campaign=flutter-dev-meet-2025");
  });

  it("uses mathiverse utm_source on mathiverse host", () => {
    process.env.NEXT_PUBLIC_APP_DOMAIN = "mathiverse.gridapps.in";
    const url = buildCalendlySchedulingUrlWithUtm(
      "https://calendly.com/acme/30min",
      null,
    );
    expect(url).toContain("utm_source=mathiverse");
    expect(url).not.toContain("utm_content=");
  });
});
