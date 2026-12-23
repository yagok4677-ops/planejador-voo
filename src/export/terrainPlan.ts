import { previewWarnings } from '../map/previewMath';
import type { FlightPath, LngLat } from '../mission/types';

/**
 * Plano (puro) da conferência de relevo da exportação, sem depender da Prévia 3D:
 * 1. `terrainQueryPoints`: todas as posições onde previewWarnings consulta o relevo (decolagem, pontos e
 *    amostras a cada 10 m, ida e volta incluídas). As posições não dependem das cotas, então uma passada
 *    "gravando" com cota 0 lista exatamente as mesmas posições da passada real.
 * 2. `groupForViews`: agrupa essas posições em janelas do mapa (src/map/terrainProbe.ts leva a câmera a cada
 *    janela no zoom 14, espera o relevo carregar e lê as cotas).
 * 3. `elevationLookup`: a função de relevo usada na conferência, a partir das cotas lidas (sem amostra → null
 *    → semRelevo, que bloqueia).
 */

/** Zoom mínimo aceito para as cotas (abaixo disso o relevo é grosseiro demais e a exportação bloqueia). */
export const PROBE_MIN_ZOOM = 13;
/** Zoom usado na leitura (o relevo do Mapbox vai até o 14). */
export const PROBE_ZOOM = 14;

export const pointKey = (p: LngLat): string => `${p[0]},${p[1]}`;

export function terrainQueryPoints(parts: FlightPath[], takeoff: LngLat): LngLat[] {
  const seen = new Map<string, LngLat>();
  previewWarnings(parts, takeoff, (p) => {
    const k = pointKey(p);
    if (!seen.has(k)) seen.set(k, [p[0], p[1]]);
    return 0;
  });
  return [...seen.values()];
}

/** Largura/altura (graus) da janela do mapa: blocos de 512 px (Mapbox GL), Web Mercator. */
export function viewSpanDeg(widthPx: number, heightPx: number, zoom: number, lat: number): { lng: number; lat: number } {
  const degPerPx = 360 / (512 * 2 ** zoom);
  return { lng: widthPx * degPerPx, lat: heightPx * degPerPx * Math.cos((lat * Math.PI) / 180) };
}

export interface ViewGroup {
  center: LngLat;
  points: LngLat[];
}

/** Agrupa os pontos em células de `span` graus; cada grupo é visto com a câmera no centro da célula. */
export function groupForViews(points: readonly LngLat[], span: { lng: number; lat: number }): ViewGroup[] {
  if (!(span.lng > 0 && span.lat > 0)) throw new Error('janela inválida');
  const cells = new Map<string, ViewGroup>();
  for (const p of points) {
    const i = Math.floor(p[0] / span.lng);
    const j = Math.floor(p[1] / span.lat);
    const k = `${i}:${j}`;
    let g = cells.get(k);
    if (!g) {
      g = { center: [(i + 0.5) * span.lng, (j + 0.5) * span.lat], points: [] };
      cells.set(k, g);
    }
    g.points.push(p);
  }
  return [...cells.values()];
}

export function elevationLookup(samples: ReadonlyMap<string, number | null>): (p: LngLat) => number | null {
  return (p) => {
    const v = samples.get(pointKey(p));
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
  };
}
