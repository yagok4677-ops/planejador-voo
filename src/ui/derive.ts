import { distance } from '@turf/turf';
import { MINI5PRO } from '../drone/mini5pro';
import { buildMission } from '../mission/build';
import { partBudgetWarnings } from '../mission/safety';
import { splitPath } from '../mission/split';
import { partSeconds } from '../mission/legs';
import { missionStats, type MissionStats } from '../mission/stats';
import type { FlightPath, Mission } from '../mission/types';

export type ViewModel =
  | {
      ok: true;
      parts: FlightPath[];
      stats: MissionStats;
      /** Baterias mostradas = número de partes (cada parte é um voo com uma bateria). */
      batteries: number;
      /** Minutos de cada parte, incluindo ida e volta da decolagem (com subida e descida). stats.minutes = soma. */
      partMinutes: number[];
      /** Partes (0-based) que, mesmo divididas, passam do tempo de uma bateria. */
      budgetWarnings: { part: number; minutes: number }[];
      /** Distância (m) da decolagem ao 1º ponto da rota, se passar de TAKEOFF_FAR_M; senão null. */
      takeoffFarM: number | null;
      /** Segundos entre fotos (distância entre fotos ÷ velocidade) em área/grade dupla; senão null. */
      photoIntervalS: number | null;
    }
  | { ok: false; error: string };

/** Acima disso a decolagem provavelmente está no lugar errado (aviso em vermelho). */
export const TAKEOFF_FAR_M = 500;

/** Limites usados na divisão e nos tempos (bateria vem das Configurações). */
export interface FlightLimits {
  batteryMinutes: number;
  maxWaypoints: number;
  climbMs: number;
}

/**
 * Modelo de exibição (puro): monta a rota, divide em partes e calcula os números.
 * Divisão, minutos por parte, orçamento e tempo total usam os MESMOS `limits` e o modelo de legs.ts.
 */
export function deriveView(m: Mission, limits: FlightLimits = MINI5PRO): ViewModel {
  const r = buildMission(m);
  if (!r.ok) return { ok: false, error: r.error };
  const p = m.params;
  const takeoff = m.takeoff;
  const parts = splitPath(r.path, p, limits, takeoff);
  const minutesPerPart = parts.map((part) => partSeconds(part, p.speedMs, limits.climbMs, takeoff) / 60);
  const whole = missionStats(r.path, p, m.mode === 'area' || m.mode === 'gradeDupla' ? m.polygon : null, takeoff, limits.climbMs);
  // tempo e comprimento totais = soma das partes: cada parte (bateria) tem sua própria ida, volta, subida e descida
  const lengthM = parts.reduce((s, part) => s + missionStats(part, p, null, takeoff, limits.climbMs).lengthM, 0);
  const stats: MissionStats = { ...whole, lengthM, minutes: minutesPerPart.reduce((a, b) => a + b, 0) };
  const first = r.path.points[0]?.pos;
  const takeoffDist = takeoff && first ? distance(takeoff, first, { units: 'meters' }) : 0;
  return {
    ok: true,
    parts,
    stats,
    batteries: parts.length,
    partMinutes: minutesPerPart,
    budgetWarnings: partBudgetWarnings(parts, p, takeoff, limits),
    takeoffFarM: takeoffDist > TAKEOFF_FAR_M ? takeoffDist : null,
    photoIntervalS: (m.mode === 'area' || m.mode === 'gradeDupla') && r.path.photoIntervalM ? r.path.photoIntervalM / p.speedMs : null,
  };
}
