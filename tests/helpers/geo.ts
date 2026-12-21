import { distance } from '@turf/turf';
import type { LngLat } from '../../src/mission/types';

const R = 6371008.8;
const deg = (rad: number): number => (rad * 180) / Math.PI;

/** Quadrado alinhado aos eixos (lado em metros), anel aberto (sem repetir o primeiro vértice). */
export function quadradoDeLado(sideM: number, center: LngLat): LngLat[] {
  const h = sideM / 2;
  const dLat = deg(h / R);
  const dLon = deg(h / (R * Math.cos((center[1] * Math.PI) / 180)));
  const [lon, lat] = center;
  return [
    [lon - dLon, lat - dLat],
    [lon + dLon, lat - dLat],
    [lon + dLon, lat + dLat],
    [lon - dLon, lat + dLat],
  ];
}

/** Gravata-borboleta: polígono auto-intersectado de ~100 m. */
export const gravataBorboleta: LngLat[] = [
  [-44.2, -2.55],
  [-44.1991, -2.5491],
  [-44.1991, -2.55],
  [-44.2, -2.5491],
];

/** Distância em metros entre dois pontos. */
export function distM(a: LngLat, b: LngLat): number {
  return distance(a, b, { units: 'meters' });
}
