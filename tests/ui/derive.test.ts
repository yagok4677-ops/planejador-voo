import { describe, expect, test } from 'vitest';
import { deriveView } from '../../src/ui/derive';
import { newMission } from '../../src/ui/state';
import { buildArea } from '../../src/mission/area';
import { missionStats } from '../../src/mission/stats';
import { t } from '../../src/i18n/pt';
import { quadradoDeLado } from '../helpers/geo';
import type { LngLat, Mission } from '../../src/mission/types';

const c: LngLat = [-44.2, -2.55];
const area = (sideM: number, extra: Partial<Mission> = {}): Mission => ({ ...newMission('area'), polygon: quadradoDeLado(sideM, c), ...extra });

describe('deriveView', () => {
  test('quadrado de 100 m: estatísticas iguais às da Tarefa 5, 1 parte', () => {
    const m = area(100);
    const v = deriveView(m);
    if (!v.ok) throw new Error(v.error);
    const r = buildArea(m.polygon!, m.params);
    if (!r.ok) throw new Error(r.error);
    expect(v.stats).toEqual(missionStats(r.path, m.params, m.polygon));
    expect(v.parts).toHaveLength(1);
    expect(v.batteries).toBe(1);
    expect(v.partMinutes[0]).toBeCloseTo(v.stats.minutes, 6);
    expect(v.budgetWarnings).toEqual([]);
  });
  test('sem polígono → erro em pt', () => {
    expect(deriveView(newMission('area'))).toEqual({ ok: false, error: t.erroSemPoligono });
  });
  test('velocidade acima de 10 → erro', () => {
    const m = area(100);
    expect(deriveView({ ...m, params: { ...m.params, speedMs: 12 } })).toEqual({ ok: false, error: t.erroVelocidadeMax });
  });
  test('área grande: baterias = número de partes, minutos por parte', () => {
    const m = area(1000);
    const v = deriveView(m);
    if (!v.ok) throw new Error(v.error);
    expect(v.parts.length).toBeGreaterThan(1);
    expect(v.batteries).toBe(v.parts.length);
    expect(v.partMinutes).toHaveLength(v.parts.length);
    for (const min of v.partMinutes) expect(min).toBeLessThanOrEqual(20 + 1e-6);
  });
  test('decolagem entra nas estatísticas e nos minutos das partes', () => {
    const sem = deriveView(area(100));
    const com = deriveView(area(100, { takeoff: [c[0] + 0.005, c[1]] }));
    if (!sem.ok || !com.ok) throw new Error('falhou');
    expect(com.stats.lengthM).toBeGreaterThan(sem.stats.lengthM + 1000);
    expect(com.partMinutes[0]).toBeGreaterThan(sem.partMinutes[0]);
  });
  test('decolagem a mais de 500 m do 1º ponto da rota → distância no aviso; 400 m não', () => {
    const m = area(100);
    const r = buildArea(m.polygon!, m.params);
    if (!r.ok) throw new Error(r.error);
    const first = r.path.points[0].pos;
    const north = (metres: number): LngLat => [first[0], first[1] + metres / 111_195];
    const far = deriveView({ ...m, takeoff: north(600) });
    const near = deriveView({ ...m, takeoff: north(400) });
    if (!far.ok || !near.ok) throw new Error('falhou');
    expect(far.takeoffFarM).toBeGreaterThan(590);
    expect(far.takeoffFarM).toBeLessThan(610);
    expect(near.takeoffFarM).toBeNull();
    expect(deriveView(m)).toMatchObject({ takeoffFarM: null });
  });
});
