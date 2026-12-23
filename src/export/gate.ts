import { MINI5PRO } from '../drone/mini5pro';
import { t } from '../i18n/pt';
import { warningText, type PreviewWarning } from '../map/previewMath';
import { maxSpeedForPhotosMs } from '../mission/photoInterval';

/**
 * Regras de bloqueio da exportação (puras). Três listas:
 * - `blocks`: bloqueiam SEMPRE, sem como liberar (parâmetros inválidos / velocidade > 10 m/s, relevo desconhecido,
 *   arquivo relido diferente da prévia, pontos demais numa parte, velocidade de trânsito > 10 m/s, sem decolagem);
 * - `confirmations`: um por aviso (abaixoMin, acimaMax, acimaMaxSolo, parte acima da bateria), cada um confirmado;
 * - `checklist`: itens pré-voo obrigatórios (+ decolagem automática e foto por intervalo, quando for o caso).
 * O download só libera com `blocks` vazio e TODOS os ids de confirmations + checklist marcados.
 */

export interface GatePartInput {
  waypoints: number;
  /** Diferenças da releitura (compareToPreview). */
  mismatches: string[];
  /** Erro ao gerar ou reler o KMZ desta parte. */
  error: string | null;
  /** Velocidade de trânsito relida do arquivo. */
  transitSpeedMs: number | null;
}

export interface GateInput {
  /** Erro de buildMission (texto pt) ou null. */
  buildError: string | null;
  hasTakeoff: boolean;
  speedMs: number;
  parts: GatePartInput[];
  /** previewWarnings (pontos + trechos a cada 10 m, ida e volta incluídas). */
  warnings: PreviewWarning[];
  /** partBudgetWarnings. */
  budget: { part: number; minutes: number }[];
  takeoffAuto: boolean;
  /** Distância entre fotos (m) de Área/Grade dupla, ou null (fotos só por ação). */
  photoIntervalM: number | null;
  /** Intervalo (s) da foto por intervalo escolhido para o DJI Fly. */
  cameraIntervalS: number;
}

export interface GateItem {
  id: string;
  text: string;
}

export interface GateResult {
  blocks: string[];
  confirmations: GateItem[];
  checklist: GateItem[];
}

const fmt1 = (n: number): string => new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(n);

function warningId(w: Exclude<PreviewWarning, { kind: 'semRelevo' }>): string {
  return 'index' in w ? `${w.kind}:p${w.part}:i${w.index}` : `${w.kind}:p${w.part}:s${w.segmentIndex}`;
}

export function evaluateGate(
  input: GateInput,
  cam: { maxWaypoints: number; missionMaxSpeedMs: number } = MINI5PRO,
): GateResult {
  const blocks: string[] = [];
  const confirmations: GateItem[] = [];

  if (input.buildError !== null) blocks.push(input.buildError);
  if (!input.hasTakeoff) blocks.push(t.bloqueioSemDecolagem);
  if (!(Number.isFinite(input.speedMs) && input.speedMs > 0 && input.speedMs <= cam.missionMaxSpeedMs)) blocks.push(t.bloqueioVelocidade);
  if (input.buildError === null && input.hasTakeoff && input.parts.length === 0) blocks.push(t.erroMissaoInvalida);

  input.parts.forEach((p, i) => {
    const n = i + 1;
    if (p.error !== null) blocks.push(t.bloqueioArquivoErro(n, p.error));
    for (const d of p.mismatches) blocks.push(t.bloqueioArquivo(n, d));
    if (!(p.waypoints <= cam.maxWaypoints)) blocks.push(t.bloqueioPontosDemais(n, p.waypoints, cam.maxWaypoints));
    if (p.error === null && !(p.transitSpeedMs !== null && p.transitSpeedMs > 0 && p.transitSpeedMs <= cam.missionMaxSpeedMs)) {
      blocks.push(t.bloqueioTransito(n));
    }
  });

  // fotos por intervalo no DJI Fly: acima de distância ÷ intervalo a sobreposição frontal não é mantida
  const photosM = input.photoIntervalM;
  if (photosM !== null && Number.isFinite(input.speedMs)) {
    const max = maxSpeedForPhotosMs(photosM, input.cameraIntervalS);
    if (!(input.speedMs <= max + 1e-9)) blocks.push(t.bloqueioIntervaloFotos(input.cameraIntervalS, fmt1(Math.floor(max * 10 + 1e-9) / 10)));
  }

  let unknownTerrain = false;
  for (const w of input.warnings) {
    if (w.kind === 'semRelevo') {
      unknownTerrain = true;
      continue;
    }
    confirmations.push({ id: warningId(w), text: t.confirmarAviso(warningText(w)) });
  }
  if (unknownTerrain) blocks.push(t.bloqueioSemRelevo);

  for (const b of input.budget) {
    confirmations.push({ id: `bateria:p${b.part}`, text: t.confirmarBateria(b.part + 1, fmt1(b.minutes)) });
  }

  const checklist: GateItem[] = [
    { id: 'formato', text: t.checkFormato },
    { id: 'rth', text: t.checkRth },
    { id: 'rthPredefinido', text: t.checkRthPredefinido },
    { id: 'sinalPerdido', text: t.checkSinalPerdido },
    { id: 'bateria', text: t.checkBateria },
    { id: 'pessoas', text: t.checkPessoas },
    { id: 'obstaculos', text: t.checkObstaculos },
    { id: 'visada', text: t.checkVisada },
    { id: 'naoSalvar', text: t.checkNaoSalvar },
  ];
  // ponto de decolagem: sempre (as alturas contam a partir dele)
  checklist.push({ id: 'decolagem', text: input.takeoffAuto ? t.checkDecolagem : t.checkDecolagemManual });
  if (photosM !== null) checklist.push({ id: 'intervaloFotos', text: t.checkIntervaloFotos(input.cameraIntervalS) });
  return { blocks, confirmations, checklist };
}

/** Download liberado: nenhum bloqueio e todos os itens (confirmações + checklist) marcados. */
export function canDownload(g: GateResult, checked: ReadonlySet<string>): boolean {
  if (g.blocks.length > 0) return false;
  return [...g.confirmations, ...g.checklist].every((i) => checked.has(i.id));
}
