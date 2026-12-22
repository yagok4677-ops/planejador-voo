import { describe, expect, test } from 'vitest';
import { missionStats, partMinutes } from '../../src/mission/stats';
import { buildArea, defaultParams } from '../../src/mission/area';
import { gsdCmPerPx } from '../../src/calc/photogrammetry';
import { distM, quadradoDeLado } from '../helpers/geo';
import type { FlightPath, FlightPoint, LngLat } from '../../src/mission/types';

const c: LngLat = [-44.2, -2.55];
const p = { ...defaultParams('area'), speedMs: 5 };
const fp = (pos: LngLat, actions: FlightPoint['actions'] = []): FlightPoint => ({ pos, altitudeM: 48, headingDeg: null, gimbalPitchDeg: -90, actions });
/** Ponto a `eastM` metros a leste de c (aprox.). */
const east = (eastM: number): LngLat => [c[0] + eastM / (111319.49 * Math.cos((c[1] * Math.PI) / 180)), c[1]];

describe('missionStats', () => {
  test('quadrado 100 m: ~690 m, ~2,3 min, área ~10000 m²', () => {
    const poly = quadradoDeLado(100, c);
    const r = buildArea(poly, p);
    if (!r.ok) throw new Error(r.error);
    const s = missionStats(r.path, p, poly);
    expect(s.lengthM).toBeGreaterThan(500);
    expect(s.lengthM).toBeLessThan(900);
    expect(s.minutes).toBeCloseTo(s.lengthM / 5 / 60, 6);
    expect(s.areaM2).toBeGreaterThan(9900);
    expect(s.areaM2).toBeLessThan(10100);
    expect(s.gsdCm).toBeCloseTo(gsdCmPerPx(p.altitudeM), 9);
    // +1 = foto no ponto inicial
    expect(s.photos).toBe(Math.ceil(s.lengthM / r.path.photoIntervalM!) + 1);
  });
  test('sem polígono → areaM2 null', () => {
    const path: FlightPath = { points: [fp(c), fp(east(100))], photoIntervalM: null };
    expect(missionStats(path, p, null).areaM2).toBeNull();
  });
  test('fotos por ação contam; sem intervalo, só ações', () => {
    const path: FlightPath = { points: [fp(c, [{ type: 'foto' }]), fp(east(100), [{ type: 'foto' }, { type: 'girar', value: 90 }])], photoIntervalM: null };
    expect(missionStats(path, p, null).photos).toBe(2);
  });
  test('intervalo + ações somam', () => {
    const path: FlightPath = { points: [fp(c, [{ type: 'foto' }]), fp(east(100))], photoIntervalM: 10 };
    const s = missionStats(path, p, null);
    expect(s.photos).toBe(Math.ceil(s.lengthM / 10) + 1 + 1);
  });
  test('esperar soma ao tempo', () => {
    const path: FlightPath = { points: [fp(c, [{ type: 'esperar', value: 30 }]), fp(east(100), [{ type: 'esperar', value: 30 }])], photoIntervalM: null };
    const s = missionStats(path, p, null);
    expect(s.minutes).toBeCloseTo(s.lengthM / 5 / 60 + 1, 6);
  });
  test('decolagem soma os trechos de ida e volta, mas não as fotos por intervalo', () => {
    const path: FlightPath = { points: [fp(east(100)), fp(east(200))], photoIntervalM: 10 };
    const sem = missionStats(path, p, null);
    const com = missionStats(path, p, null, c);
    expect(com.lengthM).toBeCloseTo(sem.lengthM + distM(c, east(100)) + distM(east(200), c), 6);
    expect(com.photos).toBe(sem.photos);
    expect(com.minutes).toBeGreaterThan(sem.minutes);
  });
  test('não calcula baterias (a interface usa o número de partes da divisão)', () => {
    const path: FlightPath = { points: [fp(c), fp(east(9000))], photoIntervalM: null };
    expect('batteries' in missionStats(path, p, null)).toBe(false);
  });
  test('decolagem: tempo inclui subida e descida verticais a climbMs (3 m/s)', () => {
    const path: FlightPath = { points: [fp(east(100)), fp(east(200))], photoIntervalM: null };
    const com = missionStats(path, p, null, c);
    expect(com.minutes * 60).toBeCloseTo(com.lengthM / 5 + (48 + 48) / 3, 3);
  });
  test('troca de altura entre pontos conta a subida (modelo max(horizontal, vertical))', () => {
    const hi = { ...fp(east(101)), altitudeM: 78 };
    const path: FlightPath = { points: [fp(c), fp(east(100)), hi], photoIntervalM: null };
    expect(missionStats(path, p, null).minutes * 60).toBeCloseTo(100 / 5 + 30 / 3, 1);
  });
  test('altura inválida não lança', () => {
    const path: FlightPath = { points: [fp(c), fp(east(10))], photoIntervalM: null };
    expect(() => missionStats(path, { ...p, altitudeM: 0 }, null)).not.toThrow();
  });
  test('partMinutes = tempo da parte sem decolagem (com subidas entre pontos)', () => {
    const path: FlightPath = { points: [fp(c, [{ type: 'esperar', value: 60 }]), fp(east(300))], photoIntervalM: null };
    expect(partMinutes(path, p)).toBeCloseTo(300 / 5 / 60 + 1, 2);
  });
});
