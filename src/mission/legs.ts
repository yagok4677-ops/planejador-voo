import { distance } from '@turf/turf';
import { TRANSITIONAL_SPEED_MAX_MS } from '../export/djiConstants';
import type { FlightPath, LngLat, WaypointAction } from './types';

/**
 * Modelo ÚNICO de tempo de voo (usado por Números, divisão em partes, orçamento de bateria e prévia 3D):
 * - cada trecho leva max(horizontal ÷ velocidade, |Δaltura| ÷ climbMs) — o drone sobe/desce enquanto anda;
 *   se a troca de altura não couber no trecho horizontal, vale o tempo da subida;
 * - com decolagem, cada parte: sobe na vertical até a altura do 1º ponto, vai reto nessa altura até ele,
 *   faz a rota, volta reto na altura do último ponto e desce na vertical;
 * - esperas (`esperar`) somam.
 */

interface TimedPoint {
  pos: LngLat;
  altitudeM: number;
  actions?: WaypointAction[];
}

const hM = (a: LngLat, b: LngLat): number => distance(a, b, { units: 'meters' });

/** Segundos de um trecho: max(horizontal ÷ velocidade, |Δaltura| ÷ subida). */
export function segmentSeconds(horizontalM: number, deltaAltM: number, speedMs: number, climbMs: number): number {
  return Math.max(horizontalM / speedMs, Math.abs(deltaAltM) / climbMs);
}

/** Soma dos segundos de `esperar` de um ponto. */
export function pointWaitSeconds(pt: { actions?: WaypointAction[] }): number {
  let s = 0;
  for (const a of pt.actions ?? []) if (a.type === 'esperar' && Number.isFinite(a.value)) s += a.value as number;
  return s;
}

/** Rota (sem decolagem): trechos + esperas. */
export function routeSeconds(points: readonly TimedPoint[], speedMs: number, climbMs: number): number {
  let s = points.length > 0 ? pointWaitSeconds(points[0]) : 0;
  for (let i = 1; i < points.length; i++) {
    s += segmentSeconds(hM(points[i - 1].pos, points[i].pos), points[i].altitudeM - points[i - 1].altitudeM, speedMs, climbMs) + pointWaitSeconds(points[i]);
  }
  return s;
}

/**
 * Velocidade da ida até o 1º ponto = globalTransitionalSpeed do KMZ: a da missão, no máximo
 * TRANSITIONAL_SPEED_MAX_MS (5 m/s, ver djiConstants). Usada aqui e na prévia (previewMath).
 */
export function transitSpeedMs(speedMs: number): number {
  return Math.min(speedMs, TRANSITIONAL_SPEED_MAX_MS);
}

/**
 * Ida e volta da decolagem: subida vertical + reto até `first` (velocidade de trânsito); reto de `last` até cima da
 * decolagem (velocidade da missão) + descida.
 */
export function takeoffLegsSeconds(takeoff: LngLat, first: TimedPoint, last: TimedPoint, speedMs: number, climbMs: number): number {
  return (
    segmentSeconds(0, first.altitudeM, speedMs, climbMs) +
    segmentSeconds(hM(takeoff, first.pos), 0, transitSpeedMs(speedMs), climbMs) +
    segmentSeconds(hM(last.pos, takeoff), 0, speedMs, climbMs) +
    segmentSeconds(0, last.altitudeM, speedMs, climbMs)
  );
}

/** Tempo total de uma parte (s): rota + esperas + (com decolagem) ida e volta. */
export function partSeconds(part: FlightPath, speedMs: number, climbMs: number, takeoff: LngLat | null): number {
  const pts = part.points;
  if (pts.length === 0) return 0;
  const legs = takeoff ? takeoffLegsSeconds(takeoff, pts[0], pts[pts.length - 1], speedMs, climbMs) : 0;
  return routeSeconds(pts, speedMs, climbMs) + legs;
}

