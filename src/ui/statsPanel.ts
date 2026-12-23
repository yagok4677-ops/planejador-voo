import { cameraIntervalS, photoSpeedLimitText } from '../mission/photoInterval';
import { t } from '../i18n/pt';
import { deriveView, type FlightLimits } from './derive';
import { groundSignature, groundStatus, type GroundCheck } from './groundCheck';
import { flightLimits, onFlightSettingsChange } from './settings';
import { fmtArea, fmtGsd, fmtInt, fmtLength, fmtMinutes, fmtMinutesNum } from './format';

import type { MissionStore } from './state';

export interface StatsPanelDeps {
  /** Limites de voo (bateria das Configurações); padrão = flightLimits(). */
  getLimits?: () => FlightLimits;
  /** Conferência de altura sobre o terreno publicada pela Prévia 3D. Ausente → "não conferida". */
  groundCheck?: GroundCheck;
}

/** Painel de números: GSD, área, comprimento, fotos, tempo, baterias e partes. */
export function renderStatsPanel(el: HTMLElement, store: MissionStore, deps: StatsPanelDeps = {}): void {
  el.classList.add('painel-numeros');
  const getLimits = deps.getLimits ?? flightLimits;
  const refresh = (): void => {
    el.textContent = '';
    const v = deriveView(store.get(), getLimits());
    if (!v.ok) {
      const err = document.createElement('p');
      err.className = 'erro';
      err.setAttribute('role', 'alert');
      err.textContent = v.error;
      el.append(err);
      return;
    }
    const s = v.stats;
    const ground = groundStatus(deps.groundCheck?.get() ?? null, groundSignature(v.parts, store.get().takeoff));
    const groundText =
      ground.kind === 'ok' ? t.terrenoOk : ground.kind === 'avisos' ? t.terrenoAvisos(ground.n) : t.terrenoNaoConferida;
    const groundClass = ground.kind === 'ok' ? 'ok' : ground.kind === 'avisos' ? 'perigo' : 'pendente';
    const dl = document.createElement('dl');
    const rows: [string, string, string][] = [
      ['gsd', t.statGsd, fmtGsd(s.gsdCm)],
      ...(s.areaM2 !== null ? ([['area', t.statArea, fmtArea(s.areaM2)]] as [string, string, string][]) : []),
      ['comprimento', t.statComprimento, fmtLength(s.lengthM)],
      ['fotos', t.statFotos, fmtInt(s.photos)],
      ['tempo', t.statTempo, fmtMinutes(s.minutes)],
      ['baterias', t.statBaterias, fmtInt(v.batteries)],
      ['terreno', t.statTerreno, groundText],
    ];
    for (const [key, label, value] of rows) {
      const div = document.createElement('div');
      const dt = document.createElement('dt');
      dt.textContent = label;
      const dd = document.createElement('dd');
      dd.dataset.stat = key;
      dd.textContent = value;
      if (key === 'terreno') {
        dd.classList.add('terreno', groundClass);
        if (ground.kind === 'avisos') dd.setAttribute('role', 'alert');
      }
      div.append(dt, dd);
      dl.append(div);
    }
    el.append(dl);

    const n = v.parts.length;
    if (n > 1) {
      const ol = document.createElement('ol');
      ol.className = 'partes';
      v.partMinutes.forEach((min, i) => {
        const li = document.createElement('li');
        li.textContent = t.parteXdeN(i + 1, n, fmtMinutesNum(min));
        ol.append(li);
      });
      el.append(ol);
    }
    if (v.takeoffFarM !== null) {
      const p = document.createElement('p');
      p.className = 'aviso-decolagem';
      p.setAttribute('role', 'alert');
      p.textContent = t.avisoDecolagemLonge(fmtLength(v.takeoffFarM));
      el.append(p);
    }
    // velocidade acima do limite das fotos por intervalo do DJI Fly: mesmo texto do bloqueio da exportação
    const params = store.get().params;
    const photoLimit = v.photoIntervalS !== null ? photoSpeedLimitText(v.photoIntervalS * params.speedMs, cameraIntervalS(params), params.speedMs) : null;
    if (photoLimit) {
      const p = document.createElement('p');
      p.className = 'aviso aviso-fotos';
      p.textContent = photoLimit;
      el.append(p);
    }
    for (const w of v.budgetWarnings) {
      const p = document.createElement('p');
      p.className = 'aviso-bateria';
      p.setAttribute('role', 'alert');
      p.textContent = t.avisoParteExcedeBateria(w.part + 1, w.minutes);
      el.append(p);
    }
  };
  refresh();
  store.onMissionChange(refresh);
  onFlightSettingsChange(refresh);
  deps.groundCheck?.onChange(refresh);
}
