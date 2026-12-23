import { MINI5PRO } from '../drone/mini5pro';
import { parseNumberPt, t } from '../i18n/pt';
import { PHOTO_INTERVAL_OPTIONS_S, cameraIntervalS, isPhotoIntervalOption } from '../mission/photoInterval';
import type { Mission, MissionMode, MissionParams } from '../mission/types';
import { button, createField, numField, para, type Field } from './fields';
import { fmtInput } from './format';
import type { MissionStore } from './state';

type GeoLike = Pick<Geolocation, 'getCurrentPosition'>;

export interface ParamsPanelDeps {
  /** Injetável nos testes; padrão = navigator.geolocation. null = indisponível. */
  geolocation?: GeoLike | null;
}

const AREA: MissionMode[] = ['area', 'gradeDupla'];
const ALL: MissionMode[] = ['area', 'gradeDupla', 'orbita', 'waypoints'];
const ALT_MIN = 5;
const ALT_MAX = 500;

/** "60; 80,5" → [60, 80.5]; vazio → []; qualquer item inválido → null. */
export function parseAltitudeList(text: string): number[] | null {
  const items = text.split(';').map((s) => s.trim()).filter((s) => s !== '');
  const out: number[] = [];
  for (const s of items) {
    const n = parseNumberPt(s);
    if (n === null || n < ALT_MIN || n > ALT_MAX) return null;
    out.push(n);
  }
  return out;
}

export function renderParamsPanel(el: HTMLElement, store: MissionStore, deps: ParamsPanelDeps = {}): void {
  el.textContent = '';
  el.classList.add('painel-parametros');
  const geo: GeoLike | null =
    deps.geolocation !== undefined ? deps.geolocation : typeof navigator !== 'undefined' && 'geolocation' in navigator ? navigator.geolocation : null;

  const hint = para('dica');
  const redraw = button(t.botaoRedesenharArea, () => store.update((m) => ({ ...m, polygon: null })), 'secundario');
  redraw.dataset.action = 'redesenhar';

  const rows: { field: Field; modes: MissionMode[] }[] = [];
  const param = (key: Exclude<keyof MissionParams, 'photoIntervalS'>, label: string, min: number, max: number, modes: MissionMode[]): Field => {
    const field = numField({
      name: key,
      label,
      min,
      max,
      read: () => store.get().params[key],
      write: (v) => store.update((m) => ({ ...m, params: { ...m.params, [key]: v } })),
    });
    rows.push({ field, modes });
    return field;
  };
  const orbitField = (field: Field): Field => {
    rows.push({ field, modes: ['orbita'] });
    return field;
  };
  const setOrbit = (patch: Partial<NonNullable<Mission['orbit']>>): void =>
    store.update((m) => (m.orbit ? { ...m, orbit: { ...m.orbit, ...patch } } : m));

  const alt = param('altitudeM', t.campoAltura, ALT_MIN, ALT_MAX, ALL);
  const altHint = document.createElement('small');
  altHint.textContent = t.dicaAlturaWaypoints;
  alt.label.insertBefore(altHint, alt.input.nextSibling);
  const warn120 = para('aviso', t.avisoAcima120);
  warn120.setAttribute('role', 'alert');

  param('frontOverlapPct', t.campoSobreposicaoFrontal, 0, 95, AREA);
  param('sideOverlapPct', t.campoSobreposicaoLateral, 0, 95, AREA);
  param('angleDeg', t.campoAngulo, 0, 359, AREA);
  param('gimbalPitchDeg', t.campoCamera, -90, 0, ALL);
  param('speedMs', t.campoVelocidade, 0.5, MINI5PRO.missionMaxSpeedMs, ALL);
  param('marginM', t.campoMargem, 0, 200, AREA);

  // Área/Grade dupla: intervalo da foto por intervalo no DJI Fly (o KMZ não dispara fotos por distância)
  const photoLabel = document.createElement('label');
  photoLabel.className = 'campo';
  const photoSpan = document.createElement('span');
  photoSpan.textContent = t.campoIntervaloFotos;
  const photoSelect = document.createElement('select');
  photoSelect.name = 'photoIntervalS';
  photoSelect.dataset.field = 'photoIntervalS';
  for (const s of PHOTO_INTERVAL_OPTIONS_S) {
    const o = document.createElement('option');
    o.value = String(s);
    o.textContent = t.opcaoIntervaloFotos(s);
    photoSelect.append(o);
  }
  photoSelect.addEventListener('change', () => {
    const v = Number(photoSelect.value);
    if (isPhotoIntervalOption(v)) store.update((m) => ({ ...m, params: { ...m.params, photoIntervalS: v } }));
  });
  const photoHint = document.createElement('small');
  photoHint.textContent = t.dicaIntervaloFotos;
  photoLabel.append(photoSpan, photoSelect, photoHint);
  orbitField(numField({ name: 'radiusM', label: t.campoRaio, min: 5, max: 2000, read: () => store.get().orbit?.radiusM ?? null, write: (v) => setOrbit({ radiusM: v }) }));
  orbitField(numField({ name: 'points', label: t.campoPontosAnel, min: 3, max: 360, integer: true, read: () => store.get().orbit?.points ?? null, write: (v) => setOrbit({ points: v }) }));
  orbitField(
    createField<number[]>({
      name: 'extraRingAltitudesM',
      label: t.campoAneisExtras,
      parse: parseAltitudeList,
      format: (list) => list.map(fmtInput).join('; '),
      read: () => store.get().orbit?.extraRingAltitudesM ?? null,
      write: (v) => setOrbit({ extraRingAltitudesM: v }),
      invalidText: t.avisoValorInvalido(fmtInput(ALT_MIN), fmtInput(ALT_MAX)),
    }),
  );

  // decolagem
  const takeoffBox = document.createElement('div');
  takeoffBox.className = 'decolagem';
  const takeoffStatus = para('dica');
  const gpsMsg = para('msg');
  gpsMsg.setAttribute('role', 'status');
  const gpsBtn = button(t.botaoUsarGps, () => {
    if (!geo) {
      gpsMsg.textContent = t.erroGps;
      gpsMsg.classList.add('error');
      return;
    }
    gpsMsg.textContent = t.gpsBuscando;
    gpsMsg.classList.remove('error');
    geo.getCurrentPosition(
      (pos) => {
        const { longitude, latitude } = pos.coords;
        if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) {
          gpsMsg.textContent = t.erroGps;
          gpsMsg.classList.add('error');
          return;
        }
        store.update((m) => ({ ...m, takeoff: [longitude, latitude], takeoffAuto: false }));
        gpsMsg.textContent = t.gpsOk;
      },
      () => {
        gpsMsg.textContent = t.erroGps;
        gpsMsg.classList.add('error');
      },
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 },
    );
  }, 'secundario');
  // volta para a decolagem automática (segue o 1º ponto da geometria)
  const autoBtn = button(t.botaoDecolagemAutomatica, () => {
    gpsMsg.textContent = '';
    gpsMsg.classList.remove('error');
    store.update((m) => ({ ...m, takeoffAuto: true }));
  }, 'secundario');
  autoBtn.dataset.action = 'decolagem-automatica';
  takeoffBox.append(takeoffStatus, gpsBtn, autoBtn, gpsMsg);

  el.append(hint, redraw, ...rows.map((r) => r.field.label), photoLabel, takeoffBox);
  // o aviso de 120 m fica logo abaixo do campo Altura
  alt.label.after(warn120);

  const refresh = (m: Mission): void => {
    for (const { field, modes } of rows) {
      field.label.hidden = !modes.includes(m.mode);
      field.refresh();
    }
    const orbitOff = m.mode === 'orbita' && !m.orbit;
    for (const { field, modes } of rows) if (modes.length === 1 && modes[0] === 'orbita') field.input.disabled = orbitOff;
    altHint.hidden = m.mode !== 'waypoints';
    photoLabel.hidden = !AREA.includes(m.mode);
    photoSelect.value = String(cameraIntervalS(m.params));
    const highest = Math.max(m.params.altitudeM, ...(m.mode === 'orbita' && m.orbit ? m.orbit.extraRingAltitudesM : []));
    warn120.hidden = !(highest > MINI5PRO.maxAltitudeM);
    hint.textContent = AREA.includes(m.mode) ? t.dicaArea : m.mode === 'waypoints' ? t.dicaWaypoints : orbitOff ? t.dicaOrbitaSemCentro : '';
    hint.hidden = hint.textContent === '';
    redraw.hidden = !(AREA.includes(m.mode) && m.polygon);
    const auto = m.takeoffAuto === true;
    takeoffStatus.textContent = !m.takeoff ? t.decolagemNaoDefinida : auto ? t.decolagemAutomatica : t.decolagemDefinida;
    autoBtn.hidden = auto || !m.takeoff;
  };
  refresh(store.get());
  store.onMissionChange(refresh);
}
