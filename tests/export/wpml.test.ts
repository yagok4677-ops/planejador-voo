import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { compareToPreview, expectedFromPart } from '../../src/export/compare';
import * as K from '../../src/export/djiConstants';
import { parseKmz } from '../../src/export/parseKmz';
import { buildKmz, kmzFileName } from '../../src/export/wpml';
import { MINI5PRO } from '../../src/drone/mini5pro';
import { buildMission } from '../../src/mission/build';
import { splitPath } from '../../src/mission/split';
import type { FlightPath, Mission, MissionMode } from '../../src/mission/types';
import { missionOf } from './fixtures';

const OPTS = { missionName: 'Teste', createdAtMs: 1_700_000_000_000 };
const LIMITS = { maxWaypoints: MINI5PRO.maxWaypoints, missionMaxSpeedMs: MINI5PRO.missionMaxSpeedMs };

function partsOf(m: Mission, batteryMinutes = 20): FlightPath[] {
  const r = buildMission(m);
  if (!r.ok) throw new Error(r.error);
  return splitPath(r.path, m.params, { batteryMinutes, maxWaypoints: MINI5PRO.maxWaypoints, climbMs: MINI5PRO.climbMs }, m.takeoff);
}

async function kmzOf(m: Mission, part = 0): Promise<{ bytes: Uint8Array; part: FlightPath }> {
  const p = partsOf(m)[part];
  return { bytes: await buildKmz(p, m.takeoff!, m.params, LIMITS, OPTS), part: p };
}

async function files(bytes: Uint8Array): Promise<Record<string, string>> {
  const zip = await JSZip.loadAsync(bytes);
  const out: Record<string, string> = {};
  for (const name of Object.keys(zip.files)) if (!zip.files[name].dir) out[name] = await zip.files[name].async('string');
  return out;
}

async function rezip(f: Record<string, string>): Promise<Uint8Array> {
  const zip = new JSZip();
  for (const [k, v] of Object.entries(f)) zip.file(k, v);
  return zip.generateAsync({ type: 'uint8array' });
}

/** Troca só a N-ésima ocorrência (0-based) de `re` no texto. */
function replaceNth(s: string, re: RegExp, n: number, fn: (m: string, ...g: string[]) => string): string {
  let k = -1;
  return s.replace(new RegExp(re.source, 'g'), (m: string, ...g: string[]) => (++k === n ? fn(m, ...g) : m));
}

const MODES: MissionMode[] = ['area', 'gradeDupla', 'orbita', 'waypoints'];

describe('golden: buildKmz → parseKmz → compareToPreview = zero diferenças', () => {
  it.each(MODES)('%s', async (mode) => {
    const m = missionOf(mode);
    const parts = partsOf(m);
    for (const part of parts) {
      const bytes = await buildKmz(part, m.takeoff!, m.params, LIMITS, OPTS);
      const parsed = await parseKmz(bytes);
      expect(compareToPreview(parsed, expectedFromPart(part, m.params))).toEqual([]);
      expect(parsed.points).toHaveLength(part.points.length);
    }
  });

  it('missão dividida em várias partes (bateria curta): todas as partes batem', async () => {
    const m = missionOf('area', { polygon: missionOf('area').polygon!.map(([x, y]) => [x * 1, y * 1] as [number, number]) });
    const parts = partsOf(m, 5);
    expect(parts.length).toBeGreaterThan(1);
    for (const part of parts) {
      const parsed = await parseKmz(await buildKmz(part, m.takeoff!, m.params, LIMITS, OPTS));
      expect(compareToPreview(parsed, expectedFromPart(part, m.params))).toEqual([]);
    }
  });
});

describe('estrutura do KMZ', () => {
  it('só wpmz/template.kml e wpmz/waylines.wpml', async () => {
    const { bytes } = await kmzOf(missionOf('waypoints'));
    expect(Object.keys(await files(bytes)).sort()).toEqual(['wpmz/template.kml', 'wpmz/waylines.wpml']);
  });

  it('enums e configurações de djiConstants nos dois arquivos', async () => {
    const f = await files((await kmzOf(missionOf('area'))).bytes);
    for (const xml of Object.values(f)) {
      expect(xml).toContain(`xmlns:wpml="${K.WPML_NAMESPACE}"`);
      expect(xml).toContain(`<wpml:droneEnumValue>${K.DRONE_ENUM_VALUE}</wpml:droneEnumValue>`);
      expect(xml).toContain(`<wpml:droneSubEnumValue>${K.DRONE_SUB_ENUM_VALUE}</wpml:droneSubEnumValue>`);
      expect(xml).toContain(`<wpml:flyToWaylineMode>${K.FLY_TO_WAYLINE_MODE}</wpml:flyToWaylineMode>`);
      expect(xml).toContain(`<wpml:finishAction>${K.FINISH_ACTION}</wpml:finishAction>`);
      expect(xml).toContain(`<wpml:exitOnRCLost>${K.EXIT_ON_RC_LOST}</wpml:exitOnRCLost>`);
      expect(xml).toContain(`<wpml:executeRCLostAction>${K.EXECUTE_RC_LOST_ACTION}</wpml:executeRCLostAction>`);
      expect(xml).not.toContain('payloadInfo');
    }
    expect(f['wpmz/waylines.wpml']).toContain(`<wpml:executeHeightMode>relativeToStartPoint</wpml:executeHeightMode>`);
    expect(f['wpmz/template.kml']).toContain(`<wpml:heightMode>relativeToStartPoint</wpml:heightMode>`);
    expect(f['wpmz/template.kml']).toContain('<wpml:templateType>waypoint</wpml:templateType>');
  });

  it('nº de <Placemark> = nº de pontos (nos dois arquivos); velocidade de trânsito = da missão', async () => {
    const m = missionOf('orbita');
    const { bytes, part } = await kmzOf(m);
    const f = await files(bytes);
    for (const xml of Object.values(f)) expect(xml.match(/<Placemark>/g)).toHaveLength(part.points.length);
    expect(f['wpmz/waylines.wpml']).toContain(`<wpml:globalTransitionalSpeed>${Math.min(m.params.speedMs, 5)}</wpml:globalTransitionalSpeed>`);
    const parsed = await parseKmz(bytes);
    expect(parsed.globals.globalTransitionalSpeed).toBe(Math.min(m.params.speedMs, 5));
    expect(parsed.points.every((p) => p.speedMs === m.params.speedMs)).toBe(true);
  });

  it('ações: foto→takePhoto, inclinarCamera→gimbalRotate, esperar→hover, girar→rotateYaw, gravação', async () => {
    const f = await files((await kmzOf(missionOf('waypoints'))).bytes);
    const w = f['wpmz/waylines.wpml'];
    for (const fn of ['takePhoto', 'gimbalRotate', 'hover', 'rotateYaw', 'startRecord', 'stopRecord']) {
      expect(w).toContain(`<wpml:actionActuatorFunc>${fn}</wpml:actionActuatorFunc>`);
    }
    expect(w).toContain('<wpml:hoverTime>3</wpml:hoverTime>');
    expect(w).toContain('<wpml:aircraftHeading>-90</wpml:aircraftHeading>'); // 270° → −90°
    expect(w).toContain(`<wpml:waypointTurnMode>${K.WAYPOINT_TURN_MODE}</wpml:waypointTurnMode>`);
    expect(w).toContain('<wpml:useStraightLine>1</wpml:useStraightLine>');
  });

  it('área: sem gatilho de foto por distância no arquivo (DJI Fly não aceita, ver djiConstants)', async () => {
    const f = await files((await kmzOf(missionOf('area'))).bytes);
    expect(f['wpmz/waylines.wpml']).not.toContain('multipleDistance');
    expect(f['wpmz/waylines.wpml']).not.toContain('takePhoto');
  });

  it('órbita: heading fixo (smoothTransition) mirando o centro, em −180..180', async () => {
    const m = missionOf('orbita');
    const { bytes, part } = await kmzOf(m);
    const parsed = await parseKmz(bytes);
    part.points.forEach((pt, i) => {
      const h = parsed.points[i].headingDeg!;
      expect(h).toBeGreaterThanOrEqual(-180);
      expect(h).toBeLessThanOrEqual(180);
      expect(Math.abs(((h - pt.headingDeg! + 540) % 360) - 180)).toBeLessThan(0.01);
    });
  });

  it('nome do arquivo: código do DJI Fly ou missao-parte-N', () => {
    expect(kmzFileName('ABC-123', 1)).toBe('ABC-123.kmz');
    expect(kmzFileName(' ABC-123.kmz ', 2)).toBe('ABC-123.kmz');
    expect(kmzFileName(null, 1)).toBe('missao-parte-1.kmz');
    expect(kmzFileName('', 3)).toBe('missao-parte-3.kmz');
    expect(kmzFileName('../x/y', 2)).toBe('missao-parte-2.kmz'); // código inválido: nome padrão
  });
});

describe('buildKmz recusa o que não pode voar', () => {
  it('velocidade acima de 10 m/s', async () => {
    const m = missionOf('waypoints');
    const part = partsOf(m)[0];
    await expect(buildKmz(part, m.takeoff!, { ...m.params, speedMs: 12 }, LIMITS, OPTS)).rejects.toThrow();
    await expect(buildKmz(part, m.takeoff!, { ...m.params, speedMs: Number.NaN }, LIMITS, OPTS)).rejects.toThrow();
  });
  it('mais pontos que o limite', async () => {
    const m = missionOf('waypoints');
    const part = partsOf(m)[0];
    await expect(buildKmz(part, m.takeoff!, m.params, { ...LIMITS, maxWaypoints: 3 }, OPTS)).rejects.toThrow();
  });
  it('parte vazia ou altura inválida', async () => {
    const m = missionOf('waypoints');
    const part = partsOf(m)[0];
    await expect(buildKmz({ points: [], photoIntervalM: null }, m.takeoff!, m.params, LIMITS, OPTS)).rejects.toThrow();
    const bad = { ...part, points: part.points.map((p, i) => (i === 1 ? { ...p, altitudeM: Number.NaN } : p)) };
    await expect(buildKmz(bad, m.takeoff!, m.params, LIMITS, OPTS)).rejects.toThrow();
  });
});

describe('mutação: o arquivo adulterado gera diferença', () => {
  async function diffs(mutate: (f: Record<string, string>) => void, mode: MissionMode = 'waypoints'): Promise<string[]> {
    const m = missionOf(mode);
    const { bytes, part } = await kmzOf(m);
    const f = await files(bytes);
    mutate(f);
    const parsed = await parseKmz(await rezip(f));
    return compareToPreview(parsed, expectedFromPart(part, m.params));
  }
  const WL = 'wpmz/waylines.wpml';
  const TK = 'wpmz/template.kml';

  it('altura de um ponto +0,2 m no waylines.wpml', async () => {
    const d = await diffs((f) => {
      f[WL] = replaceNth(f[WL], /<wpml:executeHeight>([\d.]+)<\/wpml:executeHeight>/, 2, (_m, v) => `<wpml:executeHeight>${(Number(v) + 0.2).toFixed(3)}</wpml:executeHeight>`);
    });
    expect(d.some((s) => s.includes('ponto 3') && s.includes('altura'))).toBe(true);
  });
  it('altura +0,2 m só no template.kml (os dois arquivos precisam bater)', async () => {
    const d = await diffs((f) => {
      f[TK] = replaceNth(f[TK], /<wpml:executeHeight>([\d.]+)<\/wpml:executeHeight>/, 0, (_m, v) => `<wpml:executeHeight>${(Number(v) + 0.2).toFixed(3)}</wpml:executeHeight>`);
    });
    expect(d.length).toBeGreaterThan(0);
  });
  it('altura +0,05 m (dentro da tolerância de 0,1 m) não acusa', async () => {
    const d = await diffs((f) => {
      f[WL] = replaceNth(f[WL], /<wpml:executeHeight>([\d.]+)<\/wpml:executeHeight>/, 2, (_m, v) => `<wpml:executeHeight>${(Number(v) + 0.05).toFixed(3)}</wpml:executeHeight>`);
      f[TK] = replaceNth(f[TK], /<wpml:executeHeight>([\d.]+)<\/wpml:executeHeight>/, 2, (_m, v) => `<wpml:executeHeight>${(Number(v) + 0.05).toFixed(3)}</wpml:executeHeight>`);
    });
    expect(d).toEqual([]);
  });
  it('posição deslocada ~1 m', async () => {
    const d = await diffs((f) => {
      f[WL] = replaceNth(f[WL], /<coordinates>\s*([-\d.]+),([-\d.]+)\s*<\/coordinates>/, 1, (_m, lng, lat) => `<coordinates>${lng},${(Number(lat) + 0.00001).toFixed(8)}</coordinates>`);
    });
    expect(d.some((s) => s.includes('ponto 2') && s.includes('posição'))).toBe(true);
  });
  it('velocidade de um ponto', async () => {
    const d = await diffs((f) => {
      f[WL] = replaceNth(f[WL], /<wpml:waypointSpeed>[\d.]+<\/wpml:waypointSpeed>/, 0, () => '<wpml:waypointSpeed>9.9</wpml:waypointSpeed>');
    });
    expect(d.some((s) => s.includes('velocidade'))).toBe(true);
  });
  it('velocidade de trânsito diferente de min(velocidade, 5)', async () => {
    const d = await diffs((f) => {
      f[WL] = f[WL].replace(/<wpml:globalTransitionalSpeed>[\d.]+</, '<wpml:globalTransitionalSpeed>4.5<');
    });
    expect(d.some((s) => s.includes('trânsito'))).toBe(true);
  });
  it('velocidade de trânsito acima de 10 m/s', async () => {
    const d = await diffs((f) => {
      f[WL] = f[WL].replace(/<wpml:globalTransitionalSpeed>[\d.]+</, '<wpml:globalTransitionalSpeed>15<');
    });
    expect(d.some((s) => s.includes('trânsito'))).toBe(true);
  });
  it('ação removida (falta) e ação a mais', async () => {
    const d1 = await diffs((f) => {
      f[WL] = f[WL].replace('<wpml:actionActuatorFunc>hover</wpml:actionActuatorFunc>', '<wpml:actionActuatorFunc>takePhoto</wpml:actionActuatorFunc>');
    });
    expect(d1.some((s) => s.includes('ação'))).toBe(true);
    const d2 = await diffs((f) => {
      f[WL] = f[WL].replace(/<wpml:actionGroup>[\s\S]*?<\/wpml:actionGroup>/, '');
    });
    expect(d2.some((s) => s.includes('ponto 1') && s.includes('ação'))).toBe(true);
  });
  it('ponto removido (contagem)', async () => {
    const d = await diffs((f) => {
      f[WL] = f[WL].replace(/<Placemark>[\s\S]*?<\/Placemark>\s*(?=<\/Folder>)/, '');
    });
    expect(d.some((s) => s.includes('pontos'))).toBe(true);
  });
  it('finishAction / modo de altura / enum trocados', async () => {
    const d = await diffs((f) => {
      f[WL] = f[WL].replace('<wpml:finishAction>goHome<', '<wpml:finishAction>noAction<')
        .replace('relativeToStartPoint', 'WGS84')
        .replace(`<wpml:droneEnumValue>${K.DRONE_ENUM_VALUE}<`, '<wpml:droneEnumValue>67<');
    });
    expect(d.length).toBeGreaterThanOrEqual(3);
  });
  it('inclinação da câmera do ponto', async () => {
    const d = await diffs((f) => {
      f[WL] = replaceNth(f[WL], /<wpml:waypointGimbalPitchAngle>[-\d.]+</, 1, () => '<wpml:waypointGimbalPitchAngle>-10<');
    });
    expect(d.some((s) => s.includes('câmera'))).toBe(true);
  });
  it('heading da órbita', async () => {
    const d = await diffs((f) => {
      f[WL] = replaceNth(f[WL], /<wpml:waypointHeadingAngle>[-\d.]+</, 3, () => '<wpml:waypointHeadingAngle>12<');
    }, 'orbita');
    expect(d.some((s) => s.includes('direção'))).toBe(true);
  });
});

describe('parseKmz', () => {
  it('arquivo que não é zip → erro em português', async () => {
    await expect(parseKmz(new Uint8Array([1, 2, 3]))).rejects.toThrow(/KMZ/);
  });
  it('zip sem waylines.wpml → erro', async () => {
    await expect(parseKmz(await rezip({ 'wpmz/template.kml': '<kml/>' }))).rejects.toThrow(/waylines/);
  });
  it('aceita o namespace dji.com (doc oficial)', async () => {
    const m = missionOf('waypoints');
    const { bytes } = await kmzOf(m);
    const f = await files(bytes);
    for (const k of Object.keys(f)) f[k] = f[k].split(K.WPML_NAMESPACE).join('http://www.dji.com/wpmz/1.0.2');
    const parsed = await parseKmz(await rezip(f));
    expect(parsed.namespace).toBe('http://www.dji.com/wpmz/1.0.2');
    expect(parsed.points.length).toBe(4);
  });
  it('namespace desconhecido → erro', async () => {
    const { bytes } = await kmzOf(missionOf('waypoints'));
    const f = await files(bytes);
    for (const k of Object.keys(f)) f[k] = f[k].split(K.WPML_NAMESPACE).join('http://exemplo/x');
    await expect(parseKmz(await rezip(f))).rejects.toThrow();
  });
  it('lê ações com valores', async () => {
    const parsed = await parseKmz((await kmzOf(missionOf('waypoints'))).bytes);
    expect(parsed.points[0].actions).toEqual([
      { type: 'inclinarCamera', value: -45 },
      { type: 'inclinarCamera', value: -45 },
      { type: 'foto' },
    ]);
    expect(parsed.points[1].actions).toEqual([
      { type: 'esperar', value: 3 },
      { type: 'girar', value: -90 },
    ]);
  });
});

describe('XML literal (sem o leitor do app)', () => {
  it('missão de 2 pontos: coordenadas, altura, modo de altura e velocidades exatamente como esperado', async () => {
    const part: FlightPath = {
      photoIntervalM: null,
      points: [
        { pos: [-44.123456789, -2.5], altitudeM: 48.25, headingDeg: null, gimbalPitchDeg: -90, actions: [] },
        { pos: [-44.1, -2.49], altitudeM: 60, headingDeg: null, gimbalPitchDeg: -90, actions: [{ type: 'foto' }] },
      ],
    };
    const params = { ...missionOf('waypoints').params, speedMs: 7.5 };
    const f = await files(await buildKmz(part, [-44.12, -2.5], params, LIMITS, OPTS));
    const w = f['wpmz/waylines.wpml'];
    const coords = [...w.matchAll(/<coordinates>\s*([^<]*?)\s*<\/coordinates>/g)].map((x) => x[1]);
    expect(coords).toEqual(['-44.12345679,-2.50000000', '-44.10000000,-2.49000000']);
    expect([...w.matchAll(/<wpml:executeHeight>([^<]*)</g)].map((x) => x[1])).toEqual(['48.25', '60']);
    expect([...w.matchAll(/<wpml:waypointSpeed>([^<]*)</g)].map((x) => x[1])).toEqual(['7.5', '7.5']);
    expect(w).toContain('<wpml:executeHeightMode>relativeToStartPoint</wpml:executeHeightMode>');
    expect(w).toContain('<wpml:autoFlightSpeed>7.5</wpml:autoFlightSpeed>');
    expect(w).toContain('<wpml:globalTransitionalSpeed>5</wpml:globalTransitionalSpeed>');
    expect(w).toContain('<wpml:index>0</wpml:index>');
    expect(w).toContain('<wpml:index>1</wpml:index>');
    expect(w.match(/<wpml:actionActuatorFunc>takePhoto<\/wpml:actionActuatorFunc>/g)).toHaveLength(1);
    expect(f['wpmz/template.kml']).toContain('<wpml:heightMode>relativeToStartPoint</wpml:heightMode>');
  });
});
