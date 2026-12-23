import { createStore, del, entries, set, type UseStore } from 'idb-keyval';
import { t } from '../i18n/pt';
import { isPhotoIntervalOption } from '../mission/photoInterval';
import type { ActionType, LngLat, Mission, MissionMode, MissionParams, WaypointAction } from '../mission/types';

let store: UseStore | null = null;
/** Store dedicado (criado sob demanda). Chave = id da missão. */
function getStore(): UseStore {
  return (store ??= createStore('planejador-voo', 'missoes'));
}

export async function saveMission(m: Mission): Promise<void> {
  await set(m.id, m, getStore());
}

/** Mais recente primeiro (updatedAt decrescente). */
export async function listMissions(): Promise<Mission[]> {
  const all = await entries<string, Mission>(getStore());
  return all.map(([, m]) => m).sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function deleteMission(id: string): Promise<void> {
  await del(id, getStore());
}

export function exportMissionJson(m: Mission): string {
  return JSON.stringify({ app: 'planejador-voo', version: 1, mission: m }, null, 2);
}

// ---------- validação de formato ----------

const MODES: readonly MissionMode[] = ['area', 'gradeDupla', 'orbita', 'waypoints'];
const ACTIONS: readonly ActionType[] = ['foto', 'girar', 'inclinarCamera', 'esperar', 'iniciarGravacao', 'pararGravacao'];
const PARAM_KEYS: readonly (keyof MissionParams)[] = [
  'altitudeM', 'frontOverlapPct', 'sideOverlapPct', 'angleDeg', 'gimbalPitchDeg', 'speedMs', 'marginM',
];

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function lngLat(v: unknown): LngLat | null {
  if (!Array.isArray(v) || v.length !== 2) return null;
  const [lng, lat] = v;
  if (!isNum(lng) || !isNum(lat) || lng < -180 || lng > 180 || lat < -90 || lat > 90) return null;
  return [lng, lat];
}

function lngLatList(v: unknown): LngLat[] | null {
  if (!Array.isArray(v)) return null;
  const out: LngLat[] = [];
  for (const p of v) {
    const ll = lngLat(p);
    if (!ll) return null;
    out.push(ll);
  }
  return out;
}

function action(v: unknown): WaypointAction | null {
  if (!isObj(v) || !ACTIONS.includes(v.type as ActionType)) return null;
  if (v.value === undefined) return { type: v.type as ActionType };
  if (!isNum(v.value)) return null;
  return { type: v.type as ActionType, value: v.value };
}

function params(v: unknown): MissionParams | null {
  if (!isObj(v)) return null;
  const out = {} as MissionParams;
  for (const k of PARAM_KEYS) {
    const x = v[k];
    if (!isNum(x)) return null;
    out[k] = x;
  }
  if (v.photoIntervalS !== undefined) {
    if (!isPhotoIntervalOption(v.photoIntervalS)) return null;
    out.photoIntervalS = v.photoIntervalS;
  }
  return out;
}

function parseMission(v: unknown): Omit<Mission, 'id' | 'updatedAt'> | null {
  if (!isObj(v) || typeof v.name !== 'string' || !MODES.includes(v.mode as MissionMode)) return null;
  const p = params(v.params);
  if (!p) return null;

  let takeoff: LngLat | null = null;
  if (v.takeoff != null) { takeoff = lngLat(v.takeoff); if (!takeoff) return null; }

  if (v.takeoffAuto !== undefined && typeof v.takeoffAuto !== 'boolean') return null;

  let polygon: LngLat[] | null = null;
  if (v.polygon != null) { polygon = lngLatList(v.polygon); if (!polygon) return null; }

  let orbit: Mission['orbit'] = null;
  if (v.orbit != null) {
    const o = v.orbit;
    if (!isObj(o)) return null;
    const center = lngLat(o.center);
    if (!center || !isNum(o.radiusM) || !isNum(o.points)) return null;
    if (!Array.isArray(o.extraRingAltitudesM) || !o.extraRingAltitudesM.every(isNum)) return null;
    orbit = { center, radiusM: o.radiusM, points: o.points, extraRingAltitudesM: [...o.extraRingAltitudesM] };
  }

  if (!Array.isArray(v.waypoints)) return null;
  const waypoints: Mission['waypoints'] = [];
  for (const w of v.waypoints) {
    if (!isObj(w)) return null;
    const pos = lngLat(w.pos);
    if (!pos || !isNum(w.altitudeM) || !Array.isArray(w.actions)) return null;
    const actions: WaypointAction[] = [];
    for (const a of w.actions) {
      const act = action(a);
      if (!act) return null;
      actions.push(act);
    }
    waypoints.push({ pos, altitudeM: w.altitudeM, actions });
  }

  return {
    name: v.name,
    mode: v.mode as MissionMode,
    takeoff,
    ...(typeof v.takeoffAuto === 'boolean' ? { takeoffAuto: v.takeoffAuto } : {}),
    polygon,
    orbit,
    waypoints,
    params: p,
  };
}

/** Nunca lança. A missão importada ganha id novo e nunca sobrescreve outra. */
export function importMissionJson(text: string): { ok: true; mission: Mission } | { ok: false; error: string } {
  const bad = { ok: false, error: t.erroArquivoInvalido } as const;
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return bad;
  }
  if (!isObj(data) || data.app !== 'planejador-voo') return bad;
  if (data.version !== 1) {
    return typeof data.version === 'number' ? { ok: false, error: t.erroVersaoDesconhecida } : bad;
  }
  const m = parseMission(data.mission);
  if (!m) return bad;
  return {
    ok: true,
    mission: { ...m, id: crypto.randomUUID(), name: m.name + t.sufixoImportada, updatedAt: Date.now() },
  };
}
