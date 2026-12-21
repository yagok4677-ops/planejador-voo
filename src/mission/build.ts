import { MINI5PRO } from '../drone/mini5pro';
import { t } from '../i18n/pt';
import { buildArea, buildGradeDupla } from './area';
import { buildOrbit } from './orbit';
import type { BuildResult, Mission } from './types';
import { buildWaypoints } from './waypoints';

const MAX_ORBIT_POINTS = 360;

const failure = (error: string): BuildResult => ({ ok: false, error });
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * Valida os parâmetros de segurança ANTES de gerar a rota, depois escolhe o gerador pelo `mode`.
 * Nunca lança: qualquer problema volta como `{ ok: false, error }` em português.
 */
export function buildMission(m: Mission): BuildResult {
  try {
    if (!m || typeof m !== 'object' || !m.params) return failure(t.erroMissaoInvalida);
    const p = m.params;

    if (!isNum(p.speedMs) || p.speedMs <= 0) return failure(t.erroVelocidade);
    if (p.speedMs > MINI5PRO.missionMaxSpeedMs) return failure(t.erroVelocidadeMax);
    if (!isNum(p.gimbalPitchDeg) || p.gimbalPitchDeg < -90 || p.gimbalPitchDeg > 0) return failure(t.erroGimbal);

    switch (m.mode) {
      case 'area':
        return m.polygon ? buildArea(m.polygon, p) : failure(t.erroSemPoligono);
      case 'gradeDupla':
        return m.polygon ? buildGradeDupla(m.polygon, p) : failure(t.erroSemPoligono);
      case 'orbita':
        if (!m.orbit) return failure(t.erroSemOrbita);
        if (isNum(m.orbit.points) && m.orbit.points > MAX_ORBIT_POINTS) return failure(t.erroPontosOrbitaMax);
        return buildOrbit(m.orbit, p);
      case 'waypoints':
        return buildWaypoints(m.waypoints, p);
      default:
        return failure(t.erroMissaoInvalida);
    }
  } catch {
    return failure(t.erroMissaoInvalida);
  }
}
