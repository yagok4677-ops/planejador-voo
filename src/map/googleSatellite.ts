/**
 * Foto de satélite do Google (Map Tiles API, ladrilhos 2D) — só a imagem de fundo.
 * O relevo, o 3D e a conferência de segurança continuam no Mapbox.
 * A chave fica só neste aparelho (localStorage), nunca no código.
 */

const KEY_STORAGE = 'googleMapsKey';
const SOURCE_STORAGE = 'satelliteSource';
const API = 'https://tile.googleapis.com';

export const GOOGLE_SOURCE_ID = 'google-satellite';
export const GOOGLE_LAYER_ID = 'google-satellite-layer';

export type SatelliteSource = 'google' | 'mapbox';

/** Chave de API do Google: "AIza" + 35 caracteres. */
export function isValidGoogleKeyFormat(key: string): boolean {
  return /^AIza[0-9A-Za-z_-]{35}$/.test(key);
}

export function getGoogleKey(): string | null {
  try {
    return localStorage.getItem(KEY_STORAGE);
  } catch {
    return null;
  }
}

/** Guarda a chave; vazio apaga. Armazenamento cheio/bloqueado → false. */
export function setGoogleKey(key: string): boolean {
  try {
    if (key === '') localStorage.removeItem(KEY_STORAGE);
    else localStorage.setItem(KEY_STORAGE, key);
    return true;
  } catch {
    return false;
  }
}

/** Fonte da foto: escolha guardada; padrão Google quando há chave. Sem chave → sempre Mapbox. */
export function getSatelliteSource(): SatelliteSource {
  if (!getGoogleKey()) return 'mapbox';
  try {
    return localStorage.getItem(SOURCE_STORAGE) === 'mapbox' ? 'mapbox' : 'google';
  } catch {
    return 'google';
  }
}

export function setSatelliteSource(s: SatelliteSource): void {
  try {
    localStorage.setItem(SOURCE_STORAGE, s);
  } catch {
    // sem armazenamento: vale só nesta sessão
  }
}

/** Erro do Google: status HTTP (0 = sem internet / resposta inválida). */
export class GoogleTilesError extends Error {
  constructor(public readonly status: number) {
    super(`Google Map Tiles: ${status}`);
    this.name = 'GoogleTilesError';
  }
}

export interface GoogleSession {
  session: string;
  /** Validade em ms (epoch). */
  expiresAt: number;
}

type FetchFn = typeof fetch;

/** Cria a sessão de satélite (obrigatória antes de pedir ladrilhos). */
export async function createGoogleSession(key: string, fetchFn: FetchFn = fetch): Promise<GoogleSession> {
  let res: Response;
  try {
    res = await fetchFn(`${API}/v1/createSession?key=${encodeURIComponent(key)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mapType: 'satellite', language: 'pt-BR', region: 'BR', highDpi: true, scale: 'scaleFactor2x' }),
    });
  } catch {
    throw new GoogleTilesError(0);
  }
  if (!res.ok) throw new GoogleTilesError(res.status);
  const body = (await res.json().catch(() => null)) as { session?: unknown; expiry?: unknown } | null;
  if (!body || typeof body.session !== 'string' || body.session === '') throw new GoogleTilesError(0);
  const expirySec = Number(body.expiry);
  // sem validade informada: assume 1 dia (a sessão é renovada antes disso)
  const expiresAt = Number.isFinite(expirySec) && expirySec > 0 ? expirySec * 1000 : Date.now() + 86_400_000;
  return { session: body.session, expiresAt };
}

export function googleTileUrl(session: string, key: string): string {
  return `${API}/v1/2dtiles/{z}/{x}/{y}?session=${encodeURIComponent(session)}&key=${encodeURIComponent(key)}`;
}

export interface Bounds {
  north: number;
  south: number;
  east: number;
  west: number;
}

/** Texto de créditos das imagens da área visível (exigido pelo Google). Falha → ''. */
export async function fetchGoogleAttribution(
  session: string,
  key: string,
  b: Bounds,
  zoom: number,
  fetchFn: FetchFn = fetch,
): Promise<string> {
  const q = new URLSearchParams({
    session,
    key,
    zoom: String(Math.max(0, Math.floor(zoom))),
    north: String(b.north),
    south: String(b.south),
    east: String(b.east),
    west: String(b.west),
  });
  try {
    const res = await fetchFn(`${API}/tile/v1/viewport?${q.toString()}`);
    if (!res.ok) return '';
    const body = (await res.json().catch(() => null)) as { copyright?: unknown } | null;
    return typeof body?.copyright === 'string' ? body.copyright : '';
  } catch {
    return '';
  }
}

/** O erro do mapa veio da camada do Google? (não confundir com token do Mapbox recusado) */
export function isGoogleError(e: unknown): boolean {
  if (!e || typeof e !== 'object') return false;
  const ev = e as { sourceId?: unknown; error?: { url?: unknown; message?: unknown } };
  if (ev.sourceId === GOOGLE_SOURCE_ID) return true;
  const url = ev.error?.url;
  if (typeof url === 'string' && url.startsWith(API)) return true;
  const msg = ev.error?.message;
  return typeof msg === 'string' && msg.includes('tile.googleapis.com');
}
