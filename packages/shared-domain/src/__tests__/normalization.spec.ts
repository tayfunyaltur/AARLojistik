import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  norm,
  normalizeUsername,
  parseTurkishNumber,
  plateKey,
} from '../normalization';

describe('norm', () => {
  it('lowercases Turkish characters using tr-TR locale rules', () => {
    assert.equal(norm('İSTANBUL'), 'istanbul');
    assert.equal(norm('IĞDIR'), 'ığdır');
    assert.equal(
      norm('ŞANLIURFA ÇORUM ÖDEMİŞ ÜRGÜP'),
      'şanlıurfa çorum ödemiş ürgüp',
    );
  });

  it('trims and collapses consecutive whitespace into a single space', () => {
    assert.equal(
      norm('   Karadeniz\t\tLojistik\n  A.Ş.   '),
      'karadeniz lojistik a.ş.',
    );
    assert.equal(norm('   '), '');
  });
});

describe('plateKey', () => {
  it('removes all whitespace and uppercases vehicle plates', () => {
    assert.equal(plateKey('67 aar 200'), '67AAR200');
    assert.equal(plateKey('  34   tr\t 8901  '), '34TR8901');
    assert.equal(plateKey('06ANK45'), '06ANK45');
    assert.equal(plateKey('   '), '');
  });
});

describe('normalizeUsername', () => {
  it('trims surrounding whitespace and lowercases usernames', () => {
    assert.equal(normalizeUsername('  Mehmet.Demir  '), 'mehmet.demir');
    assert.equal(normalizeUsername('OPERASYON_01'), 'operasyon_01');
    assert.equal(normalizeUsername('   '), '');
  });
});

describe('parseTurkishNumber', () => {
  it('parses Turkish thousands dot-grouped integers', () => {
    assert.equal(parseTurkishNumber('20.000'), 20000);
    assert.equal(parseTurkishNumber('1.250.000'), 1250000);
    assert.equal(parseTurkishNumber('-15.500'), -15500);
  });

  it('parses Turkish decimal commas and mixed thousands/decimal separators', () => {
    assert.equal(parseTurkishNumber('12,50'), 12.5);
    assert.equal(parseTurkishNumber('0,75'), 0.75);
    assert.equal(parseTurkishNumber('1.250.000,75'), 1250000.75);
    assert.equal(parseTurkishNumber('  20.000,50  '), 20000.5);
  });

  it('parses standard dot decimals and US-style comma thousands', () => {
    assert.equal(parseTurkishNumber('12.50'), 12.5);
    assert.equal(parseTurkishNumber('1,250,000.75'), 1250000.75);
  });

  it('returns finite numeric inputs as-is and NaN for non-finite or invalid inputs', () => {
    assert.equal(parseTurkishNumber(42), 42);
    assert.equal(parseTurkishNumber(0), 0);
    assert.equal(parseTurkishNumber(-12.5), -12.5);

    assert.ok(Number.isNaN(parseTurkishNumber(Number.NaN)));
    assert.ok(Number.isNaN(parseTurkishNumber(Number.POSITIVE_INFINITY)));
    assert.ok(Number.isNaN(parseTurkishNumber('')));
    assert.ok(Number.isNaN(parseTurkishNumber('   ')));
    assert.ok(Number.isNaN(parseTurkishNumber('geçersiz')));
  });
});
