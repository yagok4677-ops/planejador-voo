import { defaultParams } from '../../src/mission/area';
import type { LngLat, Mission, MissionMode } from '../../src/mission/types';
import { quadradoDeLado } from '../helpers/geo';

export const CENTER: LngLat = [-44.2, -2.55];

export function missionOf(mode: MissionMode, over: Partial<Mission> = {}): Mission {
  const base: Mission = {
    id: `m-${mode}`,
    name: `Teste ${mode}`,
    mode,
    updatedAt: 1,
    takeoff: [CENTER[0] - 0.0005, CENTER[1] - 0.0005],
    takeoffAuto: false,
    polygon: null,
    orbit: null,
    waypoints: [],
    params: defaultParams(mode),
  };
  if (mode === 'area' || mode === 'gradeDupla') base.polygon = quadradoDeLado(200, CENTER);
  if (mode === 'orbita') base.orbit = { center: CENTER, radiusM: 40, points: 12, extraRingAltitudesM: [70] };
  if (mode === 'waypoints') {
    base.waypoints = [
      { pos: [CENTER[0], CENTER[1]], altitudeM: 40, actions: [{ type: 'inclinarCamera', value: -45 }, { type: 'foto' }] },
      { pos: [CENTER[0] + 0.001, CENTER[1]], altitudeM: 55.5, actions: [{ type: 'esperar', value: 3 }, { type: 'girar', value: 270 }] },
      { pos: [CENTER[0] + 0.001, CENTER[1] + 0.001], altitudeM: 60, actions: [{ type: 'iniciarGravacao' }] },
      { pos: [CENTER[0], CENTER[1] + 0.001], altitudeM: 45.25, actions: [{ type: 'pararGravacao' }, { type: 'foto' }] },
    ];
  }
  return { ...base, ...over };
}
