import { describe, expect, it } from 'vitest';
import { canDownload, evaluateGate, type GateInput } from '../../src/export/gate';
import { t } from '../../src/i18n/pt';
import type { PreviewWarning } from '../../src/map/previewMath';

const ok = (over: Partial<GateInput> = {}): GateInput => ({
  buildError: null,
  hasTakeoff: true,
  speedMs: 5,
  parts: [{ waypoints: 10, mismatches: [], error: null, transitSpeedMs: 5 }],
  warnings: [],
  budget: [],
  takeoffAuto: false,
  photoIntervalM: null,
  cameraIntervalS: 2,
  ...over,
});

const BASE = ['formato', 'rth', 'rthPredefinido', 'sinalPerdido', 'bateria', 'pessoas', 'obstaculos', 'visada', 'naoSalvar', 'decolagem'];
const all = (g: ReturnType<typeof evaluateGate>): Set<string> => new Set([...g.confirmations, ...g.checklist].map((i) => i.id));

const low: PreviewWarning = { kind: 'abaixoMin', part: 0, index: 3, aglM: 8, altitudeM: 20 };
const lowSeg: PreviewWarning = {
  kind: 'abaixoMin', part: 1, segmentIndex: 4, leg: 'rota', from: 2, to: 3, distanceAlongM: 20, pos: [0, 0], absAltM: 10, aglM: 5,
};
const high: PreviewWarning = { kind: 'acimaMax', part: 0, index: 1, aglM: 130, altitudeM: 130 };
const highSolo: PreviewWarning = { kind: 'acimaMaxSolo', part: 0, index: 2, aglM: 140, altitudeM: 100 };

describe('evaluateGate: sem problemas', () => {
  it('sem bloqueios, sem confirmações; checklist básico obrigatório', () => {
    const g = evaluateGate(ok());
    expect(g.blocks).toEqual([]);
    expect(g.confirmations).toEqual([]);
    expect(g.checklist.map((i) => i.id)).toEqual(BASE);
    expect(g.checklist.find((i) => i.id === 'formato')!.text).toBe(t.checkFormato);
  });
});

describe('evaluateGate: bloqueia SEMPRE (sem como liberar)', () => {
  it.each([
    ['erro ao montar a missão', ok({ buildError: 'A velocidade da missão não pode passar de 10 m/s.' })],
    ['sem decolagem', ok({ hasTakeoff: false })],
    ['velocidade 12 m/s', ok({ speedMs: 12 })],
    ['velocidade 10,01 m/s', ok({ speedMs: 10.01 })],
    ['velocidade 0', ok({ speedMs: 0 })],
    ['velocidade NaN', ok({ speedMs: Number.NaN })],
    ['relevo desconhecido', ok({ warnings: [{ kind: 'semRelevo' }] })],
    ['arquivo relido diferente', ok({ parts: [{ waypoints: 10, mismatches: ['No ponto 3, ...'], error: null, transitSpeedMs: 5 }] })],
    ['erro ao gerar/reler', ok({ parts: [{ waypoints: 10, mismatches: [], error: 'zip', transitSpeedMs: null }] })],
    ['pontos demais', ok({ parts: [{ waypoints: 201, mismatches: [], error: null, transitSpeedMs: 5 }] })],
    ['trânsito acima de 10', ok({ parts: [{ waypoints: 10, mismatches: [], error: null, transitSpeedMs: 10.5 }] })],
    ['trânsito desconhecido', ok({ parts: [{ waypoints: 10, mismatches: [], error: null, transitSpeedMs: null }] })],
    ['nenhuma parte', ok({ parts: [] })],
  ])('%s', (_name, input) => {
    const g = evaluateGate(input);
    expect(g.blocks.length).toBeGreaterThan(0);
    // nem marcando tudo libera
    expect(canDownload(g, all(g))).toBe(false);
  });

  it('semRelevo aparece uma vez só, mesmo com vários avisos', () => {
    const g = evaluateGate(ok({ warnings: [{ kind: 'semRelevo' }, low, { kind: 'semRelevo' }] }));
    expect(g.blocks.filter((b) => b === t.bloqueioSemRelevo)).toHaveLength(1);
  });

  it('cada diferença do arquivo vira um bloqueio com a parte', () => {
    const g = evaluateGate(ok({ parts: [
      { waypoints: 5, mismatches: [], error: null, transitSpeedMs: 5 },
      { waypoints: 5, mismatches: ['a', 'b'], error: null, transitSpeedMs: 5 },
    ] }));
    expect(g.blocks).toEqual([t.bloqueioArquivo(2, 'a'), t.bloqueioArquivo(2, 'b')]);
  });

  it('o erro de montagem é mostrado como veio', () => {
    expect(evaluateGate(ok({ buildError: 'xyz' })).blocks).toContain('xyz');
  });
});

describe('evaluateGate: libera só com confirmação item por item', () => {
  it('abaixoMin (ponto e trecho), acimaMax, acimaMaxSolo e bateria viram confirmações, não bloqueios', () => {
    const g = evaluateGate(ok({ warnings: [low, lowSeg, high, highSolo], budget: [{ part: 0, minutes: 23.4 }] }));
    expect(g.blocks).toEqual([]);
    const ids = g.confirmations.map((c) => c.id);
    expect(ids).toEqual(['abaixoMin:p0:i3', 'abaixoMin:p1:s4', 'acimaMax:p0:i1', 'acimaMaxSolo:p0:i2', 'bateria:p0']);
    expect(new Set(ids).size).toBe(ids.length);
    expect(g.confirmations[0].text).toContain('Parte 1, ponto 4');
    expect(g.confirmations[4].text).toContain('23,4');
  });

  it('canDownload: falta uma confirmação → não; todas → sim', () => {
    const g = evaluateGate(ok({ warnings: [low, high], budget: [{ part: 0, minutes: 21 }] }));
    const checked = all(g);
    expect(canDownload(g, checked)).toBe(true);
    for (const id of checked) {
      const less = new Set(checked);
      less.delete(id);
      expect(canDownload(g, less)).toBe(false);
    }
  });

  it('marcar ids que não existem não libera', () => {
    const g = evaluateGate(ok({ warnings: [low] }));
    expect(canDownload(g, new Set(['x', 'y', ...BASE]))).toBe(false);
  });

  it('checklist vazio não marcado → bloqueado', () => {
    expect(canDownload(evaluateGate(ok()), new Set())).toBe(false);
    expect(canDownload(evaluateGate(ok()), new Set(BASE))).toBe(true);
  });
});

describe('evaluateGate: itens condicionais do checklist', () => {
  it('decolagem automática → "Confirmei que vou decolar do ponto marcado"', () => {
    const g = evaluateGate(ok({ takeoffAuto: true }));
    const item = g.checklist.find((i) => i.id === 'decolagem');
    expect(item?.text).toBe(t.checkDecolagem);
    expect(item?.text).toContain('Confirmei que vou decolar do ponto marcado');
    expect(canDownload(g, new Set(BASE.filter((id) => id !== 'decolagem')))).toBe(false);
  });
  it('decolagem marcada pelo usuário → item com o texto de decolagem manual (sempre presente)', () => {
    const g = evaluateGate(ok({ takeoffAuto: false }));
    expect(g.checklist.find((i) => i.id === 'decolagem')?.text).toBe(t.checkDecolagemManual);
    expect(t.checkDecolagemManual).toBe('Vou decolar exatamente do ponto marcado no mapa (as alturas contam a partir dele)');
  });
  it('itens de RTH predefinido e de perda de sinal', () => {
    const g = evaluateGate(ok());
    expect(g.checklist.find((i) => i.id === 'sinalPerdido')?.text).toBe('No DJI Fly, a ação ao perder sinal está em Retornar (RTH)');
    expect(g.checklist.find((i) => i.id === 'rthPredefinido')?.text).toBe(
      'No DJI Fly, o RTH avançado está em Predefinido (não Otimizado), com a altura de retorno acima dos obstáculos',
    );
  });
  it('fotos por intervalo → item com o intervalo escolhido, exato', () => {
    const g = evaluateGate(ok({ photoIntervalM: 8.16, cameraIntervalS: 2, speedMs: 4 }));
    expect(g.blocks).toEqual([]);
    expect(g.checklist.find((i) => i.id === 'intervaloFotos')?.text).toBe('Liguei no DJI Fly a foto por intervalo a cada 2 s');
  });
});

describe('evaluateGate: velocidade x intervalo de fotos (bloqueia sempre)', () => {
  it('5 m/s com fotos a cada 2 s e 8,16 m entre fotos → bloqueia citando 4,0 m/s', () => {
    const g = evaluateGate(ok({ photoIntervalM: 8.16, cameraIntervalS: 2, speedMs: 5 }));
    expect(g.blocks).toContain('Com fotos a cada 2 s, a velocidade máxima é 4,0 m/s para manter a sobreposição — reduza a velocidade.');
    expect(canDownload(g, all(g))).toBe(false);
  });
  it('limite exato passa (tolerância 1e-9); um pouco acima bloqueia', () => {
    expect(evaluateGate(ok({ photoIntervalM: 8, cameraIntervalS: 2, speedMs: 4 })).blocks).toEqual([]);
    expect(evaluateGate(ok({ photoIntervalM: 8, cameraIntervalS: 2, speedMs: 4.0001 })).blocks.length).toBe(1);
  });
  it('fotos a cada 5 s a 48 m (8,16 m) → máximo 1,6 m/s', () => {
    expect(evaluateGate(ok({ photoIntervalM: 8.16, cameraIntervalS: 5, speedMs: 1.6 })).blocks).toEqual([]);
    expect(evaluateGate(ok({ photoIntervalM: 8.16, cameraIntervalS: 5, speedMs: 1.7 })).blocks).toEqual([t.bloqueioIntervaloFotos(5, '1,6')]);
  });
});
