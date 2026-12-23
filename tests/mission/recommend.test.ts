import { describe, expect, it } from 'vitest';
import { recomendar, type Situacao } from '../../src/mission/recommend';
import { gsdCmPerPx, photoSpacingM } from '../../src/calc/photogrammetry';
import { MINI5PRO } from '../../src/drone/mini5pro';

const base: Situacao = { objetivo: 'planta', terreno: 'plano', obstaculoM: 0, detalhe: 'normal' };

describe('assistente: recomendação pelo lote', () => {
  it('planta de lote plano, sem obstáculo: grade simples, câmera reta para baixo, detalhe ~2 cm/px', () => {
    const r = recomendar(base, 2);
    expect(r.mode).toBe('area');
    expect(r.params.gimbalPitchDeg).toBe(-90);
    expect(r.params.frontOverlapPct).toBe(75);
    expect(r.params.sideOverlapPct).toBe(65);
    expect(r.gsdCm).toBeCloseTo(gsdCmPerPx(r.params.altitudeM), 6);
    expect(r.gsdCm).toBeLessThanOrEqual(2.0 + 1e-9);
    expect(r.gsdCm).toBeGreaterThan(1.9);
    expect(r.avisos).toEqual([]);
    expect(r.motivos.length).toBeGreaterThan(0);
  });

  it('modelo 3D: grade dupla, câmera inclinada (-60°), sobreposição maior', () => {
    const r = recomendar({ ...base, objetivo: 'modelo3d' }, 2);
    expect(r.mode).toBe('gradeDupla');
    expect(r.params.gimbalPitchDeg).toBe(-60);
    expect(r.params.frontOverlapPct).toBe(80);
    expect(r.params.sideOverlapPct).toBe(70);
    // voa mais baixo que a planta para pegar as paredes (cerca de 1 cm/px)
    expect(r.params.altitudeM).toBeLessThan(recomendar(base, 2).params.altitudeM);
    expect(r.gsdCm).toBeLessThanOrEqual(1.0 + 1e-9);
  });

  it('mais detalhe = mais baixo; menos detalhe = mais alto (nunca acima de 120 m)', () => {
    const alto = recomendar({ ...base, detalhe: 'alto' }, 2).params.altitudeM;
    const normal = recomendar(base, 2).params.altitudeM;
    const rapido = recomendar({ ...base, detalhe: 'rapido' }, 2).params.altitudeM;
    expect(alto).toBeLessThan(normal);
    expect(normal).toBeLessThan(rapido);
    expect(rapido).toBeLessThanOrEqual(MINI5PRO.maxAltitudeM);
  });

  it('obstáculo alto: sobe para passar com folga de 20 m acima dele', () => {
    const r = recomendar({ ...base, detalhe: 'alto', obstaculoM: 60 }, 2);
    expect(r.params.altitudeM).toBe(80);
    expect(r.motivos.some((m) => m.includes('60 m'))).toBe(true);
    // obstáculo baixo não muda a altura do detalhe
    expect(recomendar({ ...base, detalhe: 'alto', obstaculoM: 30 }, 2).params.altitudeM).toBe(recomendar({ ...base, detalhe: 'alto' }, 2).params.altitudeM);
  });

  it('terreno inclinado/morro: mais sobreposição, mais altura e aviso para decolar do ponto mais alto', () => {
    const plano = recomendar({ ...base, detalhe: 'alto' }, 2);
    const morro = recomendar({ ...base, detalhe: 'alto', terreno: 'morro' }, 2);
    expect(morro.params.frontOverlapPct).toBeGreaterThan(plano.params.frontOverlapPct);
    expect(morro.params.sideOverlapPct).toBeGreaterThan(plano.params.sideOverlapPct);
    expect(morro.params.altitudeM).toBeGreaterThan(plano.params.altitudeM);
    expect(morro.avisos.some((a) => a.includes('ponto mais alto'))).toBe(true);
  });

  it('obstáculo que não deixa folga abaixo de 120 m: limita a 120 m e avisa para não voar em grade', () => {
    const r = recomendar({ ...base, obstaculoM: 110 }, 2);
    expect(r.params.altitudeM).toBe(120);
    expect(r.avisos.length).toBeGreaterThan(0);
  });

  it('velocidade mantém a sobreposição com o intervalo de fotos escolhido e respeita o teto por objetivo', () => {
    for (const intervalS of [2, 3, 5]) {
      for (const objetivo of ['planta', 'modelo3d', 'topografia'] as const) {
        const r = recomendar({ ...base, objetivo }, intervalS);
        const maxFoto = photoSpacingM(r.params.altitudeM, r.params.frontOverlapPct) / intervalS;
        expect(r.params.speedMs).toBeLessThanOrEqual(maxFoto + 1e-9);
        expect(r.params.speedMs).toBeLessThanOrEqual(MINI5PRO.missionMaxSpeedMs);
        expect(r.params.speedMs).toBeGreaterThan(0);
        expect(Math.round(r.params.speedMs * 10)).toBeCloseTo(r.params.speedMs * 10, 6); // passo de 0,1 m/s
        if (objetivo === 'modelo3d') expect(r.params.speedMs).toBeLessThanOrEqual(5);
      }
    }
  });

  it('altura sempre inteira, entre 30 e 120 m; obstáculo inválido (negativo/NaN) vale 0', () => {
    for (const obstaculoM of [-5, NaN, 0, 7.5]) {
      const r = recomendar({ ...base, detalhe: 'alto', obstaculoM }, 2);
      expect(Number.isInteger(r.params.altitudeM)).toBe(true);
      expect(r.params.altitudeM).toBeGreaterThanOrEqual(30);
      expect(r.params.altitudeM).toBeLessThanOrEqual(120);
    }
  });
});
