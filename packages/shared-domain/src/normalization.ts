const THOUSANDS_DOT_PATTERN = /^[+-]?\d{1,3}(\.\d{3})+$/;

export function normalizeUsername(value: string): string {
  return value.trim().toLowerCase();
}

export function norm(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLocaleLowerCase('tr-TR');
}

export function plateKey(value: string): string {
  return value.replace(/\s+/g, '').toUpperCase();
}

export function parseTurkishNumber(input: string | number): number {
  if (typeof input === 'number') {
    return Number.isFinite(input) ? input : Number.NaN;
  }

  const cleaned = input.trim().replace(/\s+/g, '');
  if (cleaned.length === 0) {
    return Number.NaN;
  }

  const hasComma = cleaned.includes(',');
  const hasDot = cleaned.includes('.');

  let normalized = cleaned;

  if (hasComma && hasDot) {
    const lastComma = cleaned.lastIndexOf(',');
    const lastDot = cleaned.lastIndexOf('.');
    if (lastComma > lastDot) {
      normalized = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      normalized = cleaned.replace(/,/g, '');
    }
  } else if (hasComma) {
    normalized = cleaned.replace(',', '.');
  } else if (hasDot && THOUSANDS_DOT_PATTERN.test(cleaned)) {
    // Dot-grouped integers like "20.000" or "1.250.000" use "." as a thousands separator in tr-TR.
    normalized = cleaned.replace(/\./g, '');
  }

  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}
