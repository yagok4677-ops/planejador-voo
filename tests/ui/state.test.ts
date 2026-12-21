import { describe, expect, test, vi } from 'vitest';
import { createMissionStore, newMission } from '../../src/ui/state';
import { defaultParams } from '../../src/mission/area';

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
    expect(m0.params.speedMs).toBe(5);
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
    expect(s.get()).toBe(other);
    expect(cb).toHaveBeenCalledWith(other);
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
