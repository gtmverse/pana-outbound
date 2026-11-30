import { eventsLikelySame, filterAiAgainstDirectory } from "@/lib/eventSourceDedupe";

describe("filterAiAgainstDirectory", () => {
  const directory = [
    {
      name: "UNLEASH World 2026",
      start_date: "2026-10-20",
      event_url: "https://www.unleash.com/world/?utm=directory",
    },
  ];

  test("hides an AI row with the same URL even when the name differs", () => {
    const ai = [
      {
        event_name: "UNLEASH 2026 Paris",
        start_date: "2026-10-20",
        payload: { event_url: "https://unleash.com/world" },
      },
      {
        event_name: "Other Summit",
        start_date: "2026-11-01",
        event_url: "https://other.example/summit",
      },
    ];
    const kept = filterAiAgainstDirectory(directory, ai);
    expect(kept.map((row) => row.event_name)).toEqual(["Other Summit"]);
  });

  test("keeps the same website when the years differ", () => {
    const ai = [
      {
        event_name: "KJIF 2027",
        start_date: "2027-07-01",
        event_url: "https://www.kjif.in/",
      },
    ];
    const kept = filterAiAgainstDirectory(
      [
        {
          name: "KJIF 2026",
          start_date: "2026-07-01",
          event_url: "https://kjif.in",
        },
      ],
      ai,
    );
    expect(kept).toEqual(ai);
  });

  test("hides the same website when one side has no date", () => {
    const kept = filterAiAgainstDirectory(directory, [
      {
        event_name: "UNLEASH Paris",
        event_url: "https://unleash.com/world/",
      },
    ]);
    expect(kept).toEqual([]);
  });

  test("does not treat placeholder links as the same website", () => {
    expect(
      eventsLikelySame(
        { name: "One show", event_url: "N/A", start_date: "2026-01-01" },
        { name: "Another show", event_url: "n/a", start_date: "2026-01-01" },
      ),
    ).toBe(false);
  });

  test("still hides a name and year match when the URLs differ", () => {
    const ai = [
      {
        name: "UNLEASH World 2026",
        start_date: "2026-10-22",
        event_url: "https://different.example/unleash",
      },
    ];
    expect(filterAiAgainstDirectory(directory, ai)).toEqual([]);
  });
});
