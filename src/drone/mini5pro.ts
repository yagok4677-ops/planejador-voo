export const MINI5PRO = {
  sensorWidthMm: 13.2,
  sensorHeightMm: 8.8,
  focalMm: 8.8,
  imageWidthPx: 8192,
  imageHeightPx: 6144,
  maxSpeedMs: 15, // A CONFIRMAR com KMZ real
  missionMaxSpeedMs: 10, // limite de segurança do app (pedido do usuário); o app recusa missões acima disso
  maxWaypoints: 200, // A CONFIRMAR com KMZ real
  batteryMinutes: 20,
  maxAltitudeM: 120,
  minAglM: 15,
} as const;
