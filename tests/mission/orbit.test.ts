import { describe, expect, test } from 'vitest';
import { defaultParams } from '../../src/mission/area';
import { buildOrbit } from '../../src/mission/orbit';
import { t } from '../../src/i18n/pt';
import type { LngLat } from '../../src/mission/types';
import { distM } from '../helpers/geo';

const c: LngLat = [-44.2, -2.55];
const p = defaultParams('orbita');
const orb = (o: Partial<{ radiusM: number; points: number; extraRingAltitudesM: number[] }> = {}) => ({
  center: c, radiusM: 50, points: 36, extraRingAltitudesM: [] as number[], ...o,
});
function ok(r: ReturnType<typeof buildOrbit>) {
  if (!r.ok) throw new Error(r.error);
  return r.path;
}
const bearing = (from: LngLat, to: LngLat) => {
  const dx = (to[0] - from[0]) * Math.cos((from[1] * Math.PI) / 180);
  const dy = to[1] - from[1];
  return ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360;
};
const angDiff = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

describe('buildOrbit', () => {
  test('pontos no raio', () => {
    ok(buildOrbit(orb(), p)).points.forEach((pt) => expect(distM(pt.pos, c)).toBeCloseTo(50, 0));
  });
  test('36 pontos por padrão, altura, gimbal, ação foto, sem intervalo', () => {
    const path = ok(buildOrbit(orb(), p));
    expect(path.points).toHaveLength(36);
    expect(path.photoIntervalM).toBeNull();
    for (const pt of path.points) {
      expect(pt.altitudeM).toBe(40);
      expect(pt.gimbalPitchDeg).toBe(-30);
      expect(pt.actions).toEqual([{ type: 'foto' }]);
    }
  });
  test('ações não são compartilhadas entre pontos', () => {
    const pts = ok(buildOrbit(orb(), p)).points;
    expect(pts[0].actions).not.toBe(pts[1].actions);
    expect(pts[0].actions[0]).not.toBe(pts[1].actions[0]);
  });
  test('primeiro ponto ao norte do centro', () => {
    const first = ok(buildOrbit(orb(), p)).points[0];
    expect(first.pos[1]).toBeGreaterThan(c[1]);
    expect(first.pos[0]).toBeCloseTo(c[0], 6);
    expect(first.headingDeg).toBeCloseTo(180, 1);
  });
  test('sentido horário: azimutes crescem em passos de 360/pontos', () => {
    const pts = ok(buildOrbit(orb({ points: 12 }), p)).points;
    pts.forEach((pt, i) => expect(angDiff(bearing(c, pt.pos), i * 30)).toBeLessThan(0.1));
  });
  test('ponto a leste mira oeste', () => {
    const pts = ok(buildOrbit(orb(), p)).points; // 36 pts => índice 9 = 90°
    expect(angDiff(bearing(c, pts[9].pos), 90)).toBeLessThan(0.1);
    expect(pts[9].headingDeg).toBeCloseTo(270, 0);
  });
  test('heading em [0,360) e aponta para o centro', () => {
    for (const pt of ok(buildOrbit(orb(), p)).points) {
      expect(pt.headingDeg!).toBeGreaterThanOrEqual(0);
      expect(pt.headingDeg!).toBeLessThan(360);
      expect(angDiff(pt.headingDeg!, bearing(pt.pos, c))).toBeLessThan(0.1);
    }
  });
  test('2 anéis → 72 pontos, 2º anel na altura extra, mesmo azimute inicial', () => {
    const pts = ok(buildOrbit(orb({ extraRingAltitudesM: [70] }), p)).points;
    expect(pts).toHaveLength(72);
    expect(pts[35].altitudeM).toBe(40);
    expect(pts[36].altitudeM).toBe(70);
    expect(pts[36].pos[0]).toBeCloseTo(pts[0].pos[0], 9);
    expect(pts[36].pos[1]).toBeCloseTo(pts[0].pos[1], 9);
  });
  test('3 anéis em ordem', () => {
    const pts = ok(buildOrbit(orb({ points: 4, extraRingAltitudesM: [60, 80] }), p)).points;
    expect(pts.map((x) => x.altitudeM)).toEqual([40, 40, 40, 40, 60, 60, 60, 60, 80, 80, 80, 80]);
  });
  test('raio < 5 m → erro', () => {
    expect(buildOrbit(orb({ radiusM: 2 }), p)).toEqual({ ok: false, error: t.erroRaioOrbita });
    expect(buildOrbit(orb({ radiusM: NaN }), p)).toEqual({ ok: false, error: t.erroRaioOrbita });
    expect(buildOrbit(orb({ radiusM: 5 }), p).ok).toBe(true);
  });
  test('pontos < 3 ou não inteiro → erro', () => {
    for (const n of [2, 0, -3, 3.5, NaN]) {
      expect(buildOrbit(orb({ points: n }), p)).toEqual({ ok: false, error: t.erroPontosOrbita });
    }
    expect(buildOrbit(orb({ points: 3 }), p).ok).toBe(true);
  });
  test('altura inválida (principal ou anel extra) → erro', () => {
    for (const a of [0, -5, NaN, Infinity]) {
      expect(buildOrbit(orb(), { ...p, altitudeM: a })).toEqual({ ok: false, error: t.erroAltitudePonto });
      expect(buildOrbit(orb({ extraRingAltitudesM: [a] }), p)).toEqual({ ok: false, error: t.erroAltitudePonto });
    }
  });
  test('centro inválido não lança', () => {
    expect(buildOrbit({ ...orb(), center: [NaN, 0] }, p).ok).toBe(false);
  });
});
