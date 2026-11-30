import { getMeUserId } from "../meProfile";

describe("getMeUserId", () => {
  it("reads id from nested user object", () => {
    expect(getMeUserId({ user: { id: "abc-123" } })).toBe("abc-123");
  });

  it("returns null when user id is missing", () => {
    expect(getMeUserId({ user: { email: "a@b.com" } })).toBeNull();
    expect(getMeUserId({})).toBeNull();
    expect(getMeUserId(null)).toBeNull();
  });
});
