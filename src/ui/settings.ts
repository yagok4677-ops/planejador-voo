import { MINI5PRO } from '../drone/mini5pro';
import { parseNumberPt, t } from '../i18n/pt';
import type { FlightLimits } from './derive';
import { fmtInput } from './format';

const KEY = 'mapboxToken';
const BATTERY_KEY = 'batteryMinutes';
export const BATTERY_MIN = 5;
export const BATTERY_MAX = 30;

export function getToken(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function setToken(token: string): void {
  localStorage.setItem(KEY, token);
}

export function isValidTokenFormat(token: string): boolean {
  return /^pk\.\S+$/.test(token);
}

const validBattery = (n: number): boolean => Number.isFinite(n) && n >= BATTERY_MIN && n <= BATTERY_MAX;

/** Tempo útil por bateria (min) guardado neste aparelho; ausente, corrompido ou fora de 5–30 → padrão (20). */
export function getBatteryMinutes(): number {
  try {
    const raw = localStorage.getItem(BATTERY_KEY);
    if (raw === null) return MINI5PRO.batteryMinutes;
    const n = Number(raw);
    return validBattery(n) ? n : MINI5PRO.batteryMinutes;
  } catch {
    return MINI5PRO.batteryMinutes;
  }
}

const listeners = new Set<() => void>();

/** Guarda o tempo útil por bateria. Fora de 5–30 ou não numérico → false e nada muda. */
export function setBatteryMinutes(n: number): boolean {
  if (!validBattery(n)) return false;
  localStorage.setItem(BATTERY_KEY, String(n));
  for (const cb of [...listeners]) cb();
  return true;
}

/** Avisa quando um ajuste de voo (tempo de bateria) muda. Devolve a função para cancelar. */
export function onFlightSettingsChange(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** Limites atuais para divisão e tempos: bateria das Configurações + limites do drone. */
export function flightLimits(): FlightLimits {
  return { batteryMinutes: getBatteryMinutes(), maxWaypoints: MINI5PRO.maxWaypoints, climbMs: MINI5PRO.climbMs };
}

export interface SettingsApi {
  showMessage(text: string, isError?: boolean): void;
}

export function renderSettings(el: HTMLElement, opts: { onSaved: (token: string) => void }): SettingsApi {
  el.textContent = '';
  const h = document.createElement('h2');
  h.textContent = t.tituloConfig;

  const msg = document.createElement('p');
  msg.className = 'msg';
  msg.setAttribute('role', 'alert');

  const label = document.createElement('label');
  label.textContent = t.rotuloToken;
  const input = document.createElement('input');
  input.type = 'text';
  input.autocomplete = 'off';
  input.autocapitalize = 'off';
  input.spellcheck = false;
  input.value = getToken() ?? '';
  label.append(input);

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'primary';
  btn.textContent = t.botaoSalvar;

  const api: SettingsApi = {
    showMessage(text, isError = true) {
      msg.textContent = text;
      msg.classList.toggle('error', isError);
    },
  };

  btn.addEventListener('click', () => {
    const token = input.value.trim();
    if (!isValidTokenFormat(token)) {
      api.showMessage(t.erroTokenFormato);
      return;
    }
    setToken(token);
    api.showMessage(t.tokenSalvo, false);
    opts.onSaved(token);
  });

  const guide = document.createElement('section');
  const gh = document.createElement('h3');
  gh.textContent = t.guiaTitulo;
  const ol = document.createElement('ol');
  for (const step of t.guiaPassos) {
    const li = document.createElement('li');
    li.textContent = step;
    ol.append(li);
  }
  guide.append(gh, ol);

  // tempo útil por bateria
  const battery = document.createElement('section');
  battery.className = 'config-bateria';
  const bLabel = document.createElement('label');
  bLabel.textContent = t.rotuloBateria;
  const bInput = document.createElement('input');
  bInput.type = 'text';
  bInput.inputMode = 'decimal';
  bInput.autocomplete = 'off';
  bInput.dataset.field = 'batteryMinutes';
  bInput.value = fmtInput(getBatteryMinutes());
  bLabel.append(bInput);
  const bHint = document.createElement('small');
  bHint.textContent = t.dicaBateria;
  const bBtn = document.createElement('button');
  bBtn.type = 'button';
  bBtn.className = 'secundario';
  bBtn.dataset.action = 'salvar-bateria';
  bBtn.textContent = t.botaoSalvar;
  const bMsg = document.createElement('p');
  bMsg.className = 'msg msg-bateria';
  bMsg.setAttribute('role', 'alert');
  bBtn.addEventListener('click', () => {
    const n = parseNumberPt(bInput.value);
    // inválido: o valor guardado não muda
    const ok = n !== null && setBatteryMinutes(n);
    bMsg.textContent = ok ? t.bateriaSalva : t.erroBateria;
    bMsg.classList.toggle('error', !ok);
  });
  battery.append(bLabel, bHint, bBtn, bMsg);

  el.append(h, msg, label, btn, battery, guide);
  return api;
}
