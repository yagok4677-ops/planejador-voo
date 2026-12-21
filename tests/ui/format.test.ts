import { describe, expect, test } from 'vitest';
import { fmtArea, fmtClock, fmtGsd, fmtInput, fmtInt, fmtLength, fmtMinutes } from '../../src/ui/format';

describe('formatação pt-BR', () => {
  test('GSD com 2 casas', () => {
    expect(fmtGsd(0.884)).toBe('0,88 cm/px');
    expect(fmtGsd(1.5)).toBe('1,50 cm/px');
    expect(fmtGsd(NaN)).toBe('—');
  });
  test('área: ha a partir de 1 ha, senão m²', () => {
    expect(fmtArea(25000)).toBe('2,50 ha');
    expect(fmtArea(10000)).toBe('1,00 ha');
    expect(fmtArea(8500)).toBe('8.500 m²');
    expect(fmtArea(9999.4)).toBe('9.999 m²');
    expect(fmtArea(9999.6)).toBe('1,00 ha'); // nunca 10.000 m²
    expect(fmtArea(null)).toBe('—');
  });
  test('comprimento: km a partir de 1000 m', () => {
    expect(fmtLength(690.4)).toBe('690 m');
    expect(fmtLength(1250)).toBe('1,25 km');
    expect(fmtLength(999.4)).toBe('999 m');
    expect(fmtLength(999.6)).toBe('1,00 km'); // nunca 1.000 m
  });
  test('tempo com 1 casa', () => {
    expect(fmtMinutes(2.34)).toBe('2,3 min');
    expect(fmtMinutes(20)).toBe('20,0 min');
  });
  test('inteiro com milhar', () => {
    expect(fmtInt(1234)).toBe('1.234');
  });
  test('valor de campo: vírgula, sem milhar, sem zeros sobrando', () => {
    expect(fmtInput(3.5)).toBe('3,5');
    expect(fmtInput(1200)).toBe('1200');
    expect(fmtInput(-60)).toBe('-60');
    expect(fmtInput(0.123456)).toBe('0,123456');
  });
});

describe('fmtClock', () => {
  test('m:ss, h:mm:ss acima de 1 h, inválido → 0:00', () => {
    expect(fmtClock(83)).toBe('1:23');
    expect(fmtClock(250)).toBe('4:10');
    expect(fmtClock(0)).toBe('0:00');
    expect(fmtClock(59.9)).toBe('0:59');
    expect(fmtClock(3725)).toBe('1:02:05');
    expect(fmtClock(NaN)).toBe('0:00');
    expect(fmtClock(-5)).toBe('0:00');
  });
});
