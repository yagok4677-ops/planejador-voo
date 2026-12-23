import { gsdCmPerPx, photoSpacingM } from '../calc/photogrammetry';
import { MINI5PRO } from '../drone/mini5pro';
import { t } from '../i18n/pt';
import type { MissionParams } from './types';

/**
 * Assistente de levantamento: a partir da situação do lote, recomenda modo (grade simples/dupla), altura,
 * sobreposições, ângulo da câmera e velocidade. Regras usuais de fotogrametria (calls do app, A CONFIRMAR com o
 * app de processamento do usuário); as travas de segurança do planejamento continuam valendo depois de aplicar.
 */

export type Objetivo = 'planta' | 'modelo3d' | 'topografia';
export type Terreno = 'plano' | 'inclinado' | 'morro';
export type Detalhe = 'alto' | 'normal' | 'rapido';

export interface Situacao {
  objetivo: Objetivo;
  terreno: Terreno;
  /** Altura (m) do obstáculo mais alto na área: casa, árvore, coqueiro, poste, prédio. */
  obstaculoM: number;
  detalhe: Detalhe;
}

export type ParamsRecomendados = Pick<MissionParams, 'altitudeM' | 'frontOverlapPct' | 'sideOverlapPct' | 'gimbalPitchDeg' | 'speedMs'>;

export interface Recomendacao {
  mode: 'area' | 'gradeDupla';
  params: ParamsRecomendados;
  /** Detalhe obtido (cm por pixel) na altura recomendada. */
  gsdCm: number;
  /** Por que cada valor foi escolhido (pt). */
  motivos: string[];
  /** Cuidados (pt). */
  avisos: string[];
}

/** Detalhe alvo (cm/px) com a câmera de 50 MP do Mini 5 Pro. */
export const GSD_ALVO_CM: Record<Detalhe, number> = { alto: 1.2, normal: 2.0, rapido: 3.0 };
/** Folga mínima acima do obstáculo mais alto (m). */
export const FOLGA_OBSTACULO_M = 20;
/** Altura extra por desnível do terreno em relação à decolagem (m). */
const EXTRA_TERRENO_M: Record<Terreno, number> = { plano: 0, inclinado: 10, morro: 20 };
const SOBREPOSICAO: Record<Objetivo, [number, number]> = { planta: [75, 65], modelo3d: [80, 70], topografia: [80, 70] };
const EXTRA_SOBREPOSICAO: Record<Terreno, number> = { plano: 0, inclinado: 5, morro: 10 };
/** Teto de velocidade por objetivo (m/s): 3D e relevo pedem fotos mais nítidas. */
const TETO_VELOCIDADE: Record<Objetivo, number> = { planta: 8, modelo3d: 5, topografia: 6 };
/** Margem sobre o limite das fotos (o vento e as curvas variam a velocidade real). */
const MARGEM_FOTOS = 0.9;
export const ALTURA_MINIMA_RECOMENDADA_M = 30;

const floor1 = (n: number): number => Math.floor(n * 10 + 1e-9) / 10;

export function recomendar(s: Situacao, intervalS: number): Recomendacao {
  const motivos: string[] = [];
  const avisos: string[] = [];
  const obst = Number.isFinite(s.obstaculoM) && s.obstaculoM > 0 ? s.obstaculoM : 0;
  const gsd1m = gsdCmPerPx(1);
  const maxAlt = MINI5PRO.maxAltitudeM;

  // altura: a do detalhe pedido, mas nunca abaixo da folga sobre o obstáculo nem do mínimo recomendado;
  // terreno que sobe em relação à decolagem soma uma altura extra (a altura do drone é contada da decolagem)
  // 3D: metade do cm/px (voa mais baixo) para a câmera inclinada pegar as paredes com detalhe
  const gsdAlvo = GSD_ALVO_CM[s.detalhe] * (s.objetivo === 'modelo3d' ? 0.5 : 1);
  const alturaDetalhe = Math.floor(gsdAlvo / gsd1m + 1e-9);
  const alturaObstaculo = Math.ceil(obst + FOLGA_OBSTACULO_M);
  const extraTerreno = EXTRA_TERRENO_M[s.terreno];
  const semTeto = Math.max(alturaDetalhe, alturaObstaculo, ALTURA_MINIMA_RECOMENDADA_M) + extraTerreno;
  const altitudeM = Math.min(semTeto, maxAlt);
  if (semTeto > maxAlt) motivos.push(t.recMotivoTeto(maxAlt));
  else if (alturaObstaculo > alturaDetalhe && alturaObstaculo >= ALTURA_MINIMA_RECOMENDADA_M) motivos.push(t.recMotivoObstaculo(altitudeM, obst, FOLGA_OBSTACULO_M));
  else if (alturaDetalhe >= ALTURA_MINIMA_RECOMENDADA_M) motivos.push(t.recMotivoDetalhe(altitudeM, gsdAlvo));
  else motivos.push(t.recMotivoMinimo(ALTURA_MINIMA_RECOMENDADA_M));
  if (extraTerreno > 0 && semTeto <= maxAlt) motivos.push(t.recMotivoDesnivel(extraTerreno));
  if (obst + FOLGA_OBSTACULO_M > maxAlt) avisos.push(t.recAvisoObstaculoAlto(obst));
  if (s.terreno !== 'plano') avisos.push(t.recAvisoDesnivel);

  // sobreposição
  const [f0, s0] = SOBREPOSICAO[s.objetivo];
  const extra = EXTRA_SOBREPOSICAO[s.terreno];
  const frontOverlapPct = Math.min(90, f0 + extra);
  const sideOverlapPct = Math.min(85, s0 + extra);
  motivos.push(t.recMotivoSobreposicao(frontOverlapPct, sideOverlapPct, s.objetivo, s.terreno !== 'plano'));

  // modo e câmera
  const mode = s.objetivo === 'modelo3d' ? 'gradeDupla' : 'area';
  const gimbalPitchDeg = mode === 'gradeDupla' ? -60 : -90;
  motivos.push(mode === 'gradeDupla' ? t.recMotivoGradeDupla : t.recMotivoGrade(s.objetivo));

  // velocidade: mantém a sobreposição com o intervalo de fotos do DJI Fly, com margem e teto
  const maxFotos = photoSpacingM(altitudeM, frontOverlapPct) / intervalS;
  const teto = Math.min(TETO_VELOCIDADE[s.objetivo], MINI5PRO.missionMaxSpeedMs);
  const speedMs = Math.max(0.1, floor1(Math.min(maxFotos * MARGEM_FOTOS, teto)));
  motivos.push(t.recMotivoVelocidade(speedMs, intervalS));

  return {
    mode,
    params: { altitudeM, frontOverlapPct, sideOverlapPct, gimbalPitchDeg, speedMs },
    gsdCm: gsdCmPerPx(altitudeM),
    motivos,
    avisos,
  };
}
