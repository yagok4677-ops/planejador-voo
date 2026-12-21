export const t = {
  appTitle: 'Planejador de Voo',
  erroSobreposicao: 'A sobreposição deve estar entre 0% e 95%.',
  erroAltitude: 'A altura de voo deve ser maior que zero.',
  erroPoligonoPoucosPontos: 'Desenhe pelo menos 3 pontos para formar a área.',
  erroPoligonoAutoIntersectado: 'A área não pode ter linhas que se cruzam. Ajuste os pontos.',
  erroPoligonoPequeno: 'A área é menor que uma foto nessa altura. Desenhe uma área maior ou reduza a altura.',
  erroParametrosInvalidos: 'Parâmetros de voo inválidos. Confira a margem e o ângulo.',
  erroSemPontos: 'Marque pelo menos 2 pontos no mapa para formar a rota.',
  erroRaioOrbita: 'O raio da órbita deve ser de pelo menos 5 m.',
  erroPontosOrbita: 'A órbita precisa de pelo menos 3 pontos por volta (número inteiro).',
  erroAltitudePonto: 'A altura de cada ponto deve ser maior que zero.',
  erroAcaoInvalidaNoPonto: (n: number): string =>
    `Ação inválida no ponto ${n}. Giro: número em graus; câmera: de −90° a 0°; espera: de 0 a 300 s.`,
  erroVelocidadeMax: 'A velocidade da missão não pode passar de 10 m/s. Reduza a velocidade.',
  erroVelocidade: 'A velocidade deve ser maior que zero.',
  erroGimbal: 'A inclinação da câmera deve ficar entre −90° e 0°.',
  erroSemPoligono: 'Desenhe a área no mapa antes de gerar a rota.',
  erroSemOrbita: 'Defina o centro e o raio da órbita no mapa antes de gerar a rota.',
  erroPontosOrbitaMax: 'A órbita aceita no máximo 360 pontos por volta.',
  erroMissaoInvalida: 'Missão inválida. Confira os dados e tente de novo.',
  erroArquivoInvalido: 'Arquivo inválido. Escolha um arquivo de missão exportado por este app.',
  erroVersaoDesconhecida: 'Este arquivo é de uma versão desconhecida do app e não pôde ser aberto.',
  sufixoImportada: ' (importada)',
  erroPosicaoInvalida: 'A posição de um dos pontos é inválida.',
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
