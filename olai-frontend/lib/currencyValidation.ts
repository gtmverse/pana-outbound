export const CURRENCY_SYMBOL_MAX_LENGTH = 16;
export const CURRENCY_NAME_MAX_LENGTH = 128;

const INVALID_TEXT_CHAR_RE = /[\x00-\x1f|<>\\`"]/;
const CURRENCY_SYMBOL_RE =
  /^[\w$\u00A2-\u00A5\u20A0-\u20CF.,'\-+/&]{1,16}$/u;

export function validateCurrencySymbol(value: string): string | null {
  const symbol = (value ?? "").trim();
  if (!symbol) {
    return "Currency symbol is required.";
  }
  if (symbol.length > CURRENCY_SYMBOL_MAX_LENGTH) {
    return `Currency symbol must be ${CURRENCY_SYMBOL_MAX_LENGTH} characters or fewer.`;
  }
  if (INVALID_TEXT_CHAR_RE.test(symbol)) {
    return "Currency symbol contains invalid characters.";
  }
  if (!CURRENCY_SYMBOL_RE.test(symbol)) {
    return "Use letters, numbers, or common currency symbols (max 16 characters).";
  }
  return null;
}

export function validateCurrencyName(value: string): string | null {
  const name = (value ?? "").trim();
  if (!name) {
    return "Currency name is required.";
  }
  if (name.length > CURRENCY_NAME_MAX_LENGTH) {
    return `Currency name must be ${CURRENCY_NAME_MAX_LENGTH} characters or fewer.`;
  }
  if (INVALID_TEXT_CHAR_RE.test(name)) {
    return "Currency name contains invalid characters.";
  }
  return null;
}
