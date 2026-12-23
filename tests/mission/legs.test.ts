import { describe, expect, test } from 'vitest';
import { partSeconds, routeSeconds, segmentSeconds, takeoffLegsSeconds, transitSpeedMs } from '../../src/mission/legs';
import { MINI5PRO } from '../../src/drone/mini5pro';
import { distM } from '../helpers/geo';
import type { FlightPath, FlightPoint, LngLat } from '../../src/mission/types';

const c: LngLat = [-44.2, -2.55];
const M_PER_DEG_LON = 111319.49 * Math.cos((c[1] * Math.PI) / 180);
const at = (eastM: number): LngLat => [c[0] + eastM / M_PER_DEG_LON, c[1]];
const pt = (eastM: number, altitudeM = 48, actions: FlightPoint['actions'] = []): FlightPoint => ({
  pos: at(eastM), altitudeM, headingDeg: null, gimbalPitchDeg: -90, actions,
});
const path = (...pts: FlightPoint[]): FlightPath => ({ points: pts, photoIntervalM: null });

describe('MINI5PRO.climbMs', () => {
  test('velocidade vertical do modelo = 3 m/s (a confirmar em campo)', () => {
    expect(MINI5PRO.climbMs).toBe(3);
  });
});

describe('segmentSeconds: max(horizontal ÷ velocidade, |Δaltura| ÷ subida)', () => {
  test('trecho plano: só o horizontal', () => {
    expect(segmentSeconds(100, 0, 5, 3)).toBeCloseTo(20, 9);
  });
  test('subida maior que o horizontal cobre: vale a subida', () => {
    expect(segmentSeconds(10, 30, 5, 3)).toBeCloseTo(10, 9);
    expect(segmentSeconds(10, -30, 5, 3)).toBeCloseTo(10, 9);
  });
  test('vertical puro', () => {
    expect(segmentSeconds(0, 48, 5, 3)).toBeCloseTo(16, 9);
  });
});

describe('routeSeconds / takeoffLegsSeconds / partSeconds', () => {
  test('rota com troca de altura (anel extra) conta a subida', () => {
    // 1 m na horizontal e 30 m de subida: 10 s, não 0,2 s
    const r = path(pt(0, 48), pt(100, 48), pt(101, 78));
    const h1 = distM(at(0), at(100));
    expect(routeSeconds(r.points, 5, 3)).toBeCloseTo(h1 / 5 + 10, 6);
  });
  test('esperas entram na rota', () => {
    expect(routeSeconds(path(pt(0, 48, [{ type: 'esperar', value: 7 }]), pt(100)).points, 5, 3)).toBeCloseTo(distM(at(0), at(100)) / 5 + 7, 6);
  });
  test('decolagem: sobe até a altura do 1º ponto, vai reto, volta reto e desce da altura do último', () => {
    const tk = at(-150);
    const s = takeoffLegsSeconds(tk, pt(0, 48), pt(300, 60), 5, 3);
    expect(s).toBeCloseTo(48 / 3 + distM(tk, at(0)) / 5 + distM(at(300), tk) / 5 + 60 / 3, 6);
  });
  test('partSeconds = rota + trechos de decolagem (subida e descida verticais incluídas)', () => {
    const tk = at(-150);
    const part = path(pt(0, 48), pt(300, 48));
    const route = distM(at(0), at(300)) / 5;
    expect(partSeconds(part, 5, 3, tk)).toBeCloseTo(route + 48 / 3 + distM(tk, at(0)) / 5 + distM(at(300), tk) / 5 + 48 / 3, 6);
    expect(partSeconds(part, 5, 3, null)).toBeCloseTo(route, 6);
  });
  test('ida até o 1º ponto na velocidade de trânsito do KMZ (no máx. 5 m/s); a volta na da missão', () => {
    const tk = at(-150);
    const s = takeoffLegsSeconds(tk, pt(0, 48), pt(300, 60), 8, 3);
    expect(s).toBeCloseTo(48 / 3 + distM(tk, at(0)) / 5 + distM(at(300), tk) / 8 + 60 / 3, 6);
    expect(transitSpeedMs(8)).toBe(5);
    expect(transitSpeedMs(3)).toBe(3);
  });
  test('parte vazia → 0', () => {
    expect(partSeconds(path(), 5, 3, c)).toBe(0);
  });
});
