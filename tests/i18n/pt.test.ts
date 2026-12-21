import { describe, expect, test } from 'vitest';
import { parseNumberPt, t } from '../../src/i18n/pt';

describe('parseNumberPt', () => {
  test('vírgula decimal', () => {
    expect(parseNumberPt('3,5')).toBe(3.5);
    expect(parseNumberPt('48')).toBe(48);
    expect(parseNumberPt(' 1.234,5 ')).toBe(1234.5);
  });
  test('texto inválido', () => {
    expect(parseNumberPt('abc')).toBeNull();
    expect(parseNumberPt('')).toBeNull();
  });
  test('textos base', () => {
    expect(t.appTitle).toBe('Planejador de Voo');
  });
});
