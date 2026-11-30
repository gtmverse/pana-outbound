/**
 * Turn a failed public form submit into a sentence the registrant can act on.
 *
 * The API answers with JSON (`detail`, `error`, or DRF field errors such as
 * `{ data: ["Please use a business email."] }`), but a proxy or Django itself
 * can answer with an HTML page. Never show raw JSON or HTML: use the server's
 * message when there is one, otherwise a message for the status code.
 */

const STATUS_MESSAGES: Record<number, string> = {
  400: "Please check your details and try again.",
  403: "This form isn't accepting submissions right now.",
  404: "This form is no longer available.",
  413: "Your submission is too large. Please shorten it and try again.",
  429: "Too many attempts. Please wait a few minutes and try again.",
};

const SERVER_ERROR_MESSAGE =
  "Something went wrong on our side. Please try again in a moment.";
const FALLBACK_MESSAGE = "Submission failed. Please try again.";

function firstMessage(value: unknown, depth = 0): string | null {
  if (depth > 4 || value == null) return null;
  if (typeof value === "string") return value.trim() || null;
  if (Array.isArray(value)) {
    const parts = value
      .map((v) => firstMessage(v, depth + 1))
      .filter((v): v is string => Boolean(v));
    return parts.length ? parts.join(" ") : null;
  }
  if (typeof value === "object") {
    for (const v of Object.values(value as Record<string, unknown>)) {
      const msg = firstMessage(v, depth + 1);
      if (msg) return msg;
    }
  }
  return null;
}

export function messageFromSubmitErrorBody(
  status: number,
  body: unknown,
): string {
  if (body && typeof body === "object" && !Array.isArray(body)) {
    const b = body as Record<string, unknown>;
    for (const key of ["detail", "error", "message", "non_field_errors"]) {
      const msg = firstMessage(b[key]);
      if (msg) return msg;
    }
    const fieldMsg = firstMessage(b);
    if (fieldMsg) return fieldMsg;
  } else {
    const msg = firstMessage(body);
    if (msg) return msg;
  }
  if (STATUS_MESSAGES[status]) return STATUS_MESSAGES[status];
  if (status >= 500) return SERVER_ERROR_MESSAGE;
  return FALLBACK_MESSAGE;
}

export async function readFormSubmitError(res: Response): Promise<string> {
  const text = await res.text().catch(() => "");
  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = null; // HTML or plain-text error page: fall back to the status.
    }
  }
  return messageFromSubmitErrorBody(res.status, body);
}
