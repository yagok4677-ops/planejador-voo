import JSZip from 'jszip';
import * as K from './djiConstants';
import { escapeXml } from './xml';
import { transitSpeedMs } from '../mission/legs';
import type { FlightPath, FlightPoint, LngLat, MissionParams, WaypointAction } from '../mission/types';

/**
 * Gera o KMZ (DJI WPML) de UMA parte da missão: zip com wpmz/template.kml + wpmz/waylines.wpml.
 * Os mesmos Placemarks vão nos dois arquivos (o DJI Fly voa o waylines.wpml, mas reconstrói a missão a partir do
 * template.kml ao salvar — ver djiConstants WAYPOINT_TURN_MODE). Valores do drone: só em djiConstants.ts.
 *
 * Ações por ponto (um actionGroup `sequence`, disparo `reachPoint`, na ordem da missão). No 1º ponto de cada parte
 * vem antes um gimbalRotate para a inclinação do ponto (a câmera começa reta e cada parte é uma decolagem nova).
 * Fotos por distância (Área/Grade dupla) NÃO vão no arquivo (INTERVAL_PHOTOS_IN_FILE = false): o guia manda ligar
 * a foto por intervalo no DJI Fly.
 */

export interface KmzLimits {
  maxWaypoints: number;
  missionMaxSpeedMs: number;
}

export interface KmzOptions {
  missionName: string;
  createdAtMs: number;
}

/** Número sem zeros à direita, com no máximo `d` casas (nunca notação científica). */
export function fmt(n: number, d = 3): string {
  if (!Number.isFinite(n)) throw new Error('número inválido no KMZ');
  const s = n.toFixed(d);
  const t = s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s;
  return t === '-0' ? '0' : t;
}

/** Ângulo em graus para (−180, 180] (faixa do WPML). */
export function toWpmlAngle(deg: number): number {
  let a = ((deg % 360) + 360) % 360;
  if (a > 180) a -= 360;
  return a;
}

/** Ações que o KMZ leva no ponto `index` da parte (mesma regra usada por compare.ts). */
export function kmzActions(pt: FlightPoint, index: number): WaypointAction[] {
  const setup: WaypointAction[] = index === 0 ? [{ type: 'inclinarCamera', value: pt.gimbalPitchDeg }] : [];
  return [...setup, ...pt.actions.map((a) => (a.value === undefined ? { type: a.type } : { type: a.type, value: a.value }))];
}

function actionXml(a: WaypointAction, id: number): string {
  const ppi = `<wpml:payloadPositionIndex>${K.PAYLOAD_POSITION_INDEX}</wpml:payloadPositionIndex>`;
  const v = a.value ?? 0;
  let func: string;
  let params: string;
  switch (a.type) {
    case 'foto':
      func = K.ACTION_FUNCS.foto;
      params = ppi;
      break;
    case 'iniciarGravacao':
      func = K.ACTION_FUNCS.iniciarGravacao;
      params = ppi;
      break;
    case 'pararGravacao':
      func = K.ACTION_FUNCS.pararGravacao;
      params = ppi;
      break;
    case 'esperar':
      if (!(v > 0)) throw new Error('espera inválida');
      func = K.ACTION_FUNCS.esperar;
      params = `<wpml:hoverTime>${fmt(v, 2)}</wpml:hoverTime>`;
      break;
    case 'girar':
      func = K.ACTION_FUNCS.girar;
      params = `<wpml:aircraftHeading>${fmt(toWpmlAngle(v), 2)}</wpml:aircraftHeading>`;
      break;
    case 'inclinarCamera':
      if (!(v >= -90 && v <= 0)) throw new Error('inclinação de câmera inválida');
      func = K.ACTION_FUNCS.inclinarCamera;
      params = [
        `<wpml:gimbalHeadingYawBase>${K.GIMBAL_HEADING_YAW_BASE}</wpml:gimbalHeadingYawBase>`,
        '<wpml:gimbalRotateMode>absoluteAngle</wpml:gimbalRotateMode>',
        '<wpml:gimbalPitchRotateEnable>1</wpml:gimbalPitchRotateEnable>',
        `<wpml:gimbalPitchRotateAngle>${fmt(v, 2)}</wpml:gimbalPitchRotateAngle>`,
        '<wpml:gimbalRollRotateEnable>0</wpml:gimbalRollRotateEnable>',
        '<wpml:gimbalRollRotateAngle>0</wpml:gimbalRollRotateAngle>',
        '<wpml:gimbalYawRotateEnable>0</wpml:gimbalYawRotateEnable>',
        '<wpml:gimbalYawRotateAngle>0</wpml:gimbalYawRotateAngle>',
        '<wpml:gimbalRotateTimeEnable>0</wpml:gimbalRotateTimeEnable>',
        '<wpml:gimbalRotateTime>0</wpml:gimbalRotateTime>',
        ppi,
      ].join('\n              ');
      break;
    default:
      throw new Error('ação desconhecida');
  }
  return `          <wpml:action>
            <wpml:actionId>${id}</wpml:actionId>
            <wpml:actionActuatorFunc>${func}</wpml:actionActuatorFunc>
            <wpml:actionActuatorFuncParam>
              ${params}
            </wpml:actionActuatorFuncParam>
          </wpml:action>`;
}

function placemarkXml(pt: FlightPoint, index: number, speedMs: number, groupId: number): string {
  const [lng, lat] = pt.pos;
  if (!Number.isFinite(lng) || !Number.isFinite(lat) || Math.abs(lng) > 180 || Math.abs(lat) > 90) throw new Error('posição inválida');
  if (!Number.isFinite(pt.altitudeM)) throw new Error('altura inválida');
  if (!(pt.gimbalPitchDeg >= -90 && pt.gimbalPitchDeg <= 0)) throw new Error('inclinação de câmera inválida');
  const fixed = pt.headingDeg !== null && Number.isFinite(pt.headingDeg);
  const actions = kmzActions(pt, index);
  const group = actions.length
    ? `        <wpml:actionGroup>
          <wpml:actionGroupId>${groupId}</wpml:actionGroupId>
          <wpml:actionGroupStartIndex>${index}</wpml:actionGroupStartIndex>
          <wpml:actionGroupEndIndex>${index}</wpml:actionGroupEndIndex>
          <wpml:actionGroupMode>sequence</wpml:actionGroupMode>
          <wpml:actionTrigger>
            <wpml:actionTriggerType>reachPoint</wpml:actionTriggerType>
          </wpml:actionTrigger>
${actions.map((a, i) => actionXml(a, i)).join('\n')}
        </wpml:actionGroup>
`
    : '';
  return `      <Placemark>
        <Point>
          <coordinates>
            ${lng.toFixed(8)},${lat.toFixed(8)}
          </coordinates>
        </Point>
        <wpml:index>${index}</wpml:index>
        <wpml:executeHeight>${fmt(pt.altitudeM)}</wpml:executeHeight>
        <wpml:waypointSpeed>${fmt(speedMs, 2)}</wpml:waypointSpeed>
        <wpml:waypointHeadingParam>
          <wpml:waypointHeadingMode>${fixed ? K.HEADING_FIXED : K.HEADING_FOLLOW}</wpml:waypointHeadingMode>
          <wpml:waypointHeadingAngle>${fixed ? fmt(toWpmlAngle(pt.headingDeg as number), 2) : '0'}</wpml:waypointHeadingAngle>
          <wpml:waypointPoiPoint>0.000000,0.000000,0.000000</wpml:waypointPoiPoint>
          <wpml:waypointHeadingAngleEnable>${fixed ? 1 : 0}</wpml:waypointHeadingAngleEnable>
          <wpml:waypointHeadingPathMode>${K.HEADING_PATH_MODE}</wpml:waypointHeadingPathMode>
          <wpml:waypointHeadingPoiIndex>0</wpml:waypointHeadingPoiIndex>
        </wpml:waypointHeadingParam>
        <wpml:waypointTurnParam>
          <wpml:waypointTurnMode>${K.WAYPOINT_TURN_MODE}</wpml:waypointTurnMode>
          <wpml:waypointTurnDampingDist>0</wpml:waypointTurnDampingDist>
        </wpml:waypointTurnParam>
        <wpml:useStraightLine>${K.USE_STRAIGHT_LINE}</wpml:useStraightLine>
${group}        <wpml:waypointGimbalHeadingParam>
          <wpml:waypointGimbalPitchAngle>${fmt(pt.gimbalPitchDeg, 2)}</wpml:waypointGimbalPitchAngle>
          <wpml:waypointGimbalYawAngle>0</wpml:waypointGimbalYawAngle>
        </wpml:waypointGimbalHeadingParam>
      </Placemark>`;
}

function missionConfigXml(speedMs: number): string {
  const payload =
    K.PAYLOAD_ENUM_VALUE === null
      ? ''
      : `
      <wpml:payloadInfo>
        <wpml:payloadEnumValue>${K.PAYLOAD_ENUM_VALUE}</wpml:payloadEnumValue>
        <wpml:payloadPositionIndex>${K.PAYLOAD_POSITION_INDEX}</wpml:payloadPositionIndex>
      </wpml:payloadInfo>`;
  return `    <wpml:missionConfig>
      <wpml:flyToWaylineMode>${K.FLY_TO_WAYLINE_MODE}</wpml:flyToWaylineMode>
      <wpml:finishAction>${K.FINISH_ACTION}</wpml:finishAction>
      <wpml:exitOnRCLost>${K.EXIT_ON_RC_LOST}</wpml:exitOnRCLost>
      <wpml:executeRCLostAction>${K.EXECUTE_RC_LOST_ACTION}</wpml:executeRCLostAction>
      <wpml:globalTransitionalSpeed>${fmt(transitSpeedMs(speedMs), 2)}</wpml:globalTransitionalSpeed>
      <wpml:droneInfo>
        <wpml:droneEnumValue>${K.DRONE_ENUM_VALUE}</wpml:droneEnumValue>
        <wpml:droneSubEnumValue>${K.DRONE_SUB_ENUM_VALUE}</wpml:droneSubEnumValue>
      </wpml:droneInfo>${payload}
    </wpml:missionConfig>`;
}

const header = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2" xmlns:wpml="${K.WPML_NAMESPACE}">
  <Document>`;
const footer = `    </Folder>
  </Document>
</kml>
`;

/** Os dois arquivos (texto) do KMZ de uma parte. Lança Error se algo não puder ir para o drone. */
export function buildWpmlFiles(
  part: FlightPath,
  takeoff: LngLat,
  p: MissionParams,
  limits: KmzLimits,
  opts: KmzOptions,
): { template: string; waylines: string } {
  const speed = p.speedMs;
  if (!(Number.isFinite(speed) && speed > 0 && speed <= limits.missionMaxSpeedMs)) throw new Error('velocidade inválida para o KMZ');
  if (!Array.isArray(takeoff) || !takeoff.every(Number.isFinite)) throw new Error('decolagem inválida');
  const n = part.points.length;
  if (n < 1) throw new Error('parte sem pontos');
  if (n > limits.maxWaypoints) throw new Error('pontos demais numa parte');

  let groupId = 0;
  const placemarks = part.points
    .map((pt, i) => {
      const xml = placemarkXml(pt, i, speed, groupId);
      if (kmzActions(pt, i).length) groupId++;
      return xml;
    })
    .join('\n');
  const config = missionConfigXml(speed);
  const ts = Number.isFinite(opts.createdAtMs) ? Math.round(opts.createdAtMs) : 0;
  const globalHeight = fmt(part.points[0].altitudeM);

  const template = `${header}
    <wpml:author>${escapeXml(opts.missionName)}</wpml:author>
    <wpml:createTime>${ts}</wpml:createTime>
    <wpml:updateTime>${ts}</wpml:updateTime>
${config}
    <Folder>
      <wpml:templateType>waypoint</wpml:templateType>
      <wpml:templateId>0</wpml:templateId>
      <wpml:waylineCoordinateSysParam>
        <wpml:coordinateMode>WGS84</wpml:coordinateMode>
        <wpml:heightMode>${K.HEIGHT_MODE}</wpml:heightMode>
        <wpml:positioningType>GPS</wpml:positioningType>
      </wpml:waylineCoordinateSysParam>
      <wpml:autoFlightSpeed>${fmt(speed, 2)}</wpml:autoFlightSpeed>
      <wpml:globalHeight>${globalHeight}</wpml:globalHeight>
      <wpml:caliFlightEnable>0</wpml:caliFlightEnable>
      <wpml:gimbalPitchMode>usePointSetting</wpml:gimbalPitchMode>
${placemarks}
${footer}`;

  const waylines = `${header}
${config}
    <Folder>
      <wpml:templateId>0</wpml:templateId>
      <wpml:executeHeightMode>${K.HEIGHT_MODE}</wpml:executeHeightMode>
      <wpml:waylineId>0</wpml:waylineId>
      <wpml:distance>0</wpml:distance>
      <wpml:duration>0</wpml:duration>
      <wpml:autoFlightSpeed>${fmt(speed, 2)}</wpml:autoFlightSpeed>
${placemarks}
${footer}`;
  return { template, waylines };
}

/** KMZ (bytes) de uma parte. Rejeita (Error) se a parte não puder ir para o drone. */
export async function buildKmz(part: FlightPath, takeoff: LngLat, p: MissionParams, limits: KmzLimits, opts: KmzOptions): Promise<Uint8Array> {
  const { template, waylines } = buildWpmlFiles(part, takeoff, p, limits, opts);
  const zip = new JSZip();
  // data fixa: o mesmo KMZ sai sempre com os mesmos bytes
  const date = new Date(Date.UTC(2020, 0, 1));
  zip.file('wpmz/template.kml', template, { date });
  zip.file('wpmz/waylines.wpml', waylines, { date });
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

/** Código do arquivo do DJI Fly (nome sem .kmz): letras, números, - e _ . Inválido/vazio → null. */
export function cleanKmzCode(code: string | null): string | null {
  if (code === null) return null;
  const c = code.trim().replace(/\.kmz$/i, '');
  return /^[A-Za-z0-9_-]{1,100}$/.test(c) ? c : null;
}

/** Nome do arquivo baixado: `<código>.kmz` (mesmo nome do arquivo que será substituído) ou `missao-parte-N.kmz`. */
export function kmzFileName(code: string | null, partNumber: number): string {
  const c = cleanKmzCode(code);
  return c ? `${c}.kmz` : `missao-parte-${partNumber}.kmz`;
}
