import mapboxgl from 'mapbox-gl';
import MapboxDraw from '@mapbox/mapbox-gl-draw';
import '@mapbox/mapbox-gl-draw/dist/mapbox-gl-draw.css';
import { circle } from '@turf/turf';
import { t } from '../i18n/pt';
import type { LngLat, Mission } from '../mission/types';
import { deriveView } from '../ui/derive';
import { flightLimits, onFlightSettingsChange } from '../ui/settings';
import { ORBIT_DEFAULTS, type MissionStore } from '../ui/state';

/** Uma cor por parte (cíclico). */
export const PART_COLORS = ['#f5a623', '#22d3ee', '#e879f9', '#4ade80'];

const isAreaMode = (m: Mission): boolean => m.mode === 'area' || m.mode === 'gradeDupla';
const key = (v: unknown): string => JSON.stringify(v);
type FC = GeoJSON.FeatureCollection;
const fc = (features: GeoJSON.Feature[]): FC => ({ type: 'FeatureCollection', features });
const line = (coords: LngLat[], props: Record<string, unknown>): GeoJSON.Feature => ({
  type: 'Feature',
  properties: props,
  geometry: { type: 'LineString', coordinates: coords },
});

function markerEl(cls: string, text: string): HTMLElement {
  const el = document.createElement('div');
  el.className = `marcador ${cls}`;
  el.textContent = text;
  // toque no marcador não pode virar "toque no mapa" (adicionaria um ponto)
  el.addEventListener('click', (e) => e.stopPropagation());
  return el;
}

function draggable(el: HTMLElement, pos: LngLat, map: mapboxgl.Map, onDrop: (p: LngLat) => void): mapboxgl.Marker {
  const mk = new mapboxgl.Marker({ element: el, draggable: true }).setLngLat(pos).addTo(map);
  mk.on('dragend', () => {
    const { lng, lat } = mk.getLngLat();
    onDrop([lng, lat]);
  });
  return mk;
}

/**
 * Liga o desenho no mapa ao estado da missão:
 * - Área/Grade dupla: polígono (Mapbox GL Draw), um só; editar atualiza o estado.
 * - Órbita: toque marca o centro (arrastável); o raio é ajustado no painel de parâmetros.
 * - Waypoints: toque adiciona ponto (altura padrão = params.altitudeM); pontos arrastáveis.
 * - Decolagem: marcador arrastável; padrão = 1º vértice/ponto/centro.
 * - Prévia 2D da rota, uma cor por parte; trechos de/para a decolagem tracejados.
 */
export function attachDraw(map: mapboxgl.Map, store: MissionStore): void {
  const draw = new MapboxDraw({ displayControlsDefault: false, controls: {}, defaultMode: 'simple_select' });
  map.addControl(draw);

  let polyKey: string | null = null;
  let takeoffMk: mapboxgl.Marker | null = null;
  let centerMk: mapboxgl.Marker | null = null;
  let wpMks: mapboxgl.Marker[] = [];
  let lastId: string | null = null;

  // ---------- do mapa para o estado ----------
  // (a decolagem automática é ajustada pelo próprio estado: syncAutoTakeoff em state.ts)

  const onPolygon = (e: { features: GeoJSON.Feature[] }): void => {
    const f = e.features[0];
    if (!f || f.geometry.type !== 'Polygon') return;
    const ring = (f.geometry.coordinates[0] as LngLat[]).slice(0, -1).map((p): LngLat => [p[0], p[1]]);
    // mantém um só polígono
    for (const other of draw.getAll().features) if (other.id !== f.id) draw.delete(String(other.id));
    polyKey = key(ring);
    store.update((m) => ({ ...m, polygon: ring }));
  };
  map.on('draw.create', onPolygon);
  map.on('draw.update', onPolygon);
  map.on('draw.delete', () => {
    polyKey = null;
    store.update((m) => ({ ...m, polygon: null }));
  });

  map.on('click', (e) => {
    const m = store.get();
    const p: LngLat = [e.lngLat.lng, e.lngLat.lat];
    if (m.mode === 'orbita' && !m.orbit) {
      store.update((x) => ({ ...x, orbit: { center: p, ...ORBIT_DEFAULTS, extraRingAltitudesM: [] } }));
    } else if (m.mode === 'waypoints') {
      store.update((x) => ({ ...x, waypoints: [...x.waypoints, { pos: p, altitudeM: x.params.altitudeM, actions: [] }] }));
    }
  });

  // ---------- do estado para o mapa ----------
  function syncPolygon(m: Mission): void {
    if (!isAreaMode(m)) {
      if (draw.getAll().features.length) draw.deleteAll();
      polyKey = null;
      if (draw.getMode() === 'draw_polygon') draw.changeMode('simple_select');
      return;
    }
    if (!m.polygon) {
      if (polyKey !== null || draw.getAll().features.length) draw.deleteAll();
      polyKey = null;
      if (draw.getMode() !== 'draw_polygon') draw.changeMode('draw_polygon');
      return;
    }
    const k = key(m.polygon);
    if (k === polyKey) return;
    draw.deleteAll();
    if (m.polygon.length >= 3) {
      draw.add({ type: 'Feature', id: 'area', properties: {}, geometry: { type: 'Polygon', coordinates: [[...m.polygon, m.polygon[0]]] } });
    }
    polyKey = k;
    if (draw.getMode() === 'draw_polygon') draw.changeMode('simple_select');
  }

  function syncMarkers(m: Mission): void {
    // decolagem
    if (!m.takeoff) {
      takeoffMk?.remove();
      takeoffMk = null;
    } else if (!takeoffMk) {
      takeoffMk = draggable(markerEl('decolagem', t.decolagem), m.takeoff, map, (p) => store.update((x) => ({ ...x, takeoff: p, takeoffAuto: false })));
    } else {
      takeoffMk.setLngLat(m.takeoff);
    }
    // centro da órbita
    const center = m.mode === 'orbita' && m.orbit ? m.orbit.center : null;
    if (!center) {
      centerMk?.remove();
      centerMk = null;
    } else if (!centerMk) {
      centerMk = draggable(markerEl('centro', '+'), center, map, (p) =>
        store.update((x) => (x.orbit ? { ...x, orbit: { ...x.orbit, center: p } } : x)),
      );
    } else {
      centerMk.setLngLat(center);
    }
    // waypoints
    const wps = m.mode === 'waypoints' ? m.waypoints : [];
    if (wps.length !== wpMks.length) {
      for (const mk of wpMks) mk.remove();
      wpMks = wps.map((w, i) =>
        draggable(markerEl('ponto', String(i + 1)), w.pos, map, (p) =>
          store.update((x) => ({ ...x, waypoints: x.waypoints.map((y, k) => (k === i ? { ...y, pos: p } : y)) })),
        ),
      );
    } else {
      wps.forEach((w, i) => wpMks[i].setLngLat(w.pos));
    }
  }

  function syncLayers(m: Mission): void {
    const features: GeoJSON.Feature[] = [];
    const v = deriveView(m, flightLimits()); // mesma divisão em partes dos Números (bateria das Configurações)
    if (v.ok) {
      v.parts.forEach((part, i) => {
        const coords = part.points.map((p) => p.pos);
        if (coords.length >= 2) features.push(line(coords, { kind: 'parte', color: PART_COLORS[i % PART_COLORS.length] }));
        if (m.takeoff && coords.length > 0) {
          features.push(line([m.takeoff, coords[0]], { kind: 'decolagem' }));
          features.push(line([coords[coords.length - 1], m.takeoff], { kind: 'decolagem' }));
        }
      });
    }
    (map.getSource('rota') as mapboxgl.GeoJSONSource).setData(fc(features));
    const ring =
      m.mode === 'orbita' && m.orbit && m.orbit.radiusM > 0
        ? [line(circle(m.orbit.center, m.orbit.radiusM / 1000, { steps: 96, units: 'kilometers' }).geometry.coordinates[0] as LngLat[], {})]
        : [];
    (map.getSource('orbita-circulo') as mapboxgl.GeoJSONSource).setData(fc(ring));
  }

  function fitTo(m: Mission): void {
    const pts: LngLat[] = [
      ...(m.takeoff ? [m.takeoff] : []),
      ...(isAreaMode(m) && m.polygon ? m.polygon : []),
      ...(m.mode === 'orbita' && m.orbit ? [m.orbit.center] : []),
      ...(m.mode === 'waypoints' ? m.waypoints.map((w) => w.pos) : []),
    ];
    if (pts.length === 0) return;
    const b = new mapboxgl.LngLatBounds(pts[0], pts[0]);
    for (const p of pts) b.extend(p);
    map.fitBounds(b, { padding: 80, maxZoom: 17, duration: 0 });
  }

  function sync(m: Mission): void {
    if (m.id !== lastId) {
      const first = lastId === null;
      lastId = m.id;
      if (!first) fitTo(m); // missão aberta/importada: mostra onde ela está
    }
    syncPolygon(m);
    syncMarkers(m);
    syncLayers(m);
  }

  const ready = (): void => {
    if (!map.getSource('rota')) {
      map.addSource('rota', { type: 'geojson', data: fc([]) });
      map.addSource('orbita-circulo', { type: 'geojson', data: fc([]) });
      map.addLayer({
        id: 'orbita-circulo',
        type: 'line',
        source: 'orbita-circulo',
        paint: { 'line-color': '#ffffff', 'line-width': 2, 'line-dasharray': [2, 2] },
      });
      map.addLayer({
        id: 'rota-decolagem',
        type: 'line',
        source: 'rota',
        filter: ['==', ['get', 'kind'], 'decolagem'],
        paint: { 'line-color': '#ffffff', 'line-width': 2, 'line-opacity': 0.8, 'line-dasharray': [1, 2] },
      });
      map.addLayer({
        id: 'rota-partes',
        type: 'line',
        source: 'rota',
        filter: ['==', ['get', 'kind'], 'parte'],
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': ['get', 'color'], 'line-width': 4 },
      });
    }
    // o Draw só funciona depois que o mapa carregou: a sincronização começa aqui
    sync(store.get());
    store.onMissionChange(sync);
    // tempo de bateria mudou: as partes (cores) podem mudar
    onFlightSettingsChange(() => syncLayers(store.get()));
  };
  if (map.loaded()) ready();
  else map.once('load', ready);
}
