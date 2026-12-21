import { describe, expect, test } from 'vitest';
import { buildMission } from '../../src/mission/build';
import { defaultParams } from '../../src/mission/area';
import { t } from '../../src/i18n/pt';
import { MINI5PRO } from '../../src/drone/mini5pro';
import { quadradoDeLado } from '../helpers/geo';
import type { Mission } from '../../src/mission/types';

const c: [number, number] = [-44.2, -2.55];
function mission(over: Partial<Mission> = {}): Mission {
  const mode = over.mode ?? 'area';
  return {
    id: 'm', name: 'm', mode, updatedAt: 0, takeoff: null,
    polygon: quadradoDeLado(100, c), orbit: null, waypoints: [],
    params: defaultParams(mode), ...over,
  };
}
const withParams = (m: Mission, patch: Partial<Mission['params']>): Mission => ({ ...m, params: { ...m.params, ...patch } });

describe('buildMission', () => {
  test('velocidade acima de 10 m/s → erro pt', () => {
    const m = mission();
    expect(buildMission(withParams(m, { speedMs: 12 }))).toEqual({ ok: false, error: t.erroVelocidadeMax });
  });
  test('velocidade 10 m/s é aceita', () => {
    expect(buildMission(withParams(mission(), { speedMs: 10 })).ok).toBe(true);
  });
  test('limite de missão (10) é distinto do máximo do drone', () => {
    expect(MINI5PRO.missionMaxSpeedMs).toBe(10);
  });
  test.each([0, -1, NaN, Infinity])('velocidade inválida %s → erro pt', (v) => {
    const r = buildMission(withParams(mission(), { speedMs: v }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBeTruthy();
  });
  test.each([-95, 5, NaN])('gimbal %s → erro pt', (g) => {
    expect(buildMission(withParams(mission(), { gimbalPitchDeg: g }))).toEqual({ ok: false, error: t.erroGimbal });
  });
  test('gimbal nos limites -90 e 0 é aceito', () => {
    expect(buildMission(withParams(mission(), { gimbalPitchDeg: -90 })).ok).toBe(true);
    expect(buildMission(withParams(mission(), { gimbalPitchDeg: 0 })).ok).toBe(true);
  });
  test('area e gradeDupla sem polígono → erro pt', () => {
    expect(buildMission(mission({ polygon: null }))).toEqual({ ok: false, error: t.erroSemPoligono });
    expect(buildMission(mission({ mode: 'gradeDupla', polygon: null }))).toEqual({ ok: false, error: t.erroSemPoligono });
  });
  test('orbita sem órbita → erro pt', () => {
    expect(buildMission(mission({ mode: 'orbita', orbit: null }))).toEqual({ ok: false, error: t.erroSemOrbita });
  });
  test('órbita com > 360 pontos por anel → erro pt; 360 ok', () => {
    const o = (points: number) => mission({ mode: 'orbita', orbit: { center: c, radiusM: 30, points, extraRingAltitudesM: [] } });
    expect(buildMission(o(361))).toEqual({ ok: false, error: t.erroPontosOrbitaMax });
    expect(buildMission(o(360)).ok).toBe(true);
  });
  test('despacha por modo', () => {
    const area = buildMission(mission());
    const grade = buildMission(mission({ mode: 'gradeDupla' }));
    const orb = buildMission(mission({ mode: 'orbita', orbit: { center: c, radiusM: 30, points: 8, extraRingAltitudesM: [] } }));
    const wps = buildMission(mission({
      mode: 'waypoints',
      waypoints: [
        { pos: c, altitudeM: 30, actions: [] },
        { pos: [-44.199, -2.55], altitudeM: 30, actions: [] },
      ],
    }));
    for (const r of [area, grade, orb, wps]) expect(r.ok).toBe(true);
    if (area.ok && grade.ok) expect(grade.path.points.length).toBeGreaterThan(area.path.points.length);
    if (orb.ok) expect(orb.path.points).toHaveLength(8);
  });
  test('nunca lança com missão malformada', () => {
    expect(() => buildMission({} as Mission)).not.toThrow();
    expect(buildMission({} as Mission).ok).toBe(false);
    expect(buildMission(null as unknown as Mission).ok).toBe(false);
  });
  test('modo desconhecido → erro pt', () => {
    expect(buildMission(mission({ mode: 'x' as never })).ok).toBe(false);
  });
});
