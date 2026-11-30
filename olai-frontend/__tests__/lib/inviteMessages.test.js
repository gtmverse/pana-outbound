import {
  INVITE_ERROR_CODES,
  resolveInviteErrorCopy,
  resolveInviteInlineError,
} from "@/lib/inviteMessages";

describe("inviteMessages", () => {
  it("maps invalid invite to correct title", () => {
    const copy = resolveInviteErrorCopy({
      code: INVITE_ERROR_CODES.NOT_FOUND,
    });
    expect(copy.title).toBe("Invitation link isn't valid");
    expect(copy.description).toMatch(/expired|invalid/i);
  });

  it("maps already used invite separately from not found", () => {
    const copy = resolveInviteErrorCopy({
      code: INVITE_ERROR_CODES.ALREADY_USED,
    });
    expect(copy.title).toBe("Invitation already used");
  });

  it("uses backend message when provided", () => {
    const copy = resolveInviteInlineError({
      code: INVITE_ERROR_CODES.EMAIL_MISMATCH,
      message: "Custom message",
      details: { invited_email: "user@example.com" },
    });
    expect(copy).toMatch(/user@example.com/);
  });
});
