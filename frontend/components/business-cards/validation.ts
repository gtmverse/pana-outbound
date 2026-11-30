/**
 * Business card validation utilities.
 * Validates phone (10 digits), email, website, and other fields.
 */

// event-management/frontend/components/business-cards/validation.ts
export interface ValidationResult {
  valid: boolean;
  message?: string;
}

const EMAIL_REGEX =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;

const URL_REGEX =
  /^(https?:\/\/)?([\da-z.-]+)\.([a-z.]{2,6})([/\w .-]*)*\/?$/i;

export const PHONE_RULES: Record<
  string,
  { min: number; max: number }
> = {
  "+1": { min: 10, max: 10 },      // United States / Canada
  "+20": { min: 10, max: 10 },     // Egypt
  "+27": { min: 9, max: 9 },       // South Africa
  "+30": { min: 10, max: 10 },     // Greece
  "+31": { min: 9, max: 9 },       // Netherlands
  "+32": { min: 8, max: 9 },       // Belgium
  "+33": { min: 9, max: 9 },       // France
  "+34": { min: 9, max: 9 },       // Spain
  "+36": { min: 8, max: 9 },       // Hungary
  "+39": { min: 9, max: 10 },      // Italy
  "+40": { min: 9, max: 10 },      // Romania
  "+41": { min: 9, max: 9 },       // Switzerland
  "+43": { min: 10, max: 13 },     // Austria
  "+44": { min: 10, max: 11 },     // United Kingdom
  "+45": { min: 8, max: 8 },       // Denmark
  "+46": { min: 7, max: 10 },      // Sweden
  "+47": { min: 8, max: 8 },       // Norway
  "+48": { min: 9, max: 9 },       // Poland
  "+49": { min: 10, max: 11 },     // Germany
  "+51": { min: 8, max: 9 },       // Peru
  "+52": { min: 10, max: 10 },     // Mexico
  "+54": { min: 10, max: 10 },     // Argentina
  "+55": { min: 10, max: 11 },     // Brazil
  "+56": { min: 9, max: 9 },       // Chile
  "+57": { min: 10, max: 10 },     // Colombia
  "+60": { min: 9, max: 10 },      // Malaysia
  "+61": { min: 9, max: 9 },       // Australia
  "+62": { min: 9, max: 12 },      // Indonesia
  "+63": { min: 10, max: 10 },     // Philippines
  "+64": { min: 8, max: 10 },      // New Zealand
  "+65": { min: 8, max: 8 },       // Singapore
  "+66": { min: 9, max: 10 },      // Thailand
  "+7": { min: 10, max: 10 },      // Russia / Kazakhstan
  "+81": { min: 10, max: 11 },     // Japan
  "+82": { min: 9, max: 10 },      // South Korea
  "+84": { min: 9, max: 10 },      // Vietnam
  "+86": { min: 11, max: 11 },     // China
  "+90": { min: 10, max: 10 },     // Turkey
  "+91": { min: 10, max: 10 },     // India
  "+234": { min: 10, max: 10 },    // Nigeria
  "+254": { min: 9, max: 10 },     // Kenya
  "+351": { min: 9, max: 9 },      // Portugal
  "+353": { min: 9, max: 9 },      // Ireland
  "+358": { min: 9, max: 12 },     // Finland
  "+380": { min: 9, max: 9 },      // Ukraine
  "+420": { min: 9, max: 9 },      // Czech Republic
  "+852": { min: 8, max: 8 },      // Hong Kong
  "+886": { min: 9, max: 9 },      // Taiwan
  "+966": { min: 9, max: 9 },      // Saudi Arabia
  "+971": { min: 9, max: 9 },      // United Arab Emirates
  "+972": { min: 8, max: 9 },      // Israel
};

export function validatePhoneNumber(value: string, countryCode = ""): ValidationResult {
  if (!value || typeof value !== "string") {
    return { valid: true }; // Empty is ok (optional)
  }
  const digits = value.replace(/\D/g, "");

  const rule = PHONE_RULES[countryCode];

  if (!rule) {
    // Default validation for unsupported countries
    if (digits.length < 10 || digits.length > 15) {
      return {
        valid: false,
        message: "Phone number must be between 10 and 15 digits.",
      };
    }

    return { valid: true };
  }

  if (digits.length < rule.min || digits.length > rule.max) {
    if (rule.min === rule.max) {
      return {
        valid: false,
        message: `Phone number must be exactly ${rule.min} digits.`,
      };
    }

    return {
      valid: false,
      message: `Phone number must be between ${rule.min} and ${rule.max} digits.`,
    };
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
  if (t === "phone") {
    return validatePhoneNumber(trimmed);
  }
  if (t === "email") return validateEmail(trimmed);
  if (t === "address" || t === "location") return validateAddress(trimmed);
  return validateWebsite(trimmed);
}
