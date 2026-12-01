import {
  norm,
  normalizeUsername,
  parseTurkishNumber,
  plateKey,
} from '../normalization';

describe('norm', () => {
  it('lowercases Turkish characters using tr-TR locale rules', () => {
    expect(norm('İSTANBUL')).toBe('istanbul');
    expect(norm('IĞDIR')).toBe('ığdır');
    expect(norm('ŞANLIURFA ÇORUM ÖDEMİŞ ÜRGÜP')).toBe(
      'şanlıurfa çorum ödemiş ürgüp',
    );
  });

  it('trims and collapses consecutive whitespace into a single space', () => {
    expect(norm('   Karadeniz\t\tLojistik\n  A.Ş.   ')).toBe(
      'karadeniz lojistik a.ş.',
    );
    expect(norm('   ')).toBe('');
  });
});

describe('plateKey', () => {
  it('removes all whitespace and uppercases vehicle plates', () => {
    expect(plateKey('67 aar 200')).toBe('67AAR200');
    expect(plateKey('  34   tr\t 8901  ')).toBe('34TR8901');
    expect(plateKey('06ANK45')).toBe('06ANK45');
    expect(plateKey('   ')).toBe('');
  });
});

describe('normalizeUsername', () => {
  it('trims surrounding whitespace and lowercases usernames', () => {
    expect(normalizeUsername('  Mehmet.Demir  ')).toBe('mehmet.demir');
    expect(normalizeUsername('OPERASYON_01')).toBe('operasyon_01');
    expect(normalizeUsername('   ')).toBe('');
  });
});

describe('parseTurkishNumber', () => {
  it('parses Turkish thousands dot-grouped integers', () => {
    expect(parseTurkishNumber('20.000')).toBe(20000);
    expect(parseTurkishNumber('1.250.000')).toBe(1250000);
    expect(parseTurkishNumber('-15.500')).toBe(-15500);
  });

  it('parses Turkish decimal commas and mixed thousands/decimal separators', () => {
    expect(parseTurkishNumber('12,50')).toBe(12.5);
    expect(parseTurkishNumber('0,75')).toBe(0.75);
    expect(parseTurkishNumber('1.250.000,75')).toBe(1250000.75);
    expect(parseTurkishNumber('  20.000,50  ')).toBe(20000.5);
  });

  it('parses standard dot decimals and US-style comma thousands', () => {
    expect(parseTurkishNumber('12.50')).toBe(12.5);
    expect(parseTurkishNumber('1,250,000.75')).toBe(1250000.75);
  });

  it('returns finite numeric inputs as-is and NaN for non-finite or invalid inputs', () => {
    expect(parseTurkishNumber(42)).toBe(42);
    expect(parseTurkishNumber(0)).toBe(0);
    expect(parseTurkishNumber(-12.5)).toBe(-12.5);

    expect(parseTurkishNumber(Number.NaN)).toBeNaN();
    expect(parseTurkishNumber(Number.POSITIVE_INFINITY)).toBeNaN();
    expect(parseTurkishNumber('')).toBeNaN();
    expect(parseTurkishNumber('   ')).toBeNaN();
    expect(parseTurkishNumber('geçersiz')).toBeNaN();
  });
});
