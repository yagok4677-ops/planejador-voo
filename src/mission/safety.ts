import { distance } from '@turf/turf';
import { MINI5PRO } from '../drone/mini5pro';
import { partMinutes } from './stats';
import type { FlightPath, LngLat, MissionParams } from './types';

export interface HeightWarning {
  index: number;
  kind: 'acimaMax' | 'abaixoMin';
  aglM: number;
}

/**
 * Avisos de altura por ponto. Alturas são relativas à decolagem:
 * AGL = cotaDecolagem + altitudeM − cotaDoTerreno.
 * `acimaMax`: altitudeM > maxAltitudeM. `abaixoMin`: AGL < minAglM.
 * Valores não finitos falham fechado (NaN → aviso). Se a cota (da decolagem ou do ponto) for null, não há aviso de AGL; `acimaMax` continua valendo.
 * Ordem: por índice, acimaMax antes de abaixoMin.
 */
export function heightWarnings(
  path: FlightPath,
  takeoff: LngLat,
  groundElevM: (p: LngLat) => number | null,
  cam: { maxAltitudeM: number; minAglM: number } = MINI5PRO,
): HeightWarning[] {
  const out: HeightWarning[] = [];
  const takeoffElev = groundElevM(takeoff);
  path.points.forEach((pt, index) => {
    let agl: number | null = null;
    if (takeoffElev !== null && Number.isFinite(takeoffElev)) {
      const ground = groundElevM(pt.pos);
      if (ground !== null && Number.isFinite(ground)) agl = takeoffElev + pt.altitudeM - ground;
    }
    if (!(pt.altitudeM <= cam.maxAltitudeM)) out.push({ index, kind: 'acimaMax', aglM: agl ?? pt.altitudeM });
    if (agl !== null && !(agl >= cam.minAglM)) out.push({ index, kind: 'abaixoMin', aglM: agl });
  });
  return out;
}

const legM = (a: LngLat, b: LngLat): number => distance(a, b, { units: 'meters' });

/**
 * Partes cujo tempo (voo + esperas + trechos decolagem→1º e último→decolagem) excede a bateria.
 * Índices 0-based.
 */
export function partBudgetWarnings(
  parts: FlightPath[],
  p: MissionParams,
  takeoff: LngLat | null,
  cam: { batteryMinutes: number } = MINI5PRO,
): { part: number; minutes: number }[] {
  const out: { part: number; minutes: number }[] = [];
  parts.forEach((part, partIndex) => {
    let minutes = partMinutes(part, p);
    const pts = part.points;
    if (takeoff && pts.length > 0) {
      minutes += (legM(takeoff, pts[0].pos) + legM(pts[pts.length - 1].pos, takeoff)) / p.speedMs / 60;
    }
    if (minutes > cam.batteryMinutes + 1e-9) out.push({ part: partIndex, minutes });
  });
  return out;
}
