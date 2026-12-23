import { MINI5PRO } from '../drone/mini5pro';
import { previewWarnings, type PreviewWarning } from '../map/previewMath';
import { buildMission } from '../mission/build';
import { cameraIntervalS } from '../mission/photoInterval';
import { partSeconds } from '../mission/legs';
import { partBudgetWarnings } from '../mission/safety';
import { splitPath } from '../mission/split';
import type { FlightPath, LngLat, Mission } from '../mission/types';
import type { FlightLimits } from '../ui/derive';
import { compareToPreview, expectedFromPart } from './compare';
import { evaluateGate, type GatePartInput, type GateResult } from './gate';
import { parseKmz } from './parseKmz';
import { buildKmz } from './wpml';

/**
 * Exportação (pura, sem mapa): SEMPRE refaz a missão salva com buildMission (arquivos importados também),
 * divide em partes, confere alturas (pontos + trechos a cada 10 m, ida e volta) e bateria, gera o KMZ de cada
 * parte, RELÊ e compara com a prévia. O resultado vai para gate.ts; com qualquer bloqueio não há arquivos.
 */

export interface ExportPartFile {
  /** 1-based. */
  number: number;
  total: number;
  bytes: Uint8Array;
  waypoints: number;
  minutes: number;
}

export interface ExportPlan {
  gate: GateResult;
  files: ExportPartFile[];
}

export type PartsPlan = { ok: true; parts: FlightPath[]; takeoff: LngLat | null } | { ok: false; error: string };

/** Mesmas partes da prévia e dos Números (buildMission + splitPath com os mesmos limites). */
export function planParts(m: Mission, limits: FlightLimits): PartsPlan {
  const r = buildMission(m);
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, parts: splitPath(r.path, m.params, limits, m.takeoff), takeoff: m.takeoff };
}

export async function prepareExport(
  m: Mission,
  limits: FlightLimits,
  groundElevM: (p: LngLat) => number | null,
  opts: { nowMs: number },
): Promise<ExportPlan> {
  const speedMs = m?.params?.speedMs ?? Number.NaN;
  const plan = planParts(m, limits);
  const takeoff = plan.ok ? plan.takeoff : (m?.takeoff ?? null);
  const parts = plan.ok ? plan.parts : [];

  let warnings: PreviewWarning[] = [];
  let budget: { part: number; minutes: number }[] = [];
  const partInputs: GatePartInput[] = [];
  const files: ExportPartFile[] = [];

  if (plan.ok && takeoff) {
    warnings = previewWarnings(parts, takeoff, groundElevM);
    budget = partBudgetWarnings(parts, m.params, takeoff, limits);
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const input: GatePartInput = { waypoints: part.points.length, mismatches: [], error: null, transitSpeedMs: null };
      try {
        const bytes = await buildKmz(part, takeoff, m.params, { maxWaypoints: limits.maxWaypoints, missionMaxSpeedMs: MINI5PRO.missionMaxSpeedMs }, { missionName: m.name, createdAtMs: opts.nowMs });
        const parsed = await parseKmz(bytes);
        input.transitSpeedMs = parsed.globals.globalTransitionalSpeed;
        input.mismatches = compareToPreview(parsed, expectedFromPart(part, m.params));
        files.push({
          number: i + 1,
          total: parts.length,
          bytes,
          waypoints: part.points.length,
          minutes: partSeconds(part, m.params.speedMs, limits.climbMs, takeoff) / 60,
        });
      } catch (e) {
        input.error = e instanceof Error ? e.message : String(e);
      }
      partInputs.push(input);
    }
  }

  const photoIntervalM = plan.ok && parts.length ? parts[0].photoIntervalM : null;
  const gate = evaluateGate({
    buildError: plan.ok ? null : plan.error,
    hasTakeoff: takeoff !== null,
    speedMs,
    parts: partInputs,
    warnings,
    budget,
    takeoffAuto: m?.takeoffAuto === true,
    photoIntervalM: photoIntervalM && Number.isFinite(photoIntervalM) ? photoIntervalM : null,
    cameraIntervalS: cameraIntervalS(m?.params ?? {}),
  });
  // falha fechada: com qualquer bloqueio, nenhum arquivo fica disponível
  return { gate, files: gate.blocks.length === 0 ? files : [] };
}
