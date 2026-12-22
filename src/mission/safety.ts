import { MINI5PRO } from '../drone/mini5pro';
import { partSeconds } from './legs';
import type { FlightPath, LngLat, MissionParams } from './types';

export interface HeightWarning {
  index: number;
  kind: 'acimaMax' | 'acimaMaxSolo' | 'abaixoMin';
  aglM: number;
}

/**
 * Acima do limite sobre o TERRENO (`acimaMaxSolo`): AGL > max. Não repete quando o aviso acima da
 * decolagem já cobre esse ponto com valor igual ou maior (altura acima da decolagem > max e AGL ≤ ela,
 * ex.: terreno plano). AGL não finito → aviso (falha fechada).
 */
export function aboveMaxOverGround(aglM: number, heightAboveTakeoffM: number, maxAltitudeM: number): boolean {
  if (aglM <= maxAltitudeM) return false;
  return !(heightAboveTakeoffM > maxAltitudeM && aglM <= heightAboveTakeoffM);
}

/**
 * Avisos de altura por ponto. Alturas são relativas à decolagem:
 * AGL = cotaDecolagem + altitudeM − cotaDoTerreno.
 * `acimaMax`: altitudeM > maxAltitudeM (acima da decolagem). `acimaMaxSolo`: AGL > maxAltitudeM (acima do
 * terreno, ex.: decolagem no alto do morro e rota sobre o vale; ver aboveMaxOverGround). `abaixoMin`: AGL < minAglM.
 * Valores não finitos falham fechado (NaN → aviso). Se a cota (da decolagem ou do ponto) for null, não há aviso de AGL
 * (nem acimaMaxSolo nem abaixoMin); `acimaMax` continua valendo.
 * Ordem: por índice, acimaMax, acimaMaxSolo, abaixoMin.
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
    if (agl !== null && aboveMaxOverGround(agl, pt.altitudeM, cam.maxAltitudeM)) out.push({ index, kind: 'acimaMaxSolo', aglM: agl });
    if (agl !== null && !(agl >= cam.minAglM)) out.push({ index, kind: 'abaixoMin', aglM: agl });
  });
  return out;
}

/**
 * Partes cujo tempo (voo + subidas + esperas + ida e volta da decolagem com subida/descida verticais)
 * excede a bateria. Modelo único de legs.ts. Tempo não finito → sinalizado (falha fechada). Índices 0-based.
 */
export function partBudgetWarnings(
  parts: FlightPath[],
  p: MissionParams,
  takeoff: LngLat | null,
  cam: { batteryMinutes: number; climbMs?: number } = MINI5PRO,
): { part: number; minutes: number }[] {
  const out: { part: number; minutes: number }[] = [];
  const climbMs = cam.climbMs ?? MINI5PRO.climbMs;
  parts.forEach((part, partIndex) => {
    if (part.points.length === 0) return;
    const minutes = partSeconds(part, p.speedMs, climbMs, takeoff) / 60;
    if (!(minutes <= cam.batteryMinutes + 1e-9)) out.push({ part: partIndex, minutes });
  });
  return out;
}
