import { describe, expect, test, vi } from 'vitest';
import { createMissionStore, newMission, syncAutoTakeoff } from '../../src/ui/state';
import { defaultParams } from '../../src/mission/area';
import type { LngLat } from '../../src/mission/types';

describe('newMission', () => {
  test('padrões do modo, nome com data, id único', () => {
    const m = newMission('area', new Date(2026, 11, 21, 9, 5));
    expect(m.name).toBe('Missão 21/12/2026 09:05');
    expect(m.mode).toBe('area');
    expect(m.params).toEqual(defaultParams('area'));
    expect(m.polygon).toBeNull();
    expect(m.orbit).toBeNull();
    expect(m.takeoff).toBeNull();
    expect(m.waypoints).toEqual([]);
    expect(m.id).not.toBe(newMission().id);
    expect(newMission('gradeDupla').params.gimbalPitchDeg).toBe(-60);
  });
});

describe('createMissionStore', () => {
  test('update é imutável, marca updatedAt e avisa', () => {
    const m0 = { ...newMission(), updatedAt: 1 };
    const s = createMissionStore(m0);
    const cb = vi.fn();
    s.onMissionChange(cb);
    s.update((m) => ({ ...m, params: { ...m.params, speedMs: 3.5 } }));
    expect(m0.params.speedMs).toBe(4); // padrão da área: 4,0 m/s (fotos a cada 2 s)
    expect(s.get().params.speedMs).toBe(3.5);
    expect(s.get().updatedAt).toBeGreaterThan(1);
    expect(cb).toHaveBeenCalledTimes(1);
    expect(cb).toHaveBeenCalledWith(s.get());
  });
  test('replace troca a missão e avisa; cancelar inscrição para os avisos', () => {
    const s = createMissionStore(newMission());
    const cb = vi.fn();
    const off = s.onMissionChange(cb);
    const other = newMission('orbita');
    s.replace(other);
    expect(s.get()).toMatchObject({ id: other.id, mode: 'orbita' });
    expect(cb).toHaveBeenCalledWith(s.get());
    off();
    s.replace(newMission());
    expect(cb).toHaveBeenCalledTimes(1);
  });
  test('update que devolve a mesma missão não avisa', () => {
    const s = createMissionStore(newMission());
    const cb = vi.fn();
    s.onMissionChange(cb);
    s.update((m) => m);
    expect(cb).not.toHaveBeenCalled();
  });
});

describe('missionAnchor', () => {
  test('decolagem, senão a geometria do modo, senão null', async () => {
    const { missionAnchor } = await import('../../src/ui/state');
    const m = newMission('area');
    expect(missionAnchor(m)).toBeNull();
    expect(missionAnchor({ ...m, polygon: [[1, 2], [3, 4], [5, 6]] })).toEqual([1, 2]);
    expect(missionAnchor({ ...m, mode: 'orbita', orbit: { center: [7, 8], radiusM: 30, points: 24, extraRingAltitudesM: [] } })).toEqual([7, 8]);
    expect(missionAnchor({ ...m, mode: 'waypoints', waypoints: [{ pos: [9, 10], altitudeM: 48, actions: [] }] })).toEqual([9, 10]);
    expect(missionAnchor({ ...m, takeoff: [0, 1], polygon: [[1, 2], [3, 4], [5, 6]] })).toEqual([0, 1]);
  });
});

describe('decolagem automática', () => {
  const poly1: LngLat[] = [[1, 1], [1, 2], [2, 2]];
  const poly2: LngLat[] = [[5, 5], [5, 6], [6, 6]];
  test('primeira geometria marca a decolagem no 1º vértice (automática)', () => {
    const s = createMissionStore(newMission('area'));
    s.update((m) => ({ ...m, polygon: poly1 }));
    expect(s.get().takeoff).toEqual([1, 1]);
    expect(s.get().takeoffAuto).toBe(true);
  });
  test('redesenhar a área move a decolagem automática (null enquanto não há área)', () => {
    const s = createMissionStore(newMission('area'));
    s.update((m) => ({ ...m, polygon: poly1 }));
    s.update((m) => ({ ...m, polygon: null }));
    expect(s.get().takeoff).toBeNull();
    s.update((m) => ({ ...m, polygon: poly2 }));
    expect(s.get().takeoff).toEqual([5, 5]);
  });
  test('decolagem marcada pelo usuário (arrastada/GPS) sobrevive ao redesenho e à troca de modo', () => {
    const s = createMissionStore(newMission('area'));
    s.update((m) => ({ ...m, polygon: poly1 }));
    s.update((m) => ({ ...m, takeoff: [9, 9], takeoffAuto: false }));
    s.update((m) => ({ ...m, polygon: null }));
    s.update((m) => ({ ...m, polygon: poly2 }));
    s.update((m) => ({ ...m, mode: 'waypoints' }));
    expect(s.get().takeoff).toEqual([9, 9]);
    expect(s.get().takeoffAuto).toBe(false);
  });
  test('trocar de modo move a decolagem automática para a geometria do novo modo', () => {
    const s = createMissionStore(newMission('area'));
    s.update((m) => ({ ...m, polygon: poly1 }));
    s.update((m) => ({ ...m, mode: 'orbita' }));
    expect(s.get().takeoff).toBeNull();
    s.update((m) => ({ ...m, orbit: { center: [3, 3], radiusM: 30, points: 24, extraRingAltitudesM: [] } }));
    expect(s.get().takeoff).toEqual([3, 3]);
    s.update((m) => ({ ...m, mode: 'waypoints', waypoints: [{ pos: [4, 4], altitudeM: 48, actions: [] }] }));
    expect(s.get().takeoff).toEqual([4, 4]);
    s.update((m) => ({ ...m, mode: 'gradeDupla' }));
    expect(s.get().takeoff).toEqual([1, 1]);
  });
  test('missão antiga com decolagem e sem takeoffAuto: tratada como do usuário (não move)', () => {
    const s = createMissionStore({ ...newMission('area'), polygon: poly1, takeoff: [8, 8] });
    s.update((m) => ({ ...m, polygon: poly2 }));
    expect(s.get().takeoff).toEqual([8, 8]);
  });
});

describe('replace aplica a decolagem automática', () => {
  const poly: LngLat[] = [[1, 1], [1, 2], [2, 2]];
  test('missão aberta com takeoffAuto e decolagem desatualizada é corrigida na hora', () => {
    const s = createMissionStore(newMission('area'));
    s.replace({ ...newMission('area'), polygon: poly, takeoff: [9, 9], takeoffAuto: true });
    expect(s.get().takeoff).toEqual([1, 1]);
    expect(s.get().takeoffAuto).toBe(true);
  });
  test('decolagem do usuário (takeoffAuto false) não é movida', () => {
    const s = createMissionStore(newMission('area'));
    s.replace({ ...newMission('area'), polygon: poly, takeoff: [9, 9], takeoffAuto: false });
    expect(s.get().takeoff).toEqual([9, 9]);
  });
  test('importada com decolagem null e takeoffAuto false → vira automática (no 1º ponto)', () => {
    const s = createMissionStore(newMission('area'));
    s.replace({ ...newMission('area'), polygon: poly, takeoff: null, takeoffAuto: false });
    expect(s.get().takeoff).toEqual([1, 1]);
    expect(s.get().takeoffAuto).toBe(true);
  });
  test('missão inicial (aberta ao iniciar o app) também passa pela decolagem automática', () => {
    const s = createMissionStore({ ...newMission('area'), polygon: poly, takeoff: null, takeoffAuto: false });
    expect(s.get().takeoff).toEqual([1, 1]);
    expect(s.get().takeoffAuto).toBe(true);
  });
  test('syncAutoTakeoff: decolagem null nunca fica presa como "do usuário"', () => {
    expect(syncAutoTakeoff({ ...newMission('area'), polygon: poly, takeoff: null, takeoffAuto: false })).toMatchObject({ takeoff: [1, 1], takeoffAuto: true });
  });
  test('replace não mexe em updatedAt', () => {
    const s = createMissionStore(newMission('area'));
    const m = { ...newMission('area'), polygon: poly, takeoff: [9, 9] as LngLat, takeoffAuto: true, updatedAt: 42 };
    s.replace(m);
    expect(s.get().updatedAt).toBe(42);
  });
});
