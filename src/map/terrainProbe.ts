import { GOOGLE_LAYER_ID } from './googleSatellite';
import type { Map as MapboxMap } from 'mapbox-gl';
import { PROBE_ZOOM, groupForViews, pointKey, viewSpanDeg } from '../export/terrainPlan';
import type { LngLat } from '../mission/types';
import type { TerrainProbe } from '../ui/exportPanel';
import { groundElevation } from './map';

/**
 * Lê as cotas do relevo para a conferência da exportação, sem depender da Prévia 3D (camada fina; a lógica
 * está em src/export/terrainPlan.ts). Para cada janela: leva a câmera ao centro no zoom 14 (relevo máximo
 * do Mapbox), de cima, espera o mapa ficar parado e lê as cotas dos pontos que estão na tela. No fim devolve
 * a câmera para onde estava. Ponto não lido → fica sem cota → a exportação bloqueia (falha fechada).
 * O mapa precisa estar VISÍVEL (o painel Exportar troca para a aba Mapa durante a leitura).
 */

const IDLE_TIMEOUT_MS = 12_000;
/** Mais janelas que isso: área grande demais para ler de uma vez (bloqueia; dividir a missão). */
const MAX_VIEWS = 80;
/** Usa só o miolo da tela (margem para bordas/controles). */
const VIEW_FRACTION = 0.7;

function waitIdle(map: MapboxMap, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      map.off('idle', done);
      resolve(false);
    }, timeoutMs);
    function done(): void {
      clearTimeout(timer);
      resolve(true);
    }
    map.once('idle', done);
    map.triggerRepaint();
  });
}

/**
 * `zoom` devolvido = zoom da CÂMERA em cada leitura (mínimo entre as janelas), não o nível dos blocos de relevo
 * realmente baixados (o Mapbox pode usar um bloco mais grosseiro enquanto o fino não chega; o 'idle' reduz isso,
 * mas não prova). `signal` abortado → para de ler e devolve a câmera; o resultado é descartado pelo painel.
 */
export async function probeTerrain(map: MapboxMap, points: LngLat[], signal?: AbortSignal): Promise<TerrainProbe> {
  const samples = new Map<string, number | null>();
  const container = map.getContainer();
  const w = container.clientWidth;
  const h = container.clientHeight;
  if (points.length === 0 || w < 50 || h < 50 || !map.getTerrain()) return { samples, zoom: null };

  const lat = points.reduce((s, p) => s + p[1], 0) / points.length;
  const groups = groupForViews(points, viewSpanDeg(w * VIEW_FRACTION, h * VIEW_FRACTION, PROBE_ZOOM, lat));
  if (groups.length > MAX_VIEWS) return { samples, zoom: null };

  const saved = { center: map.getCenter(), zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch() };
  // a foto do Google não entra na leitura: esconder evita esperar ladrilhos dela (e gastar cota) a cada vista
  const googleVisibility: unknown = map.getLayer(GOOGLE_LAYER_ID)
    ? (map.getLayoutProperty(GOOGLE_LAYER_ID, 'visibility') ?? 'visible')
    : null;
  if (googleVisibility !== null) map.setLayoutProperty(GOOGLE_LAYER_ID, 'visibility', 'none');
  let minZoom = Infinity;
  try {
    for (const g of groups) {
      if (signal?.aborted) return { samples: new Map(), zoom: null };
      map.jumpTo({ center: g.center, zoom: PROBE_ZOOM, bearing: 0, pitch: 0 });
      const idle = await waitIdle(map, IDLE_TIMEOUT_MS);
      if (!idle) continue; // relevo não carregou a tempo: pontos ficam sem cota (bloqueia)
      minZoom = Math.min(minZoom, map.getZoom());
      const bounds = map.getBounds();
      for (const p of g.points) {
        if (bounds && bounds.contains(p)) samples.set(pointKey(p), groundElevation(map, p));
      }
    }
  } finally {
    map.jumpTo(saved);
    if (googleVisibility !== null && map.getLayer(GOOGLE_LAYER_ID)) {
      map.setLayoutProperty(GOOGLE_LAYER_ID, 'visibility', googleVisibility === 'none' ? 'none' : 'visible');
    }
  }
  return { samples, zoom: Number.isFinite(minZoom) ? minZoom : null };
}
