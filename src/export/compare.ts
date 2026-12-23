import { distance } from '@turf/turf';
import { MINI5PRO } from '../drone/mini5pro';
import { t } from '../i18n/pt';
import type { FlightPath, MissionParams, WaypointAction } from '../mission/types';
import * as K from './djiConstants';
import type { ParsedKmz, ParsedPoint } from './parseKmz';
import { kmzActions, toWpmlAngle } from './wpml';
import { transitSpeedMs } from '../mission/legs';

/**
 * Compara o KMZ relido com o que a prévia mostra (mesmas partes de buildMission + splitPath).
 * Tolerâncias: posição 0,5 m; altura 0,1 m; velocidade 0,05 m/s; ângulos 0,5°; valores de ação 0,05.
 * Devolve a lista de diferenças em português (vazia = pode baixar).
 */

export const TOL = { posM: 0.5, altM: 0.1, speedMs: 0.05, angleDeg: 0.5, value: 0.05 } as const;

export interface ExpectedPoint {
  lng: number;
  lat: number;
  altitudeM: number;
  speedMs: number;
  headingDeg: number | null;
  gimbalPitchDeg: number;
  actions: WaypointAction[];
}
export interface ExpectedPart {
  speedMs: number;
  points: ExpectedPoint[];
}

/** O que o KMZ de uma parte deve conter (regra de ações em wpml.ts kmzActions: câmera no 1º ponto + ações da missão). */
export function expectedFromPart(part: FlightPath, p: MissionParams): ExpectedPart {
  return {
    speedMs: p.speedMs,
    points: part.points.map((pt, i) => ({
      lng: pt.pos[0],
      lat: pt.pos[1],
      altitudeM: pt.altitudeM,
      speedMs: p.speedMs,
      headingDeg: pt.headingDeg,
      gimbalPitchDeg: pt.gimbalPitchDeg,
      actions: kmzActions(pt, i),
    })),
  };
}

const angleDiff = (a: number, b: number): number => Math.abs(((toWpmlAngle(a) - toWpmlAngle(b) + 540) % 360) - 180);
const actionLabel = (a: WaypointAction): string => (a.value === undefined ? t.nomeAcaoKmz(a.type) : `${t.nomeAcaoKmz(a.type)} (${a.value})`);

function sameAction(a: WaypointAction, b: WaypointAction): boolean {
  if (a.type !== b.type) return false;
  if (a.value === undefined || b.value === undefined) return a.value === b.value;
  if (a.type === 'girar') return angleDiff(a.value, b.value) <= TOL.angleDeg;
  return Math.abs(a.value - b.value) <= TOL.value;
}

function comparePoint(n: number, got: ParsedPoint, exp: ExpectedPoint, out: string[]): void {
  if (got.index !== n - 1) out.push(t.difIndice(n, got.index));
  const d = distance([got.lng, got.lat], [exp.lng, exp.lat], { units: 'meters' });
  if (!(d <= TOL.posM)) out.push(t.difPosicao(n, d));
  if (!(Math.abs(got.altitudeM - exp.altitudeM) <= TOL.altM)) out.push(t.difAltura(n, got.altitudeM, exp.altitudeM));
  if (!(Math.abs(got.speedMs - exp.speedMs) <= TOL.speedMs)) out.push(t.difVelocidade(n, got.speedMs, exp.speedMs));
  if ((got.headingDeg === null) !== (exp.headingDeg === null) || (got.headingDeg !== null && exp.headingDeg !== null && angleDiff(got.headingDeg, exp.headingDeg) > TOL.angleDeg)) {
    out.push(t.difDirecao(n));
  }
  if (got.gimbalPitchDeg === null || !(Math.abs(got.gimbalPitchDeg - exp.gimbalPitchDeg) <= TOL.angleDeg)) out.push(t.difCamera(n));
  if (got.turnMode !== K.WAYPOINT_TURN_MODE || got.useStraightLine !== K.USE_STRAIGHT_LINE) out.push(t.difCurva(n));
  // ações, na ordem
  const len = Math.max(got.actions.length, exp.actions.length);
  for (let i = 0; i < len; i++) {
    const g = got.actions[i];
    const e = exp.actions[i];
    if (g && e && sameAction(g, e)) continue;
    if (e) out.push(t.difAcaoFalta(n, actionLabel(e)));
    if (g) out.push(t.difAcaoSobra(n, actionLabel(g)));
  }
}

export function compareToPreview(parsed: ParsedKmz, expected: ExpectedPart, maxSpeedMs: number = MINI5PRO.missionMaxSpeedMs): string[] {
  const out: string[] = [];
  const g = parsed.globals;
  if (parsed.files.join('|') !== 'wpmz/template.kml|wpmz/waylines.wpml') out.push(t.difArquivos);
  if (parsed.namespace !== K.WPML_NAMESPACE) out.push(t.difConfig('namespace'));
  const cfg: [string, unknown, unknown][] = [
    ['flyToWaylineMode', g.flyToWaylineMode, K.FLY_TO_WAYLINE_MODE],
    ['finishAction', g.finishAction, K.FINISH_ACTION],
    ['exitOnRCLost', g.exitOnRCLost, K.EXIT_ON_RC_LOST],
    ['executeRCLostAction', g.executeRCLostAction, K.EXECUTE_RC_LOST_ACTION],
    ['droneEnumValue', g.droneEnumValue, K.DRONE_ENUM_VALUE],
    ['droneSubEnumValue', g.droneSubEnumValue, K.DRONE_SUB_ENUM_VALUE],
    ['payloadInfo', g.hasPayloadInfo, K.PAYLOAD_ENUM_VALUE !== null],
    ['executeHeightMode', g.heightMode, K.HEIGHT_MODE],
    ['heightMode', g.templateHeightMode, K.HEIGHT_MODE],
    ['missionConfig', g.configsMatch, true],
  ];
  for (const [name, got, want] of cfg) if (got !== want) out.push(t.difConfig(name));

  const ts = g.globalTransitionalSpeed;
  if (ts === null || !(ts > 0 && ts <= maxSpeedMs) || Math.abs(ts - transitSpeedMs(expected.speedMs)) > TOL.speedMs) out.push(t.difTransito(ts));
  for (const s of [g.autoFlightSpeed, g.templateAutoFlightSpeed]) {
    if (s === null || !(s > 0 && s <= maxSpeedMs) || Math.abs(s - expected.speedMs) > TOL.speedMs) {
      out.push(t.difVelocidadeGlobal(s));
      break;
    }
  }

  if (parsed.points.length !== expected.points.length) out.push(t.difContagem(parsed.points.length, expected.points.length));
  if (parsed.templatePoints.length !== parsed.points.length) out.push(t.difTemplateContagem);
  const n = Math.min(parsed.points.length, expected.points.length);
  for (let i = 0; i < n; i++) {
    comparePoint(i + 1, parsed.points[i], expected.points[i], out);
    if (parsed.points[i].speedMs > maxSpeedMs) out.push(t.difVelocidadeMax(i + 1));
  }
  // o template.kml (de onde o DJI Fly reconstrói a missão) tem que ser igual ao waylines.wpml
  const m = Math.min(parsed.templatePoints.length, parsed.points.length);
  for (let i = 0; i < m; i++) {
    const tmp: string[] = [];
    comparePoint(i + 1, parsed.templatePoints[i], expectedFromParsed(parsed.points[i]), tmp);
    if (tmp.length > 0) out.push(t.difTemplatePonto(i + 1));
  }
  return out;
}

function expectedFromParsed(p: ParsedPoint): ExpectedPoint {
  return { lng: p.lng, lat: p.lat, altitudeM: p.altitudeM, speedMs: p.speedMs, headingDeg: p.headingDeg, gimbalPitchDeg: p.gimbalPitchDeg ?? Number.NaN, actions: p.actions };
}
