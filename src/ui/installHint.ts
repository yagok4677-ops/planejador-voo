import { t } from '../i18n/pt';

const FLAG = 'dicaInstalarVista';

export interface InstallEnv {
  userAgent?: string;
  /** navigator.standalone (Safari iOS). */
  standalone?: boolean;
  /** matchMedia('(display-mode: standalone)').matches */
  displayModeStandalone?: boolean;
}

function readEnv(env: InstallEnv): Required<InstallEnv> {
  return {
    userAgent: env.userAgent ?? navigator.userAgent,
    standalone: env.standalone ?? (navigator as { standalone?: boolean }).standalone === true,
    displayModeStandalone:
      env.displayModeStandalone ??
      (typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches),
  };
}

/** Só no Safari do iPhone/iPad (não Chrome/Firefox/Edge iOS), fora do modo app, e uma vez só. */
export function shouldShowInstallHint(env: InstallEnv = {}): boolean {
  const e = readEnv(env);
  if (e.standalone || e.displayModeStandalone) return false;
  if (!/iPhone|iPad|iPod/.test(e.userAgent)) return false;
  if (/CriOS|FxiOS|EdgiOS|OPiOS/.test(e.userAgent)) return false;
  try {
    if (localStorage.getItem(FLAG)) return false;
  } catch {
    /* sem localStorage: mostra mesmo assim */
  }
  return true;
}

export function renderInstallHint(host: HTMLElement, env: InstallEnv = {}): HTMLElement | null {
  if (!shouldShowInstallHint(env)) return null;
  const box = document.createElement('div');
  box.className = 'dica-instalar';
  box.dataset.installHint = '';
  const text = document.createElement('span');
  text.textContent = t.dicaInstalar;
  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = t.fechar;
  close.setAttribute('aria-label', t.fechar);
  close.addEventListener('click', () => {
    try {
      localStorage.setItem(FLAG, '1');
    } catch {
      /* ignora */
    }
    box.remove();
  });
  box.append(text, close);
  host.append(box);
  return box;
}
