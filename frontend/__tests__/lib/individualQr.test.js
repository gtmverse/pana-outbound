import {
  buildQrPayload,
  emptyFields,
  hostedQrUrl,
} from "@/lib/individualQr";

describe("individual QR payloads", () => {
  const fields = emptyFields();

  test("encodes contact actions and wifi", () => {
    expect(buildQrPayload("phone", { ...fields, phone: "+1 (415) 555-0100" }, "")).toBe(
      "tel:+14155550100",
    );
    expect(
      buildQrPayload(
        "email",
        { ...fields, emailTo: "ada@example.com", emailSubject: "Hello" },
        "",
      ),
    ).toBe("mailto:ada@example.com?subject=Hello");
    expect(
      buildQrPayload(
        "wifi",
        { ...fields, wifiSsid: "Office", wifiPassword: "secret", wifiSecurity: "WPA" },
        "",
      ),
    ).toBe("WIFI:T:WPA;S:Office;P:secret;;");
    expect(
      buildQrPayload("whatsapp", { ...fields, whatsappNumber: "+44 7700 900123" }, ""),
    ).toBe("https://wa.me/447700900123");
  });

  test("hosted types wait for a public slug", () => {
    expect(buildQrPayload("website", fields, "https://share.example")).toBe("");
    expect(buildQrPayload("file", fields, "https://share.example")).toBe("");
    expect(
      buildQrPayload("multi-url", { ...fields, hostedSlug: "abc123" }, "https://share.example"),
    ).toBe(hostedQrUrl("https://share.example", "abc123"));
  });

  test("website uses the typed address on localhost and the tracking link on a public host", () => {
    const website = { ...fields, websiteUrl: "https://example.com", hostedSlug: "abc123" };
    expect(buildQrPayload("website", website, "http://localhost:3001")).toBe("https://example.com");
    expect(buildQrPayload("website", website, "https://share.example")).toBe(
      hostedQrUrl("https://share.example", "abc123"),
    );
    expect(
      buildQrPayload("website", { ...fields, websiteUrl: "example.com" }, "http://localhost:3002"),
    ).toBe("https://example.com");
  });

  test("vcard needs a name", () => {
    expect(buildQrPayload("vcard", fields, "")).toBe("");
    expect(buildQrPayload("vcard", { ...fields, fullName: "Ada Lovelace" }, "")).toContain(
      "FN:Ada Lovelace",
    );
  });

  test("every type encodes the entered value on localhost", () => {
    const origin = "http://localhost:3001";
    const slug = "abc123";
    expect(buildQrPayload("url", { ...fields, url: "example.com", hostedSlug: slug }, origin)).toBe(
      "https://example.com",
    );
    expect(buildQrPayload("text", { ...fields, text: "Hello there", hostedSlug: slug }, origin)).toBe(
      "Hello there",
    );
    expect(
      buildQrPayload("sms", { ...fields, smsNumber: "4155550100", smsBody: "Hi", hostedSlug: slug }, origin),
    ).toBe("SMSTO:4155550100:Hi");
    expect(
      buildQrPayload("file", { ...fields, fileUrl: "https://cdn.example/a.pdf", hostedSlug: slug }, origin),
    ).toBe("https://cdn.example/a.pdf");
    expect(
      buildQrPayload("video", { ...fields, videoUrl: "youtu.be/abc", hostedSlug: slug }, origin),
    ).toBe("https://youtu.be/abc");
    expect(
      buildQrPayload(
        "images",
        { ...fields, images: [{ id: "i", url: "https://cdn.example/a.jpg", name: "a" }], hostedSlug: slug },
        origin,
      ),
    ).toBe("https://cdn.example/a.jpg");
    expect(
      buildQrPayload(
        "vcard-plus",
        { ...fields, fullName: "Ada Lovelace", hostedSlug: slug },
        origin,
      ),
    ).toContain("FN:Ada Lovelace");
    expect(
      buildQrPayload(
        "multi-url",
        { ...fields, links: [{ id: "l", label: "Site", url: "example.com/docs" }], hostedSlug: slug },
        origin,
      ),
    ).toBe("https://example.com/docs");
    expect(
      buildQrPayload(
        "socials",
        { ...fields, socials: [{ id: "s", network: "instagram", url: "instagram.com/ada" }], hostedSlug: slug },
        origin,
      ),
    ).toBe("https://instagram.com/ada");
    expect(
      buildQrPayload("app", { ...fields, appIos: "https://apps.apple.com/app/id1", hostedSlug: slug }, origin),
    ).toBe("https://apps.apple.com/app/id1");
    expect(buildQrPayload("url", fields, origin)).toBe("");
  });
});
