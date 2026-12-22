/**
 * ATM-style right-to-left currency input helpers.
 * Digits fill in from cents leftward with a decimal point always between
 * dollars and cents (e.g. "4" -> "0.04", "485" -> "4.85", "4850" -> "48.50").
 */

const DEFAULT_MAX_DIGITS = 8; // Up to 999999.99

export function parseCentsInput(
  raw: string,
  maxDigits = DEFAULT_MAX_DIGITS,
): number | null {
  const digits = raw.replace(/\D/g, '').replace(/^0+/, '');
  if (!digits) return null;
  const clamped = digits.slice(0, maxDigits);
  const cents = Number.parseInt(clamped, 10);
  return Number.isFinite(cents) && cents > 0 ? cents : null;
}

export function formatCentsInput(cents: number | null): string {
  if (cents === null || !Number.isFinite(cents) || cents <= 0) return '';
  return (Math.trunc(cents) / 100).toFixed(2);
}

export function centsToDollars(cents: number | null): number | undefined {
  if (cents === null || !Number.isFinite(cents) || cents <= 0) return undefined;
  return Math.trunc(cents) / 100;
}
