import { photoSpacingM } from '../calc/photogrammetry';
import { t } from '../i18n/pt';
import type { MissionMode, MissionParams } from './types';

/**
 * Fotos de Área/Grade dupla: o DJI Fly não dispara fotos por distância a partir do KMZ, então o usuário liga a
 * foto por intervalo no DJI Fly (2, 3 ou 5 s). Para manter a sobreposição frontal, a velocidade não pode passar
 * de distância entre fotos ÷ intervalo. 2 s só funciona em 12 MP; em 50 MP use 5 s — A CONFIRMAR em campo.
 */
export const PHOTO_INTERVAL_OPTIONS_S = [2, 3, 5] as const;
export const DEFAULT_PHOTO_INTERVAL_S = 2;

export const isPhotoIntervalOption = (v: unknown): v is number => (PHOTO_INTERVAL_OPTIONS_S as readonly unknown[]).includes(v);

/** Intervalo escolhido (ausente/inválido → 2 s). */
export function cameraIntervalS(p: Pick<MissionParams, 'photoIntervalS'>): number {
  return isPhotoIntervalOption(p.photoIntervalS) ? p.photoIntervalS : DEFAULT_PHOTO_INTERVAL_S;
}

/** Velocidade máxima (m/s) que mantém a sobreposição com fotos a cada `intervalS`. */
export function maxSpeedForPhotosMs(photoIntervalM: number, intervalS: number): number {
  return photoIntervalM / intervalS;
}

/** Velocidade padrão de Área/Grade dupla: min(5, espaçamento ÷ 2 s), arredondada para baixo em 0,1 m/s. */
export function defaultAreaSpeedMs(altitudeM: number, frontOverlapPct: number): number {
  const max = maxSpeedForPhotosMs(photoSpacingM(altitudeM, frontOverlapPct), DEFAULT_PHOTO_INTERVAL_S);
  return Math.min(5, Math.floor(max * 10 + 1e-9) / 10);
}

const fmt1 = (n: number): string => new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(n);
const floor1 = (n: number): number => Math.floor(n * 10 + 1e-9) / 10;

/**
 * Texto do limite de velocidade das fotos (o mesmo no bloqueio da exportação e no aviso dos Números), ou null se a
 * velocidade mantém a sobreposição (tolerância 1e-9).
 */
export function photoSpeedLimitText(photoIntervalM: number | null, intervalS: number, speedMs: number): string | null {
  if (photoIntervalM === null || !Number.isFinite(photoIntervalM) || !Number.isFinite(speedMs)) return null;
  const max = maxSpeedForPhotosMs(photoIntervalM, intervalS);
  return speedMs <= max + 1e-9 ? null : t.bloqueioIntervaloFotos(intervalS, fmt1(floor1(max)));
}

/**
 * Parâmetros ao entrar em Área/Grade dupla: garante o intervalo (padrão 2 s) e, se a velocidade atual passar do limite
 * das fotos, troca pela padrão (defaultAreaSpeedMs) — ou pelo limite, para baixo em 0,1, se a padrão também passar
 * (ex.: 5 s). Dentro do limite a velocidade não muda. Outros modos: inalterados.
 */
export function paramsForPhotoMode(mode: MissionMode, p: MissionParams): MissionParams {
  if (mode !== 'area' && mode !== 'gradeDupla') return p;
  const intervalS = cameraIntervalS(p);
  const out: MissionParams = { ...p, photoIntervalS: intervalS };
  let spacing: number;
  try {
    spacing = photoSpacingM(p.altitudeM, p.frontOverlapPct);
  } catch {
    return out; // parâmetros inválidos: o painel de parâmetros mostra o erro
  }
  if (!Number.isFinite(spacing) || spacing <= 0) return out;
  const max = maxSpeedForPhotosMs(spacing, intervalS);
  if (p.speedMs <= max + 1e-9) return out;
  return { ...out, speedMs: Math.min(defaultAreaSpeedMs(p.altitudeM, p.frontOverlapPct), floor1(max)) };
}
