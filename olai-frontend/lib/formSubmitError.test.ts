import { messageFromSubmitErrorBody, readFormSubmitError } from "./formSubmitError";

function response(status: number, text: string): Response {
  return { status, text: () => Promise.resolve(text) } as unknown as Response;
}

describe("formSubmitError", () => {
  it("uses the server's detail message", () => {
    expect(
      messageFromSubmitErrorBody(429, {
        detail: "Too many attempts. Please wait a few minutes and try again.",
        code: "rate_limited",
      }),
    ).toBe("Too many attempts. Please wait a few minutes and try again.");
  });

  it("reads DRF field errors instead of dumping JSON", () => {
    expect(
      messageFromSubmitErrorBody(400, { data: ["Please use a business email."] }),
    ).toBe("Please use a business email.");
    expect(
      messageFromSubmitErrorBody(400, { data: { f_email: ["Enter a valid email."] } }),
    ).toBe("Enter a valid email.");
  });

  it("falls back to a status message for an empty body", () => {
    expect(messageFromSubmitErrorBody(403, {})).toBe(
      "This form isn't accepting submissions right now.",
    );
    expect(messageFromSubmitErrorBody(502, null)).toBe(
      "Something went wrong on our side. Please try again in a moment.",
    );
    expect(messageFromSubmitErrorBody(418, {})).toBe(
      "Submission failed. Please try again.",
    );
  });

  it("never shows an HTML error page", async () => {
    const html =
      '<!doctype html><html><head><title>403 Forbidden</title></head><body><h1>403 Forbidden</h1></body></html>';
    await expect(readFormSubmitError(response(403, html))).resolves.toBe(
      "This form isn't accepting submissions right now.",
    );
    await expect(readFormSubmitError(response(429, ""))).resolves.toBe(
      "Too many attempts. Please wait a few minutes and try again.",
    );
  });
});
