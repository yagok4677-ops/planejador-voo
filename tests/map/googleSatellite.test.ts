// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  GOOGLE_LAYER_ID,
  GOOGLE_SOURCE_ID,
  GoogleTilesError,
  createGoogleSession,
  fetchGoogleAttribution,
  getGoogleKey,
  getSatelliteSource,
  googleTileUrl,
  isGoogleError,
  isValidGoogleKeyFormat,
  setGoogleKey,
  setSatelliteSource,
} from '../../src/map/googleSatellite';

const KEY = 'AIza' + 'a'.repeat(35);

beforeEach(() => localStorage.clear());

function okJson(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
}

describe('chave do Google', () => {
  it('formato: começa com AIza e tem 39 caracteres', () => {
    expect(isValidGoogleKeyFormat(KEY)).toBe(true);
    expect(isValidGoogleKeyFormat('AIza123')).toBe(false);
    expect(isValidGoogleKeyFormat('pk.' + 'a'.repeat(36))).toBe(false);
    expect(isValidGoogleKeyFormat('AIza' + 'a'.repeat(34) + ' ')).toBe(false);
    expect(isValidGoogleKeyFormat('')).toBe(false);
  });
  it('guarda no aparelho; vazio apaga', () => {
    expect(getGoogleKey()).toBeNull();
    expect(setGoogleKey(KEY)).toBe(true);
    expect(localStorage.getItem('googleMapsKey')).toBe(KEY);
    expect(getGoogleKey()).toBe(KEY);
    expect(setGoogleKey('')).toBe(true);
    expect(getGoogleKey()).toBeNull();
  });
  it('armazenamento bloqueado: não lança', () => {
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    try {
      expect(setGoogleKey(KEY)).toBe(false);
    } finally {
      spy.mockRestore();
    }
  });
});

describe('fonte do satélite', () => {
  it('padrão: Google quando há chave, senão Mapbox; a escolha fica guardada', () => {
    expect(getSatelliteSource()).toBe('mapbox');
    setGoogleKey(KEY);
    expect(getSatelliteSource()).toBe('google');
    setSatelliteSource('mapbox');
    expect(getSatelliteSource()).toBe('mapbox');
    setSatelliteSource('google');
    expect(getSatelliteSource()).toBe('google');
  });
  it('sem chave nunca usa Google, mesmo se escolhido antes', () => {
    setSatelliteSource('google');
    expect(getSatelliteSource()).toBe('mapbox');
  });
});

describe('sessão do Map Tiles API', () => {
  it('cria sessão de satélite em pt-BR e devolve o token e a validade', async () => {
    const fetchFn = vi.fn().mockResolvedValue(okJson({ session: 'S1', expiry: '1800000000', tileWidth: 512, tileHeight: 512, imageFormat: 'jpeg' }));
    const s = await createGoogleSession(KEY, fetchFn);
    expect(s).toEqual({ session: 'S1', expiresAt: 1800000000 * 1000 });
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe(`https://tile.googleapis.com/v1/createSession?key=${KEY}`);
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ mapType: 'satellite', language: 'pt-BR', region: 'BR', highDpi: true, scale: 'scaleFactor2x' });
  });
  it('recusa (403) ou cota (429) → GoogleTilesError com o status', async () => {
    for (const status of [403, 429]) {
      const fetchFn = vi.fn().mockResolvedValue(new Response('{}', { status }));
      await expect(createGoogleSession(KEY, fetchFn)).rejects.toMatchObject({ status });
    }
  });
  it('sem internet → GoogleTilesError status 0', async () => {
    const fetchFn = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    const err = await createGoogleSession(KEY, fetchFn).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GoogleTilesError);
    expect((err as GoogleTilesError).status).toBe(0);
  });
  it('resposta sem session → erro', async () => {
    const fetchFn = vi.fn().mockResolvedValue(okJson({}));
    await expect(createGoogleSession(KEY, fetchFn)).rejects.toBeInstanceOf(GoogleTilesError);
  });
  it('URL dos ladrilhos 2D', () => {
    expect(googleTileUrl('S1', KEY)).toBe(`https://tile.googleapis.com/v1/2dtiles/{z}/{x}/{y}?session=S1&key=${KEY}`);
  });
});

describe('créditos (copyright) do Google', () => {
  it('pede o texto da área visível e devolve o copyright', async () => {
    const fetchFn = vi.fn().mockResolvedValue(okJson({ copyright: 'Imagens ©2026 Airbus, Maxar Technologies', maxZoomRects: [] }));
    const txt = await fetchGoogleAttribution('S1', KEY, { north: -2.5, south: -2.6, east: -44.1, west: -44.2 }, 16.7, fetchFn);
    expect(txt).toBe('Imagens ©2026 Airbus, Maxar Technologies');
    const url = new URL(fetchFn.mock.calls[0][0]);
    expect(url.origin + url.pathname).toBe('https://tile.googleapis.com/tile/v1/viewport');
    expect(Object.fromEntries(url.searchParams)).toEqual({ session: 'S1', key: KEY, zoom: '16', north: '-2.5', south: '-2.6', east: '-44.1', west: '-44.2' });
  });
  it('falha → string vazia (o nome Google continua visível)', async () => {
    const fetchFn = vi.fn().mockResolvedValue(new Response('{}', { status: 500 }));
    expect(await fetchGoogleAttribution('S1', KEY, { north: 1, south: 0, east: 1, west: 0 }, 10, fetchFn)).toBe('');
  });
});

describe('erros do mapa vindos do Google', () => {
  it('reconhece pela fonte ou pela URL do Google', () => {
    expect(isGoogleError({ sourceId: GOOGLE_SOURCE_ID, error: { status: 403 } })).toBe(true);
    expect(isGoogleError({ error: { status: 403, url: 'https://tile.googleapis.com/v1/2dtiles/1/2/3?session=x' } })).toBe(true);
    expect(isGoogleError({ sourceId: 'composite', error: { status: 401 } })).toBe(false);
    expect(isGoogleError(null)).toBe(false);
    expect(GOOGLE_LAYER_ID).not.toBe(GOOGLE_SOURCE_ID);
  });
});
