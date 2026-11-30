import {
  filterTimeSlotOptions,
  findNearestSlotIndex,
  formatTime12Hour,
  generateTimeSlotOptions,
  parseFlexibleTimeInput,
} from "@/lib/timePickerUtils";

describe("timePickerUtils", () => {
  test("formatTime12Hour", () => {
    expect(formatTime12Hour("00:00")).toBe("12:00am");
    expect(formatTime12Hour("11:45")).toBe("11:45am");
    expect(formatTime12Hour("12:00")).toBe("12:00pm");
    expect(formatTime12Hour("23:45")).toBe("11:45pm");
  });

  test("generateTimeSlotOptions uses 15-minute steps through 11:45pm", () => {
    const slots = generateTimeSlotOptions(15);
    expect(slots[0]).toEqual({ value: "00:00", label: "12:00am" });
    expect(slots[slots.length - 1]).toEqual({
      value: "23:45",
      label: "11:45pm",
    });
    expect(slots).toHaveLength(96);
  });

  test("generateTimeSlotOptions supports 30-minute steps", () => {
    const slots = generateTimeSlotOptions(30);
    expect(slots).toHaveLength(48);
    expect(slots[1]).toEqual({ value: "00:30", label: "12:30am" });
  });

  test("parseFlexibleTimeInput accepts manual values outside intervals", () => {
    expect(parseFlexibleTimeInput("11:46pm")).toBe("23:46");
    expect(parseFlexibleTimeInput("9:07am")).toBe("09:07");
    expect(parseFlexibleTimeInput("23:46")).toBe("23:46");
  });

  test("findNearestSlotIndex scroll target for custom minute", () => {
    const slots = generateTimeSlotOptions(15);
    expect(findNearestSlotIndex("23:46", slots)).toBe(
      slots.findIndex((slot) => slot.value === "23:45"),
    );
  });

  test("filterTimeSlotOptions matches hour in am and pm", () => {
    const slots = generateTimeSlotOptions(15);
    const matches = filterTimeSlotOptions("10", slots);
    expect(matches.map((slot) => slot.label)).toEqual([
      "10:00am",
      "10:15am",
      "10:30am",
      "10:45am",
      "10:00pm",
      "10:15pm",
      "10:30pm",
      "10:45pm",
    ]);
  });

  test("filterTimeSlotOptions narrows by minute prefix and period", () => {
    const slots = generateTimeSlotOptions(15);
    expect(filterTimeSlotOptions("10:3", slots).map((s) => s.label)).toEqual([
      "10:30am",
      "10:30pm",
    ]);
    expect(filterTimeSlotOptions("10p", slots).map((s) => s.label)).toEqual([
      "10:00pm",
      "10:15pm",
      "10:30pm",
      "10:45pm",
    ]);
  });

  test("filterTimeSlotOptions falls back to hour when minute prefix misses grid", () => {
    const slots = generateTimeSlotOptions(15);
    const matches = filterTimeSlotOptions("10:2", slots);
    expect(matches.map((slot) => slot.label)).toEqual([
      "10:00am",
      "10:15am",
      "10:30am",
      "10:45am",
      "10:00pm",
      "10:15pm",
      "10:30pm",
      "10:45pm",
    ]);
  });

  test("filterTimeSlotOptions supports 24-hour hour queries", () => {
    const slots = generateTimeSlotOptions(30);
    expect(filterTimeSlotOptions("22", slots).map((s) => s.label)).toEqual([
      "10:00pm",
      "10:30pm",
    ]);
  });
});
