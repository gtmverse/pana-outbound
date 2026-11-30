import { describe, expect, it } from "@jest/globals";
import { suggestIcpProfile } from "@/components/events/event-icp-picker";
import { emptyIcpProfile } from "@/lib/icpProfiles";

const profile = (id: string, extra = {}) =>
  ({ ...emptyIcpProfile(), id, name: id, is_default: false, ...extra }) as any;

describe("suggestIcpProfile", () => {
  const def = profile("Default ICP", { is_default: true, job_titles: ["Founder"] });
  const sec = profile("Security leaders", { industries: ["Cybersecurity"], job_titles: ["CISO"] });
  const fin = profile("Banks", { industries: ["Financial services"], company_types: ["Bank"] });

  it("picks the profile that overlaps the event most", () => {
    const s = suggestIcpProfile([def, sec, fin], "Cybersecurity Summit for CISO and security teams");
    expect(s?.id).toBe("Security leaders");
    expect(s?.reason).toMatch(/Cybersecurity/);
  });

  it("falls back to the workspace default when nothing matches", () => {
    expect(suggestIcpProfile([def, sec, fin], "Annual Gardening Expo")).toEqual({
      id: "Default ICP",
      reason: "Your workspace default",
    });
  });

  it("ignores generic event words", () => {
    const s = suggestIcpProfile([def, profile("Events team", { functions: ["Events"] })], "Events Summit");
    expect(s?.id).toBe("Default ICP");
  });
});
