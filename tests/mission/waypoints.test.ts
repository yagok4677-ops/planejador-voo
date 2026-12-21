import { describe, expect, test } from 'vitest';
import { defaultParams } from '../../src/mission/area';
import { buildWaypoints } from '../../src/mission/waypoints';
import { t } from '../../src/i18n/pt';
import type { LngLat, Mission } from '../../src/mission/types';

const c: LngLat = [-44.2, -2.55];
const c2: LngLat = [-44.199, -2.55];
const p = defaultParams('waypoints');
type Wps = Mission['waypoints'];
const wp = (actions: Wps[number]['actions'], altitudeM = 30, pos: LngLat = c): Wps[number] => ({ pos, altitudeM, actions });
function ok(r: ReturnType<typeof buildWaypoints>) {
  if (!r.ok) throw new Error(r.error);
  return r.path;
}

describe('buildWaypoints', () => {
  test('vazio → erro', () => expect(buildWaypoints([], p)).toEqual({ ok: false, error: t.erroSemPontos }));
  test('1 ponto → erro (mínimo 2)', () => {
    const r = buildWaypoints([wp([])], p);
    expect(r).toEqual({ ok: false, error: t.erroSemPontos });
    expect(t.erroSemPontos).toMatch(/2/);
  });
  test('ações preservadas', () => {
    const path = ok(buildWaypoints([wp([{ type: 'esperar', value: 3 }]), wp([], 40, c2)], p));
    expect(path.points[0].actions[0]).toEqual({ type: 'esperar', value: 3 });
    expect(path.points[1].altitudeM).toBe(40);
    expect(path.points[1].pos).toEqual(c2);
    expect(path.photoIntervalM).toBeNull();
  });
  test('copia só type e value das ações (sem campos extras, sem alias)', () => {
    const src = { type: 'esperar', value: 3, extra: 'x' } as unknown as Wps[number]['actions'][number];
    const path = ok(buildWaypoints([wp([src, { type: 'foto' }]), wp([], 40, c2)], p));
    expect(path.points[0].actions[0]).toEqual({ type: 'esperar', value: 3 });
    expect(path.points[0].actions[0]).not.toBe(src);
    expect(Object.keys(path.points[0].actions[1])).toEqual(['type']);
  });
  test('heading null sem girar; gimbal padrão sem inclinarCamera', () => {
    const pt = ok(buildWaypoints([wp([{ type: 'foto' }]), wp([])], p)).points[0];
    expect(pt.headingDeg).toBeNull();
    expect(pt.gimbalPitchDeg).toBe(-90);
  });
  test('girar define heading (último vence, normalizado)', () => {
    const pts = ok(buildWaypoints([wp([{ type: 'girar', value: 90 }, { type: 'girar', value: -90 }]), wp([{ type: 'girar', value: 450 }])], p)).points;
    expect(pts[0].headingDeg).toBe(270);
    expect(pts[1].headingDeg).toBe(90);
  });
  test('inclinarCamera define gimbal (último vence)', () => {
    const pts = ok(buildWaypoints([wp([{ type: 'inclinarCamera', value: -45 }, { type: 'inclinarCamera', value: -10 }]), wp([])], p)).points;
    expect(pts[0].gimbalPitchDeg).toBe(-10);
    expect(pts[1].gimbalPitchDeg).toBe(-90);
  });
  test('ações são cópia profunda', () => {
    const input = [wp([{ type: 'esperar', value: 3 }]), wp([])];
    const path = ok(buildWaypoints(input, p));
    expect(path.points[0].actions).not.toBe(input[0].actions);
    expect(path.points[0].actions[0]).not.toBe(input[0].actions[0]);
    path.points[0].actions[0].value = 99;
    expect(input[0].actions[0].value).toBe(3);
  });
  test('altura inválida → erro', () => {
    for (const a of [0, -1, NaN, Infinity]) {
      expect(buildWaypoints([wp([], a), wp([])], p)).toEqual({ ok: false, error: t.erroAltitudePonto });
    }
  });
  test('ações inválidas → erro citando o ponto', () => {
    const bad: Wps[number]['actions'][] = [
      [{ type: 'girar' }],
      [{ type: 'girar', value: NaN }],
      [{ type: 'inclinarCamera', value: 10 }],
      [{ type: 'inclinarCamera', value: -91 }],
      [{ type: 'inclinarCamera' }],
      [{ type: 'esperar', value: 0 }],
      [{ type: 'esperar', value: 301 }],
      [{ type: 'esperar' }],
      [{ type: 'foto', value: 1 }],
      [{ type: 'iniciarGravacao', value: 1 }],
      [{ type: 'pararGravacao', value: 0 }],
      [{ type: 'voar' as never }],
    ];
    for (const actions of bad) {
      expect(buildWaypoints([wp([]), wp(actions)], p)).toEqual({ ok: false, error: t.erroAcaoInvalidaNoPonto(2) });
    }
    expect(t.erroAcaoInvalidaNoPonto(2)).toContain('2');
  });
  test('limites válidos', () => {
    const acts: Wps[number]['actions'] = [
      { type: 'inclinarCamera', value: -90 }, { type: 'inclinarCamera', value: 0 },
      { type: 'esperar', value: 300 }, { type: 'esperar', value: 0.5 },
      { type: 'iniciarGravacao' }, { type: 'pararGravacao' }, { type: 'foto' },
    ];
    expect(buildWaypoints([wp(acts), wp([])], p).ok).toBe(true);
  });
  test('posição inválida não lança', () => {
    expect(buildWaypoints([wp([], 30, [NaN, 0]), wp([])], p).ok).toBe(false);
  });
});
