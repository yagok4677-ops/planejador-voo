import type { FlightPath, LngLat } from '../mission/types';

/**
 * Conferência de altura sobre o terreno feita pela Prévia 3D (só ela tem as cotas do relevo).
 * A prévia publica quantos avisos achou e para qual rota (assinatura); o painel de números mostra
 * "não conferida" enquanto a prévia não rodou para a rota ATUAL (rota, alturas, partes ou decolagem mudaram).
 */
export interface GroundCheckResult {
  signature: string;
  warnings: number;
}

export interface GroundCheck {
  publish(signature: string, warnings: number): void;
  /** Esquece a conferência (ex.: a prévia não conseguiu ser desenhada). */
  clear(): void;
  get(): GroundCheckResult | null;
  onChange(cb: () => void): () => void;
}

export function createGroundCheck(): GroundCheck {
  let current: GroundCheckResult | null = null;
  const listeners = new Set<() => void>();
  const emit = (): void => {
    for (const cb of [...listeners]) cb();
  };
  return {
    publish(signature, warnings) {
      current = { signature, warnings };
      emit();
    },
    clear() {
      current = null;
      emit();
    },
    get: () => current,
    onChange(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  };
}

/** Assinatura do que os avisos de altura dependem (fora o relevo): pontos de cada parte e decolagem. */
export function groundSignature(parts: FlightPath[], takeoff: LngLat | null): string {
  return JSON.stringify([takeoff, parts.map((p) => p.points.map((pt) => [pt.pos[0], pt.pos[1], pt.altitudeM]))]);
}

export type GroundStatus = { kind: 'naoConferida' } | { kind: 'ok' } | { kind: 'avisos'; n: number };

export function groundStatus(check: GroundCheckResult | null, signature: string): GroundStatus {
  if (!check || check.signature !== signature) return { kind: 'naoConferida' };
  return check.warnings > 0 ? { kind: 'avisos', n: check.warnings } : { kind: 'ok' };
}
