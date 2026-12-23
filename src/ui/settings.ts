import { MINI5PRO } from '../drone/mini5pro';
import { parseNumberPt, t } from '../i18n/pt';
import type { FlightLimits } from './derive';
import { fmtInput } from './format';
import { getGoogleKey, isValidGoogleKeyFormat, setGoogleKey } from '../map/googleSatellite';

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

/** Guarda o token. Armazenamento cheio/bloqueado → false (nada muda). */
export function setToken(token: string): boolean {
  try {
    localStorage.setItem(KEY, token);
    return true;
  } catch {
    return false;
  }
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

/** Guarda o tempo útil por bateria: 'invalido' (fora de 5–30) ou 'erro' (armazenamento cheio/bloqueado) → nada muda. */
export function saveBatteryMinutes(n: number): 'ok' | 'invalido' | 'erro' {
  if (!validBattery(n)) return 'invalido';
  try {
    localStorage.setItem(BATTERY_KEY, String(n));
  } catch {
    return 'erro';
  }
  for (const cb of [...listeners]) cb();
  return 'ok';
}

/** Igual a saveBatteryMinutes, como booleano. */
export function setBatteryMinutes(n: number): boolean {
  return saveBatteryMinutes(n) === 'ok';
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

export function renderSettings(el: HTMLElement, opts: { onSaved: (token: string, changed: boolean) => void }): SettingsApi {
  el.textContent = '';
  const h = document.createElement('h2');
  h.textContent = t.tituloConfig;

  const msg = document.createElement('p');
  msg.className = 'msg';
  msg.setAttribute('role', 'alert');

  const textInput = (value: string, field: string): HTMLInputElement => {
    const i = document.createElement('input');
    i.type = 'text';
    i.autocomplete = 'off';
    i.autocapitalize = 'off';
    i.spellcheck = false;
    i.dataset.field = field;
    i.value = value;
    return i;
  };

  // token do Mapbox (primeiro campo)
  const label = document.createElement('label');
  label.textContent = t.rotuloToken;
  const input = textInput(getToken() ?? '', 'mapboxToken');
  label.append(input);

  // chave do Google (opcional)
  const gLabel = document.createElement('label');
  gLabel.textContent = t.rotuloGoogle;
  const gInput = textInput(getGoogleKey() ?? '', 'googleKey');
  gLabel.append(gInput);
  const gHint = document.createElement('small');
  gHint.textContent = t.dicaGoogle;

  // tempo útil por bateria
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

  // um botão só salva tudo
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'primary';
  btn.dataset.action = 'salvar';
  btn.textContent = t.botaoSalvar;

  const api: SettingsApi = {
    showMessage(text, isError = true) {
      msg.textContent = text;
      msg.classList.toggle('error', isError);
    },
  };

  btn.addEventListener('click', () => {
    const token = input.value.trim();
    const gKey = gInput.value.trim();
    const minutes = parseNumberPt(bInput.value);
    // confere tudo antes: com qualquer campo inválido, nada é salvo
    // campo do token vazio só vale se ainda não há token salvo (apagar o token não é permitido: o mapa depende dele)
    if ((token === '' && getToken()) || (token !== '' && !isValidTokenFormat(token))) return api.showMessage(t.erroTokenFormato);
    if (gKey !== '' && !isValidGoogleKeyFormat(gKey)) return api.showMessage(t.erroGoogleFormato);
    if (minutes === null || !validBattery(minutes)) return api.showMessage(t.erroBateria);

    const changed = (token !== '' && token !== (getToken() ?? '')) || gKey !== (getGoogleKey() ?? '');
    if (token !== '' && !setToken(token)) return api.showMessage(t.erroSalvarConfig);
    if (gKey !== (getGoogleKey() ?? '') && !setGoogleKey(gKey)) return api.showMessage(t.erroSalvarConfig);
    if (saveBatteryMinutes(minutes) !== 'ok') return api.showMessage(t.erroSalvarConfig);
    input.value = token;
    gInput.value = gKey;
    api.showMessage(t.configSalva, false);
    if (token !== '') opts.onSaved(token, changed);
  });

  const guideSection = (title: string, steps: readonly string[]): HTMLElement => {
    const sec = document.createElement('section');
    const gh = document.createElement('h3');
    gh.textContent = title;
    const ol = document.createElement('ol');
    for (const step of steps) {
      const li = document.createElement('li');
      li.textContent = step;
      ol.append(li);
    }
    sec.append(gh, ol);
    return sec;
  };
  const origin = typeof location !== 'undefined' ? location.origin : '';

  el.append(
    h,
    msg,
    label,
    gLabel,
    gHint,
    bLabel,
    bHint,
    btn,
    guideSection(t.guiaTitulo, t.guiaPassos),
    guideSection(t.guiaGoogleTitulo, t.guiaGooglePassos(origin)),
  );
  return api;
}
