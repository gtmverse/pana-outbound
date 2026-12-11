/** Phone number length rules per dial code, used by profile settings. */
export interface ValidationResult {
  valid: boolean;
  message?: string;
}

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

