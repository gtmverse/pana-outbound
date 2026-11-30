import { showCuratedBadge } from "@/lib/showCuratedBadge";

describe("showCuratedBadge", () => {
  test("shows for a published directory row", () => {
    expect(showCuratedBadge({ source: "directory", status: "published" })).toBe(true);
  });

  test("hides a draft directory row", () => {
    expect(showCuratedBadge({ source: "directory", status: "draft" })).toBe(false);
  });

  test("hides an AI row", () => {
    expect(showCuratedBadge({ source: "ai", status: "published" })).toBe(false);
  });
});
