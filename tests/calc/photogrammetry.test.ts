import { describe, expect, test } from 'vitest';
import { footprintM, gsdCmPerPx, lineSpacingM, photoSpacingM } from '../../src/calc/photogrammetry';
import { t } from '../../src/i18n/pt';

describe('fotogrametria Mini 5 Pro', () => {
  test('GSD a 48 m', () => expect(gsdCmPerPx(48)).toBeCloseTo(0.879, 3));
  test('área no chão a 48 m', () => expect(footprintM(48)).toEqual({ acrossM: 72, alongM: 48 }));
  test('espaçamentos 83/75 a 48 m', () => {
    expect(photoSpacingM(48, 83)).toBeCloseTo(8.16, 2);
    expect(lineSpacingM(48, 75)).toBeCloseTo(18, 6);
  });
  test('sobreposição fora de 0–95% lança erro em português', () => {
    expect(() => lineSpacingM(48, 99)).toThrow(t.erroSobreposicao);
    expect(() => photoSpacingM(48, -1)).toThrow(t.erroSobreposicao);
    expect(() => lineSpacingM(48, NaN)).toThrow(t.erroSobreposicao);
  });
  test('limites 0 e 95 são válidos', () => {
    expect(lineSpacingM(48, 0)).toBeCloseTo(72, 6);
    expect(photoSpacingM(48, 95)).toBeCloseTo(2.4, 6);
  });
  test('altitude <= 0 ou inválida lança erro em português', () => {
    expect(() => gsdCmPerPx(0)).toThrow(t.erroAltitude);
    expect(() => footprintM(-5)).toThrow(t.erroAltitude);
    expect(() => lineSpacingM(0, 75)).toThrow(t.erroAltitude);
    expect(() => photoSpacingM(NaN, 75)).toThrow(t.erroAltitude);
  });
  test('aceita outra câmera', () => {
    const cam = { sensorWidthMm: 6, sensorHeightMm: 4, focalMm: 4, imageWidthPx: 4000, imageHeightPx: 3000 };
    expect(footprintM(10, cam)).toEqual({ acrossM: 15, alongM: 10 });
  });
});
