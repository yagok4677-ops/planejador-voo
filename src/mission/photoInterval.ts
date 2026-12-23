import { photoSpacingM } from '../calc/photogrammetry';
import type { MissionParams } from './types';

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
