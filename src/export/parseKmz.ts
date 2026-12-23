import JSZip from 'jszip';
import { ACTION_FUNCS, WPML_NAMESPACES_ACEITOS } from './djiConstants';
import { child, childText, childrenNamed, parseXml, type XmlElement } from './xml';
import type { ActionType, WaypointAction } from '../mission/types';

/**
 * Relê um KMZ (DJI WPML) — usado para conferir, antes do download, o arquivo que o próprio app gerou.
 * Lê waylines.wpml (o que o drone executa) e também os pontos do template.kml (o DJI Fly reconstrói a missão
 * a partir dele). Qualquer problema de formato → Error com texto em português.
 */

export interface ParsedPoint {
  index: number;
  lng: number;
  lat: number;
  altitudeM: number;
  speedMs: number;
  /** null = segue a rota (followWayline). */
  headingDeg: number | null;
  gimbalPitchDeg: number | null;
  turnMode: string | null;
  useStraightLine: number | null;
  actions: WaypointAction[];
}

export interface ParsedGlobals {
  flyToWaylineMode: string | null;
  finishAction: string | null;
  exitOnRCLost: string | null;
  executeRCLostAction: string | null;
  globalTransitionalSpeed: number | null;
  droneEnumValue: number | null;
  droneSubEnumValue: number | null;
  hasPayloadInfo: boolean;
  /** executeHeightMode do waylines.wpml. */
  heightMode: string | null;
  /** heightMode do template.kml. */
  templateHeightMode: string | null;
  autoFlightSpeed: number | null;
  templateAutoFlightSpeed: number | null;
  /** missionConfig do template.kml igual ao do waylines.wpml. */
  configsMatch: boolean;
}

export interface ParsedKmz {
  files: string[];
  namespace: string;
  globals: ParsedGlobals;
  points: ParsedPoint[];
  templatePoints: ParsedPoint[];
}

const WL = 'wpmz/waylines.wpml';
const TK = 'wpmz/template.kml';

const FUNC_TO_TYPE: Record<string, ActionType> = Object.fromEntries(
  Object.entries(ACTION_FUNCS).map(([type, func]) => [func, type as ActionType]),
);

const num = (s: string | null): number | null => {
  if (s === null || s === '') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};

function need(v: number | null, what: string): number {
  if (v === null) throw new Error(`KMZ inválido: ${what} ausente ou não numérico`);
  return v;
}

function parseAction(a: XmlElement): WaypointAction {
  const func = childText(a, 'wpml:actionActuatorFunc') ?? '';
  const type = FUNC_TO_TYPE[func];
  if (!type) throw new Error(`KMZ inválido: ação desconhecida "${func}"`);
  const p = child(a, 'wpml:actionActuatorFuncParam');
  switch (type) {
    case 'esperar':
      return { type, value: need(num(childText(p, 'wpml:hoverTime')), 'tempo de espera') };
    case 'girar':
      return { type, value: need(num(childText(p, 'wpml:aircraftHeading')), 'giro do drone') };
    case 'inclinarCamera':
      if (childText(p, 'wpml:gimbalPitchRotateEnable') !== '1') throw new Error('KMZ inválido: giro de câmera sem inclinação');
      return { type, value: need(num(childText(p, 'wpml:gimbalPitchRotateAngle')), 'inclinação da câmera') };
    default:
      return { type };
  }
}

function parsePlacemark(pm: XmlElement): ParsedPoint {
  const coords = childText(child(pm, 'Point'), 'coordinates');
  if (!coords) throw new Error('KMZ inválido: ponto sem coordenadas');
  const parts = coords.split(',').map((s) => Number(s.trim()));
  if (parts.length < 2 || !Number.isFinite(parts[0]) || !Number.isFinite(parts[1])) throw new Error('KMZ inválido: coordenadas');
  const hp = child(pm, 'wpml:waypointHeadingParam');
  const headingMode = childText(hp, 'wpml:waypointHeadingMode');
  const headingDeg = headingMode === null || headingMode === 'followWayline' ? null : need(num(childText(hp, 'wpml:waypointHeadingAngle')), 'direção');
  const actions: WaypointAction[] = [];
  const groups = childrenNamed(pm, 'wpml:actionGroup');
  for (const g of groups) {
    const trigger = childText(child(g, 'wpml:actionTrigger'), 'wpml:actionTriggerType');
    if (trigger !== 'reachPoint') throw new Error(`KMZ inválido: gatilho de ação "${trigger ?? ''}" não suportado`);
    for (const a of childrenNamed(g, 'wpml:action')) actions.push(parseAction(a));
  }
  return {
    index: need(num(childText(pm, 'wpml:index')), 'índice do ponto'),
    lng: parts[0],
    lat: parts[1],
    altitudeM: need(num(childText(pm, 'wpml:executeHeight')), 'altura do ponto'),
    speedMs: need(num(childText(pm, 'wpml:waypointSpeed')), 'velocidade do ponto'),
    headingDeg,
    gimbalPitchDeg: num(childText(child(pm, 'wpml:waypointGimbalHeadingParam'), 'wpml:waypointGimbalPitchAngle')),
    turnMode: childText(child(pm, 'wpml:waypointTurnParam'), 'wpml:waypointTurnMode'),
    useStraightLine: num(childText(pm, 'wpml:useStraightLine')),
    actions,
  };
}

function readDoc(xml: string, file: string): { doc: XmlElement; namespace: string } {
  let root: XmlElement;
  try {
    root = parseXml(xml);
  } catch (e) {
    throw new Error(`KMZ inválido: ${file} não é um XML válido (${(e as Error).message})`);
  }
  if (root.name !== 'kml') throw new Error(`KMZ inválido: ${file} não é KML`);
  const namespace = root.attrs['xmlns:wpml'] ?? '';
  if (!(WPML_NAMESPACES_ACEITOS as readonly string[]).includes(namespace)) throw new Error(`KMZ inválido: namespace wpml desconhecido em ${file}`);
  const doc = child(root, 'Document');
  if (!doc) throw new Error(`KMZ inválido: ${file} sem Document`);
  return { doc, namespace };
}

const configKey = (cfg: XmlElement | undefined): string => JSON.stringify(cfg ?? null, ['name', 'children', 'text']);

export async function parseKmz(bytes: Uint8Array): Promise<ParsedKmz> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(bytes);
  } catch {
    throw new Error('Arquivo KMZ inválido (não é um zip).');
  }
  const files = Object.keys(zip.files).filter((n) => !zip.files[n].dir).sort();
  const wlFile = zip.file(WL);
  if (!wlFile) throw new Error('KMZ inválido: falta wpmz/waylines.wpml');
  const tkFile = zip.file(TK);
  if (!tkFile) throw new Error('KMZ inválido: falta wpmz/template.kml');

  const wl = readDoc(await wlFile.async('string'), WL);
  const tk = readDoc(await tkFile.async('string'), TK);
  if (wl.namespace !== tk.namespace) throw new Error('KMZ inválido: namespaces diferentes nos dois arquivos');

  const cfg = child(wl.doc, 'wpml:missionConfig');
  if (!cfg) throw new Error('KMZ inválido: falta missionConfig');
  const drone = child(cfg, 'wpml:droneInfo');
  const folders = childrenNamed(wl.doc, 'Folder');
  if (folders.length !== 1) throw new Error('KMZ inválido: o waylines.wpml deve ter exatamente uma rota');
  const folder = folders[0];
  const tkFolders = childrenNamed(tk.doc, 'Folder');
  if (tkFolders.length !== 1) throw new Error('KMZ inválido: o template.kml deve ter exatamente uma rota');
  const tkFolder = tkFolders[0];

  const points = childrenNamed(folder, 'Placemark').map(parsePlacemark);
  const templatePoints = childrenNamed(tkFolder, 'Placemark').map(parsePlacemark);

  return {
    files,
    namespace: wl.namespace,
    globals: {
      flyToWaylineMode: childText(cfg, 'wpml:flyToWaylineMode'),
      finishAction: childText(cfg, 'wpml:finishAction'),
      exitOnRCLost: childText(cfg, 'wpml:exitOnRCLost'),
      executeRCLostAction: childText(cfg, 'wpml:executeRCLostAction'),
      globalTransitionalSpeed: num(childText(cfg, 'wpml:globalTransitionalSpeed')),
      droneEnumValue: num(childText(drone, 'wpml:droneEnumValue')),
      droneSubEnumValue: num(childText(drone, 'wpml:droneSubEnumValue')),
      hasPayloadInfo: child(cfg, 'wpml:payloadInfo') !== undefined,
      heightMode: childText(folder, 'wpml:executeHeightMode'),
      templateHeightMode: childText(child(tkFolder, 'wpml:waylineCoordinateSysParam'), 'wpml:heightMode'),
      autoFlightSpeed: num(childText(folder, 'wpml:autoFlightSpeed')),
      templateAutoFlightSpeed: num(childText(tkFolder, 'wpml:autoFlightSpeed')),
      configsMatch: configKey(cfg) === configKey(child(tk.doc, 'wpml:missionConfig')),
    },
    points,
    templatePoints,
  };
}
