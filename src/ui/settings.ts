import { t } from '../i18n/pt';

const KEY = 'mapboxToken';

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

  el.append(h, msg, label, btn, guide);
  return api;
}
