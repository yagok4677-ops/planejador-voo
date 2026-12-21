import { MINI5PRO } from '../drone/mini5pro';
import { t } from '../i18n/pt';

export interface CameraSpec {
  sensorWidthMm: number;
  sensorHeightMm: number;
  focalMm: number;
  imageWidthPx: number;
  imageHeightPx: number;
}

/** Remove ruído de ponto flutuante (1e-9 m) para que 72 seja 72 e não 72.00000000000001. */
const clean = (n: number): number => Math.round(n * 1e9) / 1e9;

function checkAltitude(altitudeM: number): void {
  if (!Number.isFinite(altitudeM) || altitudeM <= 0) throw new Error(t.erroAltitude);
}

function checkOverlap(pct: number): void {
  if (!Number.isFinite(pct) || pct < 0 || pct > 95) throw new Error(t.erroSobreposicao);
}

/** Tamanho do pixel no chão, em cm/px (usa o lado longo do sensor). */
export function gsdCmPerPx(altitudeM: number, cam: CameraSpec = MINI5PRO): number {
  checkAltitude(altitudeM);
  return ((cam.sensorWidthMm * altitudeM) / (cam.focalMm * cam.imageWidthPx)) * 100;
}

/** Área coberta por uma foto. across = lado longo (transversal ao voo); along = lado curto (ao longo do voo). */
export function footprintM(altitudeM: number, cam: CameraSpec = MINI5PRO): { acrossM: number; alongM: number } {
  checkAltitude(altitudeM);
  return {
    acrossM: clean(altitudeM * (cam.sensorWidthMm / cam.focalMm)),
    alongM: clean(altitudeM * (cam.sensorHeightMm / cam.focalMm)),
  };
}

/** Distância entre linhas de voo para a sobreposição lateral desejada. */
export function lineSpacingM(altitudeM: number, sideOverlapPct: number, cam: CameraSpec = MINI5PRO): number {
  checkOverlap(sideOverlapPct);
  return footprintM(altitudeM, cam).acrossM * (1 - sideOverlapPct / 100);
}

/** Distância entre fotos na mesma linha para a sobreposição frontal desejada. */
export function photoSpacingM(altitudeM: number, frontOverlapPct: number, cam: CameraSpec = MINI5PRO): number {
  checkOverlap(frontOverlapPct);
  return footprintM(altitudeM, cam).alongM * (1 - frontOverlapPct / 100);
}
