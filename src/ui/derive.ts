import { distance } from '@turf/turf';
import { MINI5PRO } from '../drone/mini5pro';
import { buildMission } from '../mission/build';
import { partBudgetWarnings } from '../mission/safety';
import { splitPath } from '../mission/split';
import { missionStats, partMinutes, type MissionStats } from '../mission/stats';
import type { FlightPath, Mission } from '../mission/types';

export type ViewModel =
  | {
      ok: true;
      parts: FlightPath[];
      stats: MissionStats;
      /** Baterias mostradas = número de partes (cada parte é um voo com uma bateria). */
      batteries: number;
      /** Minutos de cada parte, incluindo ida e volta da decolagem. */
      partMinutes: number[];
      /** Partes (0-based) que, mesmo divididas, passam do tempo de uma bateria. */
      budgetWarnings: { part: number; minutes: number }[];
      /** Distância (m) da decolagem ao 1º ponto da rota, se passar de TAKEOFF_FAR_M; senão null. */
      takeoffFarM: number | null;
    }
  | { ok: false; error: string };

/** Acima disso a decolagem provavelmente está no lugar errado (aviso em vermelho). */
export const TAKEOFF_FAR_M = 500;

/** Modelo de exibição (puro): monta a rota, divide em partes e calcula os números. */
export function deriveView(m: Mission): ViewModel {
  const r = buildMission(m);
  if (!r.ok) return { ok: false, error: r.error };
  const p = m.params;
  const takeoff = m.takeoff;
  const parts = splitPath(r.path, p, MINI5PRO, takeoff);
  const stats = missionStats(r.path, p, m.mode === 'area' || m.mode === 'gradeDupla' ? m.polygon : null, takeoff);
  const legsMin = (part: FlightPath): number => {
    const pts = part.points;
    if (!takeoff || pts.length === 0) return 0;
    const metres = distance(takeoff, pts[0].pos, { units: 'meters' }) + distance(pts[pts.length - 1].pos, takeoff, { units: 'meters' });
    return metres / p.speedMs / 60;
  };
  const first = r.path.points[0]?.pos;
  const takeoffDist = takeoff && first ? distance(takeoff, first, { units: 'meters' }) : 0;
  return {
    ok: true,
    parts,
    stats,
    batteries: parts.length,
    partMinutes: parts.map((part) => partMinutes(part, p) + legsMin(part)),
    budgetWarnings: partBudgetWarnings(parts, p, takeoff, MINI5PRO),
    takeoffFarM: takeoffDist > TAKEOFF_FAR_M ? takeoffDist : null,
  };
}
