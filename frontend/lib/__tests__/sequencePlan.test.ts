import { variableProblems, carryCopy, describePlan, mk, needsCopy, planProblems, PRESETS, presetOf, renderSample, withDays } from "@/lib/sequencePlan";

describe("sequencePlan", () => {
  it("validates like the backend", () => {
    expect(planProblems(PRESETS[1].steps)).toEqual([]);
    expect(planProblems([mk("view_profile", 0)])).toContain("Add at least one email step.");
    expect(planProblems([mk("email", 0), mk("message", 1)])[0]).toMatch(/connection request before/);
    expect(planProblems([mk("email", 0), mk("invite", 0), mk("invite", 1)])[0]).toMatch(/one connection request/);
  });

  it("knows which steps still need copy", () => {
    expect(needsCopy(mk("email", 0))).toBe(true);
    expect(needsCopy({ ...mk("email", 0), subject: "Hi", body: "Body" })).toBe(false);
    expect(needsCopy({ ...mk("invite", 0), text: "" })).toBe(false); // no note on purpose
    expect(needsCopy(mk("view_profile", 0))).toBe(false);
  });

  it("keeps written copy across a preset switch", () => {
    const from = [{ ...mk("email", 0), subject: "A", body: "a" }, { ...mk("email", 3), subject: "B", body: "b" }];
    const to = carryCopy(from, PRESETS[1].steps);
    expect(to.filter((s) => s.action === "email").map((s) => s.subject)).toEqual(["A", "B", undefined]);
    expect(presetOf(to)).toBe("multi");
  });

  it("counts days and describes the plan", () => {
    expect(withDays(PRESETS[1].steps).map((s) => s.day)).toEqual([0, 1, 2, 5, 7, 11]);
    expect(describePlan(PRESETS[1].steps)).toMatch(/6 steps over 11 days: 3 emails and 3 LinkedIn touches/);
    expect(renderSample("Hi {{first_name}} at {company}")).toBe("Hi Alex at Northwind");
  });
});

describe("variableProblems", () => {
  it("accepts every variable the sender fills in", () => {
    expect(variableProblems("Hi {lead_first_name} at {lead_company}, {personalized_line} {sender_name}", "email")).toEqual([]);
    expect(variableProblems("Hi {first_name}, {{First Name}} at [COMPANY]", "linkedin")).toEqual([]);
  });
  it("flags an unknown name and an unfinished brace", () => {
    expect(variableProblems("Hi {firstname}", "email")).toEqual(["{firstname} isn't a variable"]);
    expect(variableProblems("re: quick idea for {lead_company}, {sen", "email")).toEqual(['"{sen" is missing its closing }']);
    expect(variableProblems("Hi {lead_first_name}", "linkedin")).toEqual(["{lead_first_name} isn't a variable"]);
  });
  it("blocks the plan until it's fixed", () => {
    expect(planProblems([{ ...mk("email", 0), subject: "hi {sen", body: "b" }])).toContain("Fix the variables in step 1.");
  });
});
