import { describe, expect, test } from 'vitest';
import { splitPath } from '../../src/mission/split';
import { partMinutes } from '../../src/mission/stats';
import { defaultParams } from '../../src/mission/area';
import type { FlightPath, FlightPoint, LngLat } from '../../src/mission/types';

const c: LngLat = [-44.2, -2.55];
const p = { ...defaultParams('area'), speedMs: 5 };
const M_PER_DEG_LON = 111319.49 * Math.cos((c[1] * Math.PI) / 180);
const pt = (eastM: number, actions: FlightPoint['actions'] = []): FlightPoint => ({
  pos: [c[0] + eastM / M_PER_DEG_LON, c[1]], altitudeM: 48, headingDeg: null, gimbalPitchDeg: -90, actions,
});
/** n pontos espaçados de stepM metros. */
const line = (n: number, stepM: number, interval: number | null = 10): FlightPath => ({
  points: Array.from({ length: n }, (_, i) => pt(i * stepM)), photoIntervalM: interval,
});
const cam = { batteryMinutes: 20, maxWaypoints: 200 };

describe('splitPath', () => {
  test('missão pequena → 1 parte', () => {
    const parts = splitPath(line(10, 50), p);
    expect(parts).toHaveLength(1);
    expect(parts[0].points).toHaveLength(10);
  });
  test('divide por bateria: 9000 m a 5 m/s = 30 min → 2 partes ≤ 20 min', () => {
    const parts = splitPath(line(91, 100), p);
    expect(parts).toHaveLength(2);
    for (const part of parts) expect(partMinutes(part, p)).toBeLessThanOrEqual(20 + 1e-9);
  });
  test('divide por maxWaypoints: 450 pontos, limite 200 → 3 partes', () => {
    const parts = splitPath(line(450, 1), p);
    expect(parts).toHaveLength(3);
    for (const part of parts) expect(part.points.length).toBeLessThanOrEqual(200);
  });
  test('ponto de fronteira duplicado entre partes consecutivas', () => {
    const parts = splitPath(line(450, 1), p);
    for (let i = 1; i < parts.length; i++) {
      expect(parts[i].points[0]).toEqual(parts[i - 1].points[parts[i - 1].points.length - 1]);
    }
  });
  test('concatenar partes (sem fronteiras duplicadas) = caminho original', () => {
    const orig = line(450, 1);
    const parts = splitPath(orig, p);
    const joined = parts.flatMap((part, i) => (i === 0 ? part.points : part.points.slice(1)));
    expect(joined).toEqual(orig.points);
  });
  test('cada parte mantém photoIntervalM', () => {
    for (const part of splitPath(line(450, 1, 7), p)) expect(part.photoIntervalM).toBe(7);
    for (const part of splitPath(line(450, 1, null), p)) expect(part.photoIntervalM).toBeNull();
  });
  test('cam injetável com limites pequenos', () => {
    const parts = splitPath(line(10, 1), p, { batteryMinutes: 20, maxWaypoints: 4 });
    expect(parts).toHaveLength(3); // 4 + 3 novos + 3 novos = 10
    expect(parts.every((x) => x.points.length <= 4)).toBe(true);
  });
  test('bateria injetável: 1 min a 5 m/s = 300 m', () => {
    const parts = splitPath(line(21, 50), p, { batteryMinutes: 1, maxWaypoints: 200 });
    expect(parts.length).toBeGreaterThan(1);
    for (const part of parts) expect(partMinutes(part, p)).toBeLessThanOrEqual(1 + 1e-9);
  });
  test('esperar conta no tempo da parte', () => {
    const path: FlightPath = { points: [pt(0, [{ type: 'esperar', value: 600 }]), pt(10), pt(20, [{ type: 'esperar', value: 600 }]), pt(30)], photoIntervalM: null };
    const parts = splitPath(path, p, { batteryMinutes: 15, maxWaypoints: 200 });
    expect(parts.length).toBeGreaterThan(1);
  });
  test('segmento único gigante termina, partes com ≥ 2 pontos', () => {
    const path: FlightPath = { points: [pt(0), pt(30000), pt(30100)], photoIntervalM: null };
    const parts = splitPath(path, p);
    expect(parts.length).toBeGreaterThanOrEqual(1);
    for (const part of parts) expect(part.points.length).toBeGreaterThanOrEqual(2);
    const joined = parts.flatMap((x, i) => (i === 0 ? x.points : x.points.slice(1)));
    expect(joined).toEqual(path.points);
  });
  test('nunca devolve parte vazia', () => {
    for (const path of [line(2, 100000), line(3, 1)]) {
      for (const part of splitPath(path, p, { batteryMinutes: 1, maxWaypoints: 2 })) expect(part.points.length).toBeGreaterThanOrEqual(2);
    }
  });
  test('caminho vazio ou de 1 ponto → 1 parte, sem lançar', () => {
    expect(splitPath({ points: [], photoIntervalM: null }, p)).toHaveLength(1);
    expect(splitPath(line(1, 1), p)).toHaveLength(1);
  });
  test('não altera o caminho original', () => {
    const orig = line(450, 1);
    const snap = JSON.stringify(orig);
    splitPath(orig, p);
    expect(JSON.stringify(orig)).toBe(snap);
  });
  void cam;
});
