import { area as turfArea, distance, polygon as turfPolygon } from '@turf/turf';
import { gsdCmPerPx } from '../calc/photogrammetry';
import { MINI5PRO } from '../drone/mini5pro';
import { partSeconds, pointWaitSeconds, routeSeconds } from './legs';
import type { FlightPath, LngLat, MissionParams } from './types';

export interface MissionStats {
  lengthM: number;
  areaM2: number | null;
  photos: number;
  minutes: number;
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
  return path.points.reduce((s, pt) => s + pointWaitSeconds(pt), 0);
}

/** Tempo de voo de uma parte (trechos com subidas + esperas), sem trechos de decolagem. Modelo em legs.ts. */
export function partMinutes(part: FlightPath, p: MissionParams, climbMs: number = MINI5PRO.climbMs): number {
  return routeSeconds(part.points, p.speedMs, climbMs) / 60;
}

/**
 * Estatísticas da missão (caminho inteiro, sem divisão). Com `takeoff`, o comprimento inclui
 * decolagem→1º ponto e último→decolagem, e o tempo inclui também a subida e a descida verticais
 * (modelo único em legs.ts). As fotos por intervalo usam só o comprimento da rota (+1 = foto no ponto inicial).
 * Missão dividida: o tempo total mostrado é a soma das partes (deriveView), pois cada parte tem sua ida e volta.
 */
export function missionStats(
  path: FlightPath,
  p: MissionParams,
  polygon: LngLat[] | null,
  takeoff: LngLat | null = null,
  climbMs: number = MINI5PRO.climbMs,
): MissionStats {
  const pts = path.points;
  const routeM = pathLengthM(pts);
  let lengthM = routeM;
  if (takeoff && pts.length > 0) lengthM += legM(takeoff, pts[0].pos) + legM(pts[pts.length - 1].pos, takeoff);

  const byInterval = path.photoIntervalM ? Math.ceil(routeM / path.photoIntervalM) + 1 : 0;
  const byAction = pts.reduce((n, pt) => n + pt.actions.filter((a) => a.type === 'foto').length, 0);

  const minutes = partSeconds(path, p.speedMs, climbMs, takeoff) / 60;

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
    gsdCm,
  };
}
