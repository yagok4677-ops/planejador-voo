import { expect, test } from 'vitest';
import { MINI5PRO } from '../../src/drone/mini5pro';

test('perfil', () => {
  expect(MINI5PRO.maxAltitudeM).toBe(120);
  expect(MINI5PRO.focalMm).toBe(8.8);
  expect(MINI5PRO.minAglM).toBe(15);
});
