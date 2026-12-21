import { parseNumberPt, t } from '../i18n/pt';
import { fmtInput } from './format';

export interface FieldOpts<T> {
  name: string;
  label: string;
  /** Lê o texto digitado; null = inválido (o valor guardado não muda). */
  parse: (text: string) => T | null;
  format: (v: T) => string;
  read: () => T | null;
  write: (v: T) => void;
  hint?: string;
  /** Texto mostrado sob o campo enquanto o valor digitado for inválido. */
  invalidText?: string;
}

export interface Field {
  label: HTMLLabelElement;
  input: HTMLInputElement;
  /** Copia o valor guardado para o campo (se o usuário não estiver digitando nele). */
  refresh(): void;
}


export function createField<T>(o: FieldOpts<T>): Field {
  const label = document.createElement('label');
  label.className = 'campo';
  const span = document.createElement('span');
  span.textContent = o.label;
  const input = document.createElement('input');
  input.type = 'text';
  input.inputMode = 'decimal';
  input.autocomplete = 'off';
  input.dataset.field = o.name;
  label.append(span, input);
  if (o.hint) {
    const small = document.createElement('small');
    small.textContent = o.hint;
    label.append(small);
  }
  const err = document.createElement('small');
  err.className = 'erro-campo';
  err.hidden = true;
  err.textContent = o.invalidText ?? '';
  label.append(err);

  const setInvalid = (bad: boolean): void => {
    input.classList.toggle('invalido', bad);
    if (bad) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
    err.hidden = !bad || !o.invalidText;
  };

  const show = (): void => {
    const v = o.read();
    input.value = v === null ? '' : o.format(v);
    setInvalid(false);
  };

  // Enquanto digita: só valida (nada vai para o estado, então o salvamento automático nunca vê
  // valores intermediários como "6" a caminho de "60").
  input.addEventListener('input', () => setInvalid(o.parse(input.value) === null));
  // Ao confirmar (sair do campo ou Enter): grava se válido; se inválido, mantém o valor guardado e o campo marcado.
  input.addEventListener('change', () => {
    const v = o.parse(input.value);
    setInvalid(v === null);
    if (v !== null) o.write(v);
  });

  return {
    label,
    input,
    refresh() {
      if (document.activeElement !== input) show();
    },
  };
}

/** Número pt-BR dentro de [min, max] (e inteiro, se pedido). */
export function rangeParser(min: number, max: number, integer = false): (text: string) => number | null {
  return (text) => {
    const n = parseNumberPt(text);
    if (n === null || n < min || n > max) return null;
    if (integer && !Number.isInteger(n)) return null;
    return n;
  };
}

/** Campo numérico simples. */
export function numField(o: Omit<FieldOpts<number>, 'parse' | 'format'> & { min: number; max: number; integer?: boolean }): Field {
  return createField<number>({
    invalidText: t.avisoValorInvalido(fmtInput(o.min), fmtInput(o.max)),
    ...o,
    parse: rangeParser(o.min, o.max, o.integer),
    format: fmtInput,
  });
}

export function button(text: string, onClick: () => void, cls = ''): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = text;
  if (cls) b.className = cls;
  b.addEventListener('click', onClick);
  return b;
}

export function para(cls: string, text = ''): HTMLParagraphElement {
  const p = document.createElement('p');
  p.className = cls;
  p.textContent = text;
  return p;
}
