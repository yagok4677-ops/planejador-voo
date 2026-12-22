export const MINI5PRO = {
  sensorWidthMm: 13.2,
  sensorHeightMm: 8.8,
  focalMm: 8.8,
  imageWidthPx: 8192,
  imageHeightPx: 6144,
  maxSpeedMs: 15, // A CONFIRMAR com KMZ real
  missionMaxSpeedMs: 10, // limite de segurança do app (pedido do usuário); o app recusa missões acima disso
  maxWaypoints: 200, // A CONFIRMAR com KMZ real
  batteryMinutes: 20, // padrão; o usuário muda em Configurações (5–30 min)
  climbMs: 3, // velocidade vertical (subida/descida) usada nos tempos — A CONFIRMAR em campo
  minPhotoIntervalS: 2, // menor intervalo entre fotos que a câmera acompanha — A CONFIRMAR em campo
  maxAltitudeM: 120,
  minAglM: 15,
} as const;
