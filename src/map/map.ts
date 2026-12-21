import mapboxgl from 'mapbox-gl';
import 'mapbox-gl/dist/mapbox-gl.css';
import type { LngLat } from '../mission/types';

const SAO_LUIS: LngLat = [-44.3, -2.53];

function quickPosition(timeoutMs: number): Promise<LngLat | null> {
  if (!('geolocation' in navigator)) return Promise.resolve(null);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), timeoutMs);
    navigator.geolocation.getCurrentPosition(
      (p) => { clearTimeout(timer); resolve([p.coords.longitude, p.coords.latitude]); },
      () => { clearTimeout(timer); resolve(null); },
      { timeout: timeoutMs, maximumAge: 60_000 },
    );
  });
}

/**
 * Cria o mapa (chamar uma única vez por sessão). Abre na hora: em `initialCenter` (a missão aberta)
 * ou no centro padrão; sem missão, voa até o GPS quando a posição chegar (se o usuário ainda não mexeu no mapa).
 */
export function createMap(container: HTMLElement, token: string, initialCenter: LngLat | null = null): mapboxgl.Map {
  mapboxgl.accessToken = token;
  const map = new mapboxgl.Map({
    container,
    style: 'mapbox://styles/mapbox/satellite-streets-v12',
    center: initialCenter ?? SAO_LUIS,
    zoom: initialCenter ? 16 : 12,
    maxPitch: 85,
  });
  if (!initialCenter) {
    let touched = false;
    map.once('dragstart', () => { touched = true; });
    void quickPosition(10_000).then((pos) => {
      if (pos && !touched) map.flyTo({ center: pos, zoom: 16 });
    });
  }
  map.addControl(new mapboxgl.NavigationControl({ visualizePitch: true }), 'top-right');
  map.on('style.load', () => {
    map.addSource('mapbox-dem', {
      type: 'raster-dem',
      url: 'mapbox://mapbox.mapbox-terrain-dem-v1',
      tileSize: 512,
      maxzoom: 14,
    });
    map.setTerrain({ source: 'mapbox-dem', exaggeration: 1 });
  });
  return map;
}

/** Altitude do terreno (m, sem exagero) no ponto, ou null se indisponível. */
export function groundElevation(map: mapboxgl.Map, p: LngLat): number | null {
  const e = map.queryTerrainElevation(p, { exaggerated: false });
  return typeof e === 'number' && Number.isFinite(e) ? e : null;
}
