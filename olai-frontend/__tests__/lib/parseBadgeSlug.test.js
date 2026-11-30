import { parseBadgeSlug } from "@/lib/parseBadgeSlug";

describe("parseBadgeSlug", () => {
  it("parses composite badge URLs", () => {
    expect(
      parseBadgeSlug(
        "https://share.example.com/badge/evt-123/AB12CD34",
      ),
    ).toEqual({ eventId: "evt-123", leadSlug: "AB12CD34" });
  });

  it("rejects legacy slug-only URLs", () => {
    expect(parseBadgeSlug("https://share.example.com/badge/AB12CD34")).toBeNull();
  });

  it("reads a bare pass code as belonging to the event being scanned", () => {
    expect(parseBadgeSlug(" OM9S3MQY ", "evt-123")).toEqual({
      eventId: "evt-123",
      leadSlug: "OM9S3MQY",
    });
  });

  it("rejects a bare code when no event is being scanned", () => {
    expect(parseBadgeSlug("AB12CD34")).toBeNull();
  });

  it("rejects text that is not a pass code", () => {
    expect(parseBadgeSlug("hello world", "evt-123")).toBeNull();
  });

  it("reads an attendee portal link as a ticket code for the event being scanned", () => {
    expect(
      parseBadgeSlug("http://localhost:3001/my/EPOWOYF5VOUZ4B", "evt-123"),
    ).toEqual({ eventId: "evt-123", leadSlug: "EPOWOYF5VOUZ4B" });
    expect(parseBadgeSlug("http://localhost:3001/my/EPOWOYF5VOUZ4B")).toBeNull();
  });
});
