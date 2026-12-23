import { describe, expect, it } from 'vitest';
import { FOLGA_OBSTACULO_M, INTERVALO_RECOMENDADO_S, recomendar, type Situacao } from '../../src/mission/recommend';
import { gsdCmPerPx, photoSpacingM } from '../../src/calc/photogrammetry';
import { MINI5PRO } from '../../src/drone/mini5pro';

const base: Situacao = { objetivo: 'planta', terreno: 'plano', obstaculoM: 0, detalhe: 'normal' };

describe('assistente: recomendação pelo lote', () => {
  it('planta de lote plano, sem obstáculo: grade simples, câmera reta para baixo, detalhe ~2 cm/px', () => {
    const r = recomendar(base);
    expect(r.podeAplicar).toBe(true);
    expect(r.mode).toBe('area');
    expect(r.params.gimbalPitchDeg).toBe(-90);
    expect(r.params.frontOverlapPct).toBe(75);
    expect(r.params.sideOverlapPct).toBe(65);
    expect(r.gsdCm).toBeCloseTo(gsdCmPerPx(r.params.altitudeM), 6);
    expect(r.gsdCm).toBeLessThanOrEqual(2.0 + 1e-9);
    expect(r.gsdCm).toBeGreaterThan(1.9);
    expect(r.avisos).toEqual([]);
  });

  it('fotos a cada 5 s (funciona em 50 MP, a mesma câmera dos cm/px)', () => {
    expect(INTERVALO_RECOMENDADO_S).toBe(5);
    expect(recomendar(base).params.photoIntervalS).toBe(5);
    expect(recomendar(base).motivos.some((m) => m.includes('5 s'))).toBe(true);
  });

  it('modelo 3D: grade dupla, câmera inclinada (-60°), mais sobreposição, mais baixo que a planta', () => {
    const r = recomendar({ ...base, objetivo: 'modelo3d' });
    expect(r.mode).toBe('gradeDupla');
    expect(r.params.gimbalPitchDeg).toBe(-60);
    expect(r.params.frontOverlapPct).toBe(80);
    expect(r.params.sideOverlapPct).toBe(70);
    expect(r.params.altitudeM).toBeLessThan(recomendar(base).params.altitudeM);
    expect(r.gsdCm).toBeLessThanOrEqual(1.0 + 1e-9);
  });

  it('mais detalhe = mais baixo; menos detalhe = mais alto (nunca acima de 120 m)', () => {
    const alto = recomendar({ ...base, detalhe: 'alto' }).params.altitudeM;
    const normal = recomendar(base).params.altitudeM;
    const rapido = recomendar({ ...base, detalhe: 'rapido' }).params.altitudeM;
    expect(alto).toBeLessThan(normal);
    expect(normal).toBeLessThan(rapido);
    expect(rapido).toBeLessThanOrEqual(MINI5PRO.maxAltitudeM);
  });

  it('obstáculo alto: sobe para passar com folga de 20 m acima dele', () => {
    const r = recomendar({ ...base, detalhe: 'alto', obstaculoM: 60 });
    expect(r.params.altitudeM).toBe(80);
    expect(r.motivos.some((m) => m.includes('60 m'))).toBe(true);
    expect(recomendar({ ...base, detalhe: 'alto', obstaculoM: 30 }).params.altitudeM).toBe(recomendar({ ...base, detalhe: 'alto' }).params.altitudeM);
  });

  it('nunca recomenda altura com menos de 20 m de folga sobre o obstáculo', () => {
    for (const obstaculoM of [0, 5, 12.5, 40, 70, 99, 100]) {
      for (const objetivo of ['planta', 'modelo3d', 'topografia'] as const) {
        for (const detalhe of ['alto', 'normal', 'rapido'] as const) {
          const r = recomendar({ ...base, objetivo, detalhe, obstaculoM });
          if (r.podeAplicar) expect(r.params.altitudeM).toBeGreaterThanOrEqual(obstaculoM + FOLGA_OBSTACULO_M);
        }
      }
    }
  });

  it('obstáculo sem folga possível abaixo de 120 m: NÃO oferece aplicar e avisa', () => {
    for (const obstaculoM of [101, 110, 150]) {
      const r = recomendar({ ...base, obstaculoM });
      expect(r.podeAplicar).toBe(false);
      expect(r.params.altitudeM).toBeLessThanOrEqual(120);
      expect(r.avisos.some((a) => a.includes('Não voe em grade'))).toBe(true);
    }
  });

  it('terreno inclinado/morro: mais sobreposição e aviso para decolar do ponto mais alto (a folga vale a partir dali)', () => {
    const plano = recomendar({ ...base, detalhe: 'alto' });
    const morro = recomendar({ ...base, detalhe: 'alto', terreno: 'morro' });
    expect(morro.params.frontOverlapPct).toBeGreaterThan(plano.params.frontOverlapPct);
    expect(morro.params.sideOverlapPct).toBeGreaterThan(plano.params.sideOverlapPct);
    expect(morro.avisos.some((a) => a.includes('MAIS ALTO'))).toBe(true);
  });

  it('área pequena (teto de altura): baixa a altura sem passar da folga; sem folga possível → não aplicar', () => {
    const r = recomendar(base, { maxAltitudeM: 60 });
    expect(r.params.altitudeM).toBe(60);
    expect(r.podeAplicar).toBe(true);
    const sem = recomendar({ ...base, obstaculoM: 50 }, { maxAltitudeM: 60 });
    expect(sem.podeAplicar).toBe(false);
    expect(sem.avisos.some((a) => a.includes('área desenhada é pequena'))).toBe(true);
  });

  it('velocidade mantém a sobreposição com fotos a cada 5 s e respeita o teto por objetivo', () => {
    for (const objetivo of ['planta', 'modelo3d', 'topografia'] as const) {
      for (const detalhe of ['alto', 'normal', 'rapido'] as const) {
        const r = recomendar({ ...base, objetivo, detalhe });
        const maxFoto = photoSpacingM(r.params.altitudeM, r.params.frontOverlapPct) / 5;
        expect(r.params.speedMs).toBeLessThanOrEqual(maxFoto + 1e-9);
        expect(r.params.speedMs).toBeLessThanOrEqual(MINI5PRO.missionMaxSpeedMs);
        expect(r.params.speedMs).toBeGreaterThan(0);
        expect(Math.round(r.params.speedMs * 10)).toBeCloseTo(r.params.speedMs * 10, 6);
        if (objetivo === 'modelo3d') expect(r.params.speedMs).toBeLessThanOrEqual(5);
      }
    }
  });

  it('altura sempre inteira, entre 30 e 120 m; obstáculo inválido (negativo/NaN) vale 0', () => {
    for (const obstaculoM of [-5, NaN, 0, 7.5]) {
      const r = recomendar({ ...base, detalhe: 'alto', obstaculoM });
      expect(Number.isInteger(r.params.altitudeM)).toBe(true);
      expect(r.params.altitudeM).toBeGreaterThanOrEqual(30);
      expect(r.params.altitudeM).toBeLessThanOrEqual(120);
    }
  });
});
