import { t } from '../i18n/pt';
import {
  GOOGLE_LAYER_ID,
  GOOGLE_SOURCE_ID,
  createGoogleSession,
  fetchGoogleAttribution,
  getSatelliteSource,
  googleTileUrl,
  isGoogleError,
  setSatelliteSource,
  type GoogleSession,
  type SatelliteSource,
} from './googleSatellite';

/** O mínimo do mapa que esta camada usa (permite um mapa falso nos testes). */
export interface ImageryMap {
  isStyleLoaded(): boolean | void;
  on(event: string, cb: (e?: unknown) => void): unknown;
  getStyle(): { layers?: { id: string; type: string }[] } | undefined;
  getSource(id: string): unknown;
  addSource(id: string, source: { type: 'raster'; tiles: string[]; tileSize: number; maxzoom: number }): unknown;
  removeSource(id: string): unknown;
  getLayer(id: string): unknown;
  addLayer(
    layer: { id: string; type: 'raster'; source: string; layout: { visibility: 'visible' | 'none' } },
    beforeId?: string,
  ): unknown;
  removeLayer(id: string): unknown;
  setLayoutProperty(id: string, prop: string, value: unknown): unknown;
  getBounds(): { getNorth(): number; getSouth(): number; getEast(): number; getWest(): number } | null;
  getZoom(): number;
  getContainer(): HTMLElement;
}

export interface ImageryOptions {
  fetchFn?: typeof fetch;
  /** Aviso não bloqueante (o mapa segue com o satélite do Mapbox). */
  onError?: (msg: string) => void;
}

/** Margem antes da validade da sessão para renovar (ms). */
const RENEW_MARGIN = 5 * 60_000;
const CREDIT_DEBOUNCE = 400;
/** Falhas seguidas de ladrilhos antes de voltar ao satélite do Mapbox. */
const MAX_TILE_ERRORS = 4;

/**
 * Coloca a foto de satélite do Google por cima da do Mapbox (abaixo dos nomes de ruas),
 * com botão para trocar Google/Mapbox e os créditos exigidos pelo Google.
 * Qualquer falha do Google → volta ao satélite do Mapbox e avisa; nada mais depende disto.
 */
export function attachGoogleImagery(map: ImageryMap, key: string, opts: ImageryOptions): void {
  const fetchFn = opts.fetchFn ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  let active: SatelliteSource = getSatelliteSource();
  let session: GoogleSession | null = null;
  let sessionPromise: Promise<GoogleSession> | null = null;
  /** Já renovou a sessão por causa de ladrilho recusado (uma vez por sessão). */
  let renewedAfterError = false;
  /** Já caiu para o Mapbox por falha (evita avisos repetidos). */
  let failed = false;
  let creditTimer: ReturnType<typeof setTimeout> | null = null;
  /** Renovando a sessão: erros dos ladrilhos antigos são ignorados até a camada nova entrar. */
  let renewing = false;
  /** Falhas seguidas de ladrilhos do Google desde o último ladrilho bom. */
  let errorCount = 0;
  /** Estilo pronto para receber camadas. Não usar isStyleLoaded() depois do style.load: ele fica falso enquanto ladrilhos carregam. */
  let styleReady = Boolean(map.isStyleLoaded());

  // ---- controles na tela ----
  const box = document.createElement('div');
  box.className = 'sat-controle';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'secundario';
  btn.dataset.action = 'trocar-satelite';
  const credit = document.createElement('p');
  credit.className = 'google-credito';
  const brand = document.createElement('strong');
  brand.textContent = 'Google';
  const creditText = document.createElement('span');
  credit.append(brand, creditText);
  const notice = document.createElement('p');
  notice.className = 'sat-aviso';
  notice.setAttribute('role', 'status');
  notice.hidden = true;
  box.append(btn, credit, notice);
  map.getContainer().append(box);

  const render = () => {
    btn.textContent = active === 'google' ? t.satGoogle : t.satMapbox;
    credit.hidden = active !== 'google';
  };

  const firstSymbolId = (): string | undefined => map.getStyle()?.layers?.find((l) => l.type === 'symbol')?.id;

  const removeLayer = () => {
    if (map.getLayer(GOOGLE_LAYER_ID)) map.removeLayer(GOOGLE_LAYER_ID);
    if (map.getSource(GOOGLE_SOURCE_ID)) map.removeSource(GOOGLE_SOURCE_ID);
  };

  const getSession = async (forceNew = false): Promise<GoogleSession> => {
    if (!forceNew && session && Date.now() < session.expiresAt - RENEW_MARGIN) return session;
    if (!forceNew && sessionPromise) return sessionPromise;
    sessionPromise = createGoogleSession(key, fetchFn);
    try {
      session = await sessionPromise;
      return session;
    } finally {
      sessionPromise = null;
    }
  };

  const setVisibility = (v: 'visible' | 'none') => {
    if (map.getLayer(GOOGLE_LAYER_ID)) map.setLayoutProperty(GOOGLE_LAYER_ID, 'visibility', v);
  };

  /** Garante a camada com a sessão atual (refaz se a sessão mudou). */
  const ensureLayer = async (forceNewSession = false): Promise<void> => {
    const old = session?.session;
    const s = await getSession(forceNewSession);
    if (!styleReady) return; // o style.load chama de novo
    if (map.getSource(GOOGLE_SOURCE_ID) && old === s.session) return;
    removeLayer();
    map.addSource(GOOGLE_SOURCE_ID, { type: 'raster', tiles: [googleTileUrl(s.session, key)], tileSize: 256, maxzoom: 22 });
    map.addLayer(
      { id: GOOGLE_LAYER_ID, type: 'raster', source: GOOGLE_SOURCE_ID, layout: { visibility: active === 'google' ? 'visible' : 'none' } },
      firstSymbolId(),
    );
  };

  const updateCredit = async () => {
    if (active !== 'google' || !session) return;
    const b = map.getBounds();
    if (!b) return;
    const txt = await fetchGoogleAttribution(
      session.session,
      key,
      { north: b.getNorth(), south: b.getSouth(), east: b.getEast(), west: b.getWest() },
      map.getZoom() + 1, // ladrilhos de 256 px: o nível pedido é o zoom do mapa + 1
      fetchFn,
    );
    creditText.textContent = txt ? ` · ${txt}` : '';
  };

  const scheduleCredit = () => {
    if (creditTimer) clearTimeout(creditTimer);
    creditTimer = setTimeout(() => {
      creditTimer = null;
      void updateCredit();
    }, CREDIT_DEBOUNCE);
  };

  /** Falha do Google: mostra o Mapbox nesta sessão (a escolha guardada não muda) e avisa uma vez. */
  const fallback = () => {
    active = 'mapbox';
    setVisibility('none');
    render();
    if (!failed) {
      failed = true;
      notice.textContent = t.erroGoogle;
      notice.hidden = false;
      setTimeout(() => {
        notice.hidden = true;
      }, 12_000);
      opts.onError?.(t.erroGoogle);
    }
  };

  const showGoogle = async (forceNewSession = false) => {
    if (forceNewSession) renewing = true;
    try {
      await ensureLayer(forceNewSession);
      if (active !== 'google') return; // trocou durante a espera
      setVisibility('visible');
      void updateCredit();
    } catch {
      fallback();
    } finally {
      if (forceNewSession) {
        renewing = false;
        errorCount = 0; // erros da sessão antiga não contam
      }
    }
  };

  btn.addEventListener('click', () => {
    active = active === 'google' ? 'mapbox' : 'google';
    setSatelliteSource(active);
    render();
    if (active === 'google') {
      failed = false;
      renewedAfterError = false;
      errorCount = 0;
      void showGoogle();
    } else {
      setVisibility('none');
    }
  });

  map.on('style.load', () => {
    styleReady = true;
    if (active === 'google') void showGoogle();
  });
  map.on('moveend', () => {
    if (active !== 'google') return;
    // sessão perto de vencer: renova antes que os ladrilhos comecem a falhar
    if (session && !renewing && Date.now() >= session.expiresAt - RENEW_MARGIN) void showGoogle(true);
    scheduleCredit();
  });
  // ladrilho do Google carregou: a sessão está boa (zera contagem de falhas)
  map.on('data', (e) => {
    const ev = e as { sourceId?: string; tile?: unknown };
    if (ev.sourceId === GOOGLE_SOURCE_ID && ev.tile) {
      errorCount = 0;
      renewedAfterError = false;
    }
  });
  map.on('error', (e) => {
    if (!isGoogleError(e) || active !== 'google' || renewing) return;
    const status = (e as { error?: { status?: number } }).error?.status ?? 0;
    if (status === 404) return; // sem foto naquele ladrilho: o Mapbox aparece por baixo
    if ((status === 400 || status === 401 || status === 403) && !renewedAfterError) {
      // sessão vencida ou inválida: tenta uma sessão nova uma vez
      renewedAfterError = true;
      void showGoogle(true);
      return;
    }
    // recusa repetida, cota (429), sem internet ou erro do servidor: depois de algumas falhas, volta ao Mapbox
    errorCount += 1;
    if (errorCount >= MAX_TILE_ERRORS) fallback();
  });

  render();
  if (active === 'google' && styleReady) void showGoogle();
}
