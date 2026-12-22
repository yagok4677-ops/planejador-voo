import { distance } from '@turf/turf';
import { MINI5PRO } from '../drone/mini5pro';
import { pointWaitSeconds, segmentSeconds, takeoffLegsSeconds } from './legs';
import type { FlightPath, FlightPoint, LngLat, MissionParams } from './types';

export interface SplitLimits {
  batteryMinutes: number;
  maxWaypoints: number;
  /** Velocidade vertical (m/s) do modelo de tempo; padrão MINI5PRO.climbMs. */
  climbMs?: number;
}

const clonePoint = (pt: FlightPoint): FlightPoint => ({
  ...pt,
  pos: [pt.pos[0], pt.pos[1]],
  actions: pt.actions.map((a) => ({ ...a })),
});

const legM = (a: LngLat, b: LngLat): number => distance(a, b, { units: 'meters' });

/** Cópia de fronteira: mesma posição/altura/heading/gimbal, mas SEM ações (evita foto/espera em dobro). */
const boundaryCopy = (pt: FlightPoint): FlightPoint => ({ ...clonePoint(pt), actions: [] });

/**
 * Divide em partes que cabem numa bateria e no limite de waypoints. Corta sempre num ponto existente;
 * cada nova parte começa com cópia do último ponto da anterior. Um segmento que sozinho passa da bateria
 * vira parte própria (nunca é cortado ao meio, nunca gera parte vazia).
 * A cópia de fronteira não leva ações (a foto/espera original fica na parte anterior).
 * `takeoff` (4º parâmetro, opcional): o orçamento de cada parte inclui decolagem→início e fim→decolagem,
 * com a subida e a descida verticais. Tempos pelo modelo único de legs.ts (mesmo de Números e da prévia).
 */
export function splitPath(path: FlightPath, p: MissionParams, cam: SplitLimits = MINI5PRO, takeoff: LngLat | null = null): FlightPath[] {
  const src = path.points;
  const make = (points: FlightPoint[]): FlightPath => ({ points, photoIntervalM: path.photoIntervalM });
  if (src.length < 2) return [make(src.map(clonePoint))];

  const maxPts = Math.max(2, Math.floor(cam.maxWaypoints));
  const parts: FlightPath[] = [];
  let cur: FlightPoint[] = [clonePoint(src[0])];
  const climbMs = cam.climbMs ?? MINI5PRO.climbMs;
  let minutes = pointWaitSeconds(src[0]) / 60;

  for (let i = 1; i < src.length; i++) {
    const prev = src[i - 1];
    const next = src[i];
    const add = (segmentSeconds(legM(prev.pos, next.pos), next.altitudeM - prev.altitudeM, p.speedMs, climbMs) + pointWaitSeconds(next)) / 60;
    // trechos de decolagem (com subida e descida) se a parte terminasse em `next`
    const legs = takeoff ? takeoffLegsSeconds(takeoff, cur[0], next, p.speedMs, climbMs) / 60 : 0;
    const overBattery = minutes + add + legs > cam.batteryMinutes + 1e-9;
    const overCount = cur.length + 1 > maxPts;
    if ((overBattery || overCount) && cur.length >= 2) {
      parts.push(make(cur));
      cur = [boundaryCopy(prev)];
      minutes = 0;
    }
    cur.push(clonePoint(next));
    minutes += add;
  }
  parts.push(make(cur));
  return parts;
}
