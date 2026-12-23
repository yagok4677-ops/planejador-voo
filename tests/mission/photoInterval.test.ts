import { describe, expect, test } from 'vitest';
import { cameraIntervalS, defaultAreaSpeedMs, maxSpeedForPhotosMs, PHOTO_INTERVAL_OPTIONS_S } from '../../src/mission/photoInterval';
import { defaultParams } from '../../src/mission/area';

describe('intervalo de fotos no DJI Fly', () => {
  test('opções 2 / 3 / 5 s; ausente ou inválido → 2 s', () => {
    expect([...PHOTO_INTERVAL_OPTIONS_S]).toEqual([2, 3, 5]);
    const p = defaultParams('area');
    expect(cameraIntervalS(p)).toBe(2);
    expect(cameraIntervalS({ ...p, photoIntervalS: 5 })).toBe(5);
    expect(cameraIntervalS({ ...p, photoIntervalS: undefined })).toBe(2);
    expect(cameraIntervalS({ ...p, photoIntervalS: 4 })).toBe(2);
  });
  test('velocidade máxima = distância entre fotos ÷ intervalo', () => {
    expect(maxSpeedForPhotosMs(8.16, 2)).toBeCloseTo(4.08, 9);
    expect(maxSpeedForPhotosMs(8.16, 5)).toBeCloseTo(1.632, 9);
  });
  test('velocidade padrão: min(5, espaçamento ÷ 2), para baixo em 0,1', () => {
    expect(defaultAreaSpeedMs(48, 83)).toBe(4);
    expect(defaultAreaSpeedMs(120, 70)).toBe(5);
  });
});
