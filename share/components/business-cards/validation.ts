/**
 * Business card validation utilities.
 * Validates phone (10 digits), email, website, and other fields.
 */

export interface ValidationResult {
  valid: boolean;
  message?: string;
}

const EMAIL_REGEX =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;

const URL_REGEX =
  /^(https?:\/\/)?([\da-z.-]+)\.([a-z.]{2,6})([/\w .-]*)*\/?$/i;

export function validatePhoneNumber(value: string): ValidationResult {
  if (!value || typeof value !== "string") {
    return { valid: true }; // Empty is ok (optional)
  }
  const digits = value.replace(/\D/g, "");
  if (digits.length < 10) {
    return { valid: false, message: "Phone number must be at least 10 digits" };
  }
  if (digits.length > 15) {
    return { valid: false, message: "Phone number must be at most 15 digits" };
  }
  return { valid: true };
}

export function validateEmail(value: string): ValidationResult {
  if (!value || typeof value !== "string") {
    return { valid: true }; // Empty is ok (optional)
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) return { valid: true };
  if (!EMAIL_REGEX.test(trimmed)) {
    return { valid: false, message: "Please enter a valid email address" };
  }
  if (trimmed.length > 254) {
    return { valid: false, message: "Email is too long" };
  }
  return { valid: true };
}

export function validateWebsite(value: string): ValidationResult {
  if (!value || typeof value !== "string") {
    return { valid: true }; // Empty is ok (optional)
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) return { valid: true };
  try {
    const withProtocol = trimmed.startsWith("http") ? trimmed : `https://${trimmed}`;
    new URL(withProtocol);
    return { valid: true };
  } catch {
    return { valid: false, message: "Please enter a valid URL" };
  }
}

export function validateLinkedInUrl(value: string): ValidationResult {
  if (!value || typeof value !== "string") {
    return { valid: true }; // Empty is ok (optional)
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) return { valid: true };
  if (!URL_REGEX.test(trimmed)) {
    return { valid: false, message: "Please enter a valid LinkedIn URL" };
  }
  if (!trimmed.toLowerCase().includes("linkedin")) {
    return { valid: false, message: "Please enter a valid LinkedIn URL" };
  }
  return { valid: true };
}

export function validateFullName(value: string, required: boolean): ValidationResult {
  if (!value || typeof value !== "string") {
    return required ? { valid: false, message: "Full name is required" } : { valid: true };
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return required ? { valid: false, message: "Full name is required" } : { valid: true };
  }
  if (trimmed.length < 2) {
    return { valid: false, message: "Full name must be at least 2 characters" };
  }
  if (trimmed.length > 100) {
    return { valid: false, message: "Full name must be at most 100 characters" };
  }
  return { valid: true };
}

export function validateRequired(value: unknown, fieldName: string): ValidationResult {
  if (value === undefined || value === null) {
    return { valid: false, message: `${fieldName} is required` };
  }
  if (typeof value === "string") {
    if (value.trim().length === 0) {
      return { valid: false, message: `${fieldName} is required` };
    }
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return { valid: true };
    const first = value[0];
    if (first?.url && typeof first.url === "string" && first.url.trim().length === 0) {
      return { valid: false, message: `${fieldName} is required` };
    }
  }
  return { valid: true };
}

export function validateDesignation(value: string, required: boolean): ValidationResult {
  if (!value || typeof value !== "string") {
    return required ? { valid: false, message: "Job title is required" } : { valid: true };
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return required ? { valid: false, message: "Job title is required" } : { valid: true };
  }
  if (trimmed.length > 100) {
    return { valid: false, message: "Job title must be at most 100 characters" };
  }
  return { valid: true };
}

export function validateCompanyName(value: string, required: boolean): ValidationResult {
  if (!value || typeof value !== "string") {
    return required ? { valid: false, message: "Company name is required" } : { valid: true };
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return required ? { valid: false, message: "Company name is required" } : { valid: true };
  }
  if (trimmed.length > 150) {
    return { valid: false, message: "Company name must be at most 150 characters" };
  }
  return { valid: true };
}

export function validateAddress(value: string): ValidationResult {
  if (!value || typeof value !== "string") {
    return { valid: true };
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) return { valid: true };
  if (trimmed.length > 300) {
    return { valid: false, message: "Address must be at most 300 characters" };
  }
  return { valid: true };
}

/** Per-row social link value (template `type` + stored `url` string). */
export function validateSocialLinkValue(
  type: string | undefined,
  value: string,
): ValidationResult {
  if (!value || typeof value !== "string") return { valid: true };
  const trimmed = value.trim();
  if (trimmed.length === 0) return { valid: true };
  const t = (type || "other").toLowerCase();
  if (t === "phone") return validatePhoneNumber(trimmed);
  if (t === "email") return validateEmail(trimmed);
  if (t === "address" || t === "location") return validateAddress(trimmed);
  return validateWebsite(trimmed);
}
