import mapboxgl from 'mapbox-gl';
import * as THREE from 'three';
import type { FlightPath, LngLat } from '../mission/types';
import type { PreviewBackend, PreviewPlayback } from '../ui/previewControls';
import { PART_COLORS } from './draw';
import { groundElevation } from './map';
import { t } from '../i18n/pt';
import {
  dronePositionAt,
  fullTrack,
  pathDurationSec,
  previewWarnings,
  segmentLeg,
  terrainSignature,
  toWorldPoints,
  type FullTrackPoint,
  type PreviewWarning,
} from './previewMath';

/**
 * Prévia 3D: camada custom three.js (padrão do exemplo oficial Mapbox "Add a 3D model with three.js").
 * Toda a lógica que dá para ser pura está em previewMath.ts; aqui só o desenho.
 * Vértices: MercatorCoordinate.fromLngLat([lng, lat], altitude acima do nível do mar), em metros
 * relativos à origem da cena (1º ponto), coerente com o relevo do Mapbox (exagero 1).
 */

const LAYER_ID = 'previa-3d';
const GROUND_LINE_COLOR = 0xffffff;
const LEG_COLOR = '#9ca3af';
const WARNING_COLOR = 0xff2d2d;
const DRONE_COLOR = 0xffffff;
const DRONE_MIN_RADIUS_M = 3;
const WARNING_MIN_RADIUS_M = 2;
const EARTH_CIRCUMFERENCE_M = 40075016.686;

/** Um renderer por mapa (contexto WebGL do mapa), reaproveitado entre as cenas. */
const renderers = new WeakMap<mapboxgl.Map, THREE.WebGLRenderer>();
/** Adição pendente (estilo ainda carregando), para hidePreview cancelar. */
const pending = new WeakMap<mapboxgl.Map, () => void>();

/** Estilo do mapa já carregou (style.load). isStyleLoaded() não serve: fica false enquanto há tiles carregando. */
const styleReady = new WeakMap<mapboxgl.Map, boolean>();
function watchStyle(map: mapboxgl.Map): void {
  if (styleReady.has(map)) return;
  styleReady.set(map, map.isStyleLoaded());
  map.on('style.load', () => styleReady.set(map, true));
}

export interface ShowResult {
  durationSec: number;
  warnings: PreviewWarning[];
  terrainKey: string;
  /** Texto pt se a camada não pôde ser adicionada ao mapa. */
  error?: string;
}

/** Desenha (ou troca) a prévia 3D. Idempotente: chamar de novo substitui a cena anterior. */
export function showPreview(
  map: mapboxgl.Map,
  parts: FlightPath[],
  takeoff: LngLat,
  playback: PreviewPlayback,
  onLateError?: (text: string) => void,
): ShowResult {
  const ground = (p: LngLat): number | null => groundElevation(map, p);
  const takeoffElev = ground(takeoff);
  // cota da decolagem desconhecida: desenha a partir de 0 m, e a lista mostra o aviso "relevo não carregado"
  const elev = takeoffElev ?? 0;
  const points = toWorldPoints(parts, elev);
  const track = fullTrack(parts, takeoff, elev);
  const warnings = previewWarnings(parts, takeoff, ground);
  const durationSec = pathDurationSec(track, playback.speedMs, playback.climbMs);
  const terrainKey = terrainSignature(parts, takeoff, ground);
  const result: ShowResult = { durationSec, warnings, terrainKey };

  hidePreview(map);
  if (points.length > 0) {
    const layer = buildLayer(map, parts, points, track, warnings, elev, ground, playback);
    const add = (): void => {
      pending.delete(map);
      if (!map.getLayer(LAYER_ID)) map.addLayer(layer);
    };
    if (!(styleReady.get(map) ?? map.isStyleLoaded())) {
      // estilo ainda carregando: adiciona quando terminar
      const later = (): void => {
        try {
          add();
        } catch (e) {
          console.error('prévia 3D', e);
          onLateError?.(t.erroPrevia3d); // aparece nos controles, não só no console
        }
      };
      pending.set(map, later);
      map.once('style.load', later);
    } else {
      try {
        add();
      } catch (e) {
        console.error('prévia 3D', e);
        result.error = t.erroPrevia3d;
      }
    }
  }
  return result;
}

/** Remove a prévia 3D (e libera geometrias/materiais). Idempotente. */
export function hidePreview(map: mapboxgl.Map): void {
  const add = pending.get(map);
  if (add) {
    map.off('style.load', add);
    pending.delete(map);
  }
  if (map.getLayer(LAYER_ID)) map.removeLayer(LAYER_ID); // chama onRemove → dispose
}

/** Liga a prévia aos controles (src/ui/previewControls.ts). */
export function createPreviewBackend(map: mapboxgl.Map): PreviewBackend {
  watchStyle(map);
  return {
    show: (parts, takeoff, playback, onLateError) => showPreview(map, parts, takeoff, playback, onLateError),
    terrainKey: (parts, takeoff) => terrainSignature(parts, takeoff, (p) => groundElevation(map, p)),
    hide: () => hidePreview(map),
    repaint: () => map.triggerRepaint(),
    setTopView: (top) => map.easeTo({ pitch: top ? 0 : 60, bearing: map.getBearing(), duration: 600 }),
    onIdle: (cb) => {
      map.on('idle', cb);
      return () => map.off('idle', cb);
    },
  };
}

function buildLayer(
  map: mapboxgl.Map,
  parts: FlightPath[],
  points: { pos: LngLat; absAltM: number; part: number; index: number }[],
  track: FullTrackPoint[],
  warnings: PreviewWarning[],
  takeoffElev: number,
  ground: (p: LngLat) => number | null,
  playback: PreviewPlayback,
): mapboxgl.CustomLayerInterface {
  const origin = mapboxgl.MercatorCoordinate.fromLngLat(points[0].pos, points[0].absAltM);
  const s = origin.meterInMercatorCoordinateUnits();
  const local = (pos: LngLat, altM: number): THREE.Vector3 => {
    const c = mapboxgl.MercatorCoordinate.fromLngLat(pos, altM);
    return new THREE.Vector3((c.x - origin.x) / s, (c.y - origin.y) / s, ((c.z ?? 0) - (origin.z ?? 0)) / s);
  };
  const originMatrix = new THREE.Matrix4().makeTranslation(origin.x, origin.y, origin.z ?? 0).scale(new THREE.Vector3(s, s, s));

  const scene = new THREE.Scene();
  const camera = new THREE.Camera();
  const disposables: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(x: T): T => {
    disposables.push(x);
    return x;
  };
  const add = (o: THREE.Object3D): void => {
    o.frustumCulled = false;
    scene.add(o);
  };

  // rota: uma linha por parte, na altura absoluta
  parts.forEach((_, p) => {
    const pts = points.filter((x) => x.part === p).map((x) => local(x.pos, x.absAltM));
    if (pts.length < 2) return;
    const geo = keep(new THREE.BufferGeometry().setFromPoints(pts));
    const mat = keep(new THREE.LineBasicMaterial({ color: PART_COLORS[p % PART_COLORS.length] }));
    add(new THREE.Line(geo, mat));
  });

  // ida e volta da decolagem (subida vertical + voo reto): linha cinza
  const legSegs: THREE.Vector3[] = [];
  for (let i = 0; i + 1 < track.length; i++) {
    if (track[i].part !== track[i + 1].part || segmentLeg(track, i) === 'rota') continue;
    legSegs.push(local(track[i].pos, track[i].absAltM), local(track[i + 1].pos, track[i + 1].absAltM));
  }
  if (legSegs.length) {
    add(new THREE.LineSegments(keep(new THREE.BufferGeometry().setFromPoints(legSegs)), keep(new THREE.LineBasicMaterial({ color: LEG_COLOR }))));
  }

  // linhas verticais finas até o chão, em cada ponto
  const verticals: THREE.Vector3[] = [];
  for (const x of points) {
    verticals.push(local(x.pos, x.absAltM), local(x.pos, ground(x.pos) ?? takeoffElev));
  }
  add(
    new THREE.LineSegments(
      keep(new THREE.BufferGeometry().setFromPoints(verticals)),
      keep(new THREE.LineBasicMaterial({ color: GROUND_LINE_COLOR, transparent: true, opacity: 0.45 })),
    ),
  );

  // pontos com aviso de altura: esferas vermelhas
  const sphere = keep(new THREE.SphereGeometry(1, 16, 12));
  const warnMat = keep(new THREE.MeshBasicMaterial({ color: WARNING_COLOR }));
  const warnMeshes: THREE.Mesh[] = [];
  for (const w of warnings) {
    if (w.kind === 'semRelevo') continue;
    // aviso num ponto: no ponto; aviso num trecho: na amostra mais baixa
    const x = 'index' in w ? points.find((q) => q.part === w.part && q.index === w.index) : w;
    if (!x) continue;
    const mesh = new THREE.Mesh(sphere, warnMat);
    mesh.position.copy(local(x.pos, x.absAltM));
    warnMeshes.push(mesh);
    add(mesh);
  }

  // drone: esfera clara que percorre o trajeto (com ida, volta e esperas)
  const drone = new THREE.Mesh(sphere, keep(new THREE.MeshBasicMaterial({ color: DRONE_COLOR })));
  add(drone);

  return {
    id: LAYER_ID,
    type: 'custom',
    renderingMode: '3d',
    onAdd(_map, gl) {
      if (!renderers.has(map)) {
        const r = new THREE.WebGLRenderer({ canvas: map.getCanvas(), context: gl, antialias: true });
        r.autoClear = false;
        renderers.set(map, r);
      }
    },
    onRemove() {
      for (const d of disposables) d.dispose();
      disposables.length = 0;
      scene.clear();
    },
    render(_gl, matrix) {
      const renderer = renderers.get(map);
      if (!renderer) return;
      // tamanho mínimo na tela: em zoom baixo, 3 m some
      const mpp = (EARTH_CIRCUMFERENCE_M * Math.cos((map.getCenter().lat * Math.PI) / 180)) / (512 * 2 ** map.getZoom());
      drone.scale.setScalar(Math.max(DRONE_MIN_RADIUS_M, mpp * 6));
      const wr = Math.max(WARNING_MIN_RADIUS_M, mpp * 5);
      for (const m of warnMeshes) m.scale.setScalar(wr);

      const d = dronePositionAt(track, playback.speedMs, playback.timeSec(), playback.climbMs);
      if (d) drone.position.copy(local(d.pos, d.absAltM));

      camera.projectionMatrix = new THREE.Matrix4().fromArray(matrix).multiply(originMatrix);
      renderer.resetState();
      renderer.render(scene, camera);
      if (playback.isPlaying()) map.triggerRepaint();
    },
  };
}
