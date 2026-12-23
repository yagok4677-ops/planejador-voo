// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { attachGoogleImagery, type ImageryMap } from '../../src/map/imagery';
import { GOOGLE_LAYER_ID, GOOGLE_SOURCE_ID, getSatelliteSource, setGoogleKey } from '../../src/map/googleSatellite';
import { t } from '../../src/i18n/pt';

const KEY = 'AIza' + 'b'.repeat(35);

function fakeMap(styleLoaded = true) {
  const handlers: Record<string, ((e?: unknown) => void)[]> = {};
  const container = document.createElement('div');
  const layers: { id: string; type: string; layout?: Record<string, unknown> }[] = [
    { id: 'background', type: 'background' },
    { id: 'satellite', type: 'raster' },
    { id: 'road-label', type: 'symbol' },
    { id: 'poi-label', type: 'symbol' },
  ];
  const sources = new Map<string, unknown>();
  const added: { layer: { id: string }; beforeId?: string }[] = [];
  const map: ImageryMap = {
    isStyleLoaded: () => styleLoaded,
    on: (ev, cb) => {
      (handlers[ev] ??= []).push(cb);
      return map;
    },
    getStyle: () => ({ layers }),
    getSource: (id) => sources.get(id),
    addSource: (id, src) => {
      sources.set(id, src);
    },
    removeSource: (id) => {
      sources.delete(id);
    },
    getLayer: (id) => layers.find((l) => l.id === id),
    addLayer: (layer, beforeId) => {
      added.push({ layer, beforeId });
      const idx = beforeId ? layers.findIndex((l) => l.id === beforeId) : layers.length;
      layers.splice(idx, 0, layer as { id: string; type: string; layout?: Record<string, unknown> });
    },
    removeLayer: (id) => {
      layers.splice(layers.findIndex((l) => l.id === id), 1);
    },
    setLayoutProperty: (id, prop, value) => {
      const l = layers.find((x) => x.id === id)!;
      l.layout = { ...(l.layout ?? {}), [prop]: value };
    },
    getBounds: () => ({ getNorth: () => -2.5, getSouth: () => -2.6, getEast: () => -44.1, getWest: () => -44.2 }),
    getZoom: () => 16,
    getContainer: () => container,
  };
  const emit = (ev: string, e?: unknown) => (handlers[ev] ?? []).forEach((cb) => cb(e));
  return { map, container, layers, sources, added, emit, handlers };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

/** fetch falso: sessão OK e créditos OK, contando chamadas por tipo. */
function okFetch() {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('createSession')) return json({ session: 'S1', expiry: String(Math.floor(Date.now() / 1000) + 3600) });
    if (url.includes('/tile/v1/viewport')) return json({ copyright: 'Imagens ©2026 Maxar' });
    return json({}, 404);
  });
}

const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  localStorage.clear();
  setGoogleKey(KEY);
});

describe('foto de satélite do Google no mapa', () => {
  it('põe a camada do Google acima do satélite do Mapbox e abaixo dos nomes de ruas', async () => {
    const f = fakeMap();
    const fetchFn = okFetch();
    attachGoogleImagery(f.map, KEY, { fetchFn, onError: vi.fn() });
    await flush();
    const src = f.sources.get(GOOGLE_SOURCE_ID) as { type: string; tiles: string[]; tileSize: number };
    expect(src.type).toBe('raster');
    expect(src.tiles[0]).toBe(`https://tile.googleapis.com/v1/2dtiles/{z}/{x}/{y}?session=S1&key=${KEY}`);
    expect(src.tileSize).toBe(256);
    expect(f.added[0].beforeId).toBe('road-label');
    expect(f.layers.map((l) => l.id)).toEqual(['background', 'satellite', GOOGLE_LAYER_ID, 'road-label', 'poi-label']);
  });

  it('mostra o nome Google e os créditos da área visível', async () => {
    const f = fakeMap();
    attachGoogleImagery(f.map, KEY, { fetchFn: okFetch(), onError: vi.fn() });
    await flush();
    await flush();
    const credit = f.container.querySelector('.google-credito') as HTMLElement;
    expect(credit.hidden).toBe(false);
    expect(credit.textContent).toContain('Google');
    expect(credit.textContent).toContain('Imagens ©2026 Maxar');
  });

  it('botão troca para Mapbox (esconde a camada e os créditos) e volta; a escolha fica guardada', async () => {
    const f = fakeMap();
    attachGoogleImagery(f.map, KEY, { fetchFn: okFetch(), onError: vi.fn() });
    await flush();
    const btn = f.container.querySelector('[data-action="trocar-satelite"]') as HTMLButtonElement;
    expect(btn.textContent).toBe(t.satGoogle);
    btn.click();
    await flush();
    expect(btn.textContent).toBe(t.satMapbox);
    expect(f.layers.find((l) => l.id === GOOGLE_LAYER_ID)!.layout!.visibility).toBe('none');
    expect((f.container.querySelector('.google-credito') as HTMLElement).hidden).toBe(true);
    expect(getSatelliteSource()).toBe('mapbox');
    btn.click();
    await flush();
    expect(btn.textContent).toBe(t.satGoogle);
    expect(f.layers.find((l) => l.id === GOOGLE_LAYER_ID)!.layout!.visibility).toBe('visible');
    expect(getSatelliteSource()).toBe('google');
  });

  it('com Mapbox escolhido, não pede nada ao Google até trocar', async () => {
    localStorage.setItem('satelliteSource', 'mapbox');
    const f = fakeMap();
    const fetchFn = okFetch();
    attachGoogleImagery(f.map, KEY, { fetchFn, onError: vi.fn() });
    await flush();
    expect(fetchFn).not.toHaveBeenCalled();
    expect(f.sources.has(GOOGLE_SOURCE_ID)).toBe(false);
  });

  it('chave recusada ao criar a sessão → volta ao Mapbox e avisa em português (sem travar o app)', async () => {
    const f = fakeMap();
    const onError = vi.fn();
    const fetchFn = vi.fn(async (_input: RequestInfo | URL) => json({}, 403));
    attachGoogleImagery(f.map, KEY, { fetchFn, onError });
    await flush();
    expect(onError).toHaveBeenCalledWith(t.erroGoogle);
    expect(f.sources.has(GOOGLE_SOURCE_ID)).toBe(false);
    const btn = f.container.querySelector('[data-action="trocar-satelite"]') as HTMLButtonElement;
    expect(btn.textContent).toBe(t.satMapbox);
    // a preferência do usuário não é apagada: na próxima abertura tenta o Google de novo
    expect(getSatelliteSource()).toBe('google');
  });

  it('ladrilho recusado (403/429): renova a sessão uma vez; se falhar de novo, volta ao Mapbox', async () => {
    const f = fakeMap();
    const onError = vi.fn();
    const fetchFn = okFetch();
    attachGoogleImagery(f.map, KEY, { fetchFn, onError });
    await flush();
    const sessions = () => fetchFn.mock.calls.filter(([u]) => String(u).includes('createSession')).length;
    expect(sessions()).toBe(1);
    f.emit('error', { sourceId: GOOGLE_SOURCE_ID, error: { status: 403 } });
    await flush();
    expect(sessions()).toBe(2);
    expect(onError).not.toHaveBeenCalled();
    f.emit('error', { sourceId: GOOGLE_SOURCE_ID, error: { status: 429 } });
    f.emit('error', { sourceId: GOOGLE_SOURCE_ID, error: { status: 429 } });
    await flush();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(f.layers.find((l) => l.id === GOOGLE_LAYER_ID)?.layout?.visibility ?? 'none').toBe('none');
  });

  it('erros que não são do Google são ignorados aqui', async () => {
    const f = fakeMap();
    const onError = vi.fn();
    const fetchFn = okFetch();
    attachGoogleImagery(f.map, KEY, { fetchFn, onError });
    await flush();
    f.emit('error', { sourceId: 'composite', error: { status: 401 } });
    await flush();
    expect(onError).not.toHaveBeenCalled();
    expect(fetchFn.mock.calls.filter(([u]) => String(u).includes('createSession')).length).toBe(1);
  });

  it('estilo ainda carregando: espera o style.load; e recoloca a camada se o estilo recarregar', async () => {
    const f = fakeMap(false);
    attachGoogleImagery(f.map, KEY, { fetchFn: okFetch(), onError: vi.fn() });
    await flush();
    expect(f.sources.has(GOOGLE_SOURCE_ID)).toBe(false);
    f.emit('style.load');
    await flush();
    expect(f.sources.has(GOOGLE_SOURCE_ID)).toBe(true);
    // estilo recarregado: camadas e fontes somem
    f.sources.clear();
    f.layers.splice(f.layers.findIndex((l) => l.id === GOOGLE_LAYER_ID), 1);
    f.emit('style.load');
    await flush();
    expect(f.layers.some((l) => l.id === GOOGLE_LAYER_ID)).toBe(true);
  });

  it('créditos acompanham o movimento do mapa', async () => {
    vi.useFakeTimers();
    try {
      const f = fakeMap();
      const fetchFn = okFetch();
      attachGoogleImagery(f.map, KEY, { fetchFn, onError: vi.fn() });
      await vi.runAllTimersAsync();
      const views = () => fetchFn.mock.calls.filter(([u]) => String(u).includes('/tile/v1/viewport')).length;
      const before = views();
      f.emit('moveend');
      f.emit('moveend');
      await vi.runAllTimersAsync();
      expect(views()).toBe(before + 1);
    } finally {
      vi.useRealTimers();
    }
  });
});
