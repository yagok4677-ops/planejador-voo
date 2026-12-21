export const t = {
  appTitle: 'Planejador de Voo',
  erroSobreposicao: 'A sobreposição deve estar entre 0% e 95%.',
  erroAltitude: 'A altura de voo deve ser maior que zero.',
  erroPoligonoPoucosPontos: 'Desenhe pelo menos 3 pontos para formar a área.',
  erroPoligonoAutoIntersectado: 'A área não pode ter linhas que se cruzam. Ajuste os pontos.',
  erroPoligonoPequeno: 'A área é menor que uma foto nessa altura. Desenhe uma área maior ou reduza a altura.',
  erroParametrosInvalidos: 'Parâmetros de voo inválidos. Confira a margem e o ângulo.',
} as const;

/** Lê número digitado em pt-BR: aceita vírgula decimal e ponto como milhar. Inválido => null. */
export function parseNumberPt(text: string): number | null {
  const s = text.replace(/\s+/g, '');
  if (s === '') return null;
  const normalized = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s;
  if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(normalized)) return null;
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}
