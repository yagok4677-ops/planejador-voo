import { area as turfArea, distance, polygon as turfPolygon } from '@turf/turf';
import { gsdCmPerPx } from '../calc/photogrammetry';
import { MINI5PRO } from '../drone/mini5pro';
import type { FlightPath, LngLat, MissionParams } from './types';

export interface MissionStats {
  lengthM: number;
  areaM2: number | null;
  photos: number;
  minutes: number;
  batteries: number;
  gsdCm: number;
}

const legM = (a: LngLat, b: LngLat): number => distance(a, b, { units: 'meters' });

export function pathLengthM(points: { pos: LngLat }[]): number {
  let sum = 0;
  for (let i = 1; i < points.length; i++) sum += legM(points[i - 1].pos, points[i].pos);
  return sum;
}

/** Soma dos segundos de ação `esperar`. */
export function waitSeconds(path: FlightPath): number {
  let s = 0;
  for (const pt of path.points) for (const a of pt.actions) if (a.type === 'esperar' && Number.isFinite(a.value)) s += a.value as number;
  return s;
}

/** Tempo de voo de uma parte (deslocamento + esperas), sem trechos de decolagem. */
export function partMinutes(part: FlightPath, p: MissionParams): number {
  return pathLengthM(part.points) / p.speedMs / 60 + waitSeconds(part) / 60;
}

/**
 * Estatísticas da missão. Com `takeoff`, o comprimento e o tempo incluem decolagem→1º ponto e
 * último→decolagem; as fotos por intervalo usam só o comprimento da rota (+1 = foto no ponto inicial).
 */
export function missionStats(
  path: FlightPath,
  p: MissionParams,
  polygon: LngLat[] | null,
  takeoff: LngLat | null = null,
): MissionStats {
  const pts = path.points;
  const routeM = pathLengthM(pts);
  let lengthM = routeM;
  if (takeoff && pts.length > 0) lengthM += legM(takeoff, pts[0].pos) + legM(pts[pts.length - 1].pos, takeoff);

  const byInterval = path.photoIntervalM ? Math.ceil(routeM / path.photoIntervalM) + 1 : 0;
  const byAction = pts.reduce((n, pt) => n + pt.actions.filter((a) => a.type === 'foto').length, 0);

  const minutes = lengthM / p.speedMs / 60 + waitSeconds(path) / 60;

  let areaM2: number | null = null;
  if (polygon && polygon.length >= 3) {
    try {
      areaM2 = turfArea(turfPolygon([[...polygon, polygon[0]]]));
    } catch {
      areaM2 = null;
    }
  }

  let gsdCm = NaN;
  try {
    gsdCm = gsdCmPerPx(p.altitudeM);
  } catch {
    /* altura inválida: GSD indisponível (NaN) */
  }

  return {
    lengthM,
    areaM2,
    photos: byInterval + byAction,
    minutes,
    batteries: Math.max(1, Math.ceil(minutes / MINI5PRO.batteryMinutes)),
    gsdCm,
  };
}
