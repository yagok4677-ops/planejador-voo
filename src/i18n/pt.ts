export const t = {
  appTitle: 'Planejador de Voo',
  erroSobreposicao: 'A sobreposição deve estar entre 0% e 95%.',
  erroAltitude: 'A altura de voo deve ser maior que zero.',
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
