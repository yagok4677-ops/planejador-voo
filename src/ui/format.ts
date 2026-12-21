const nf = (min: number, max: number, grouping = true): Intl.NumberFormat =>
  new Intl.NumberFormat('pt-BR', { minimumFractionDigits: min, maximumFractionDigits: max, useGrouping: grouping });

const F0 = nf(0, 0);
const F1 = nf(1, 1);
const F2 = nf(2, 2);
const FIN = nf(0, 6, false);
const DASH = '—';

const ok = (n: number | null | undefined): n is number => typeof n === 'number' && Number.isFinite(n);

/** "0,88 cm/px" */
export const fmtGsd = (cm: number): string => (ok(cm) ? `${F2.format(cm)} cm/px` : DASH);

/** ≥ 1 ha → "2,50 ha"; senão "8.500 m²". */
export function fmtArea(m2: number | null): string {
  if (!ok(m2)) return DASH;
  return Math.round(m2) >= 10_000 ? `${F2.format(m2 / 10_000)} ha` : `${F0.format(m2)} m²`;
}

/** ≥ 1000 m → "1,25 km"; senão "690 m". */
export function fmtLength(m: number): string {
  if (!ok(m)) return DASH;
  return Math.round(m) >= 1000 ? `${F2.format(m / 1000)} km` : `${F0.format(m)} m`;
}

/** "2,3" (sem unidade) */
export const fmtMinutesNum = (min: number): string => (ok(min) ? F1.format(min) : DASH);
/** "2,3 min" */
export const fmtMinutes = (min: number): string => (ok(min) ? `${F1.format(min)} min` : DASH);
/** "1.234" */
export const fmtInt = (n: number): string => (ok(n) ? F0.format(n) : DASH);
/** Valor para campo de texto: vírgula decimal, sem separador de milhar ("3,5", "1200"). */
export const fmtInput = (n: number): string => (ok(n) ? FIN.format(n).replace('\u2212', '-') : '');

const pad = (n: number): string => String(n).padStart(2, '0');
/** "21/12/2026 09:05" */
export const fmtDateTime = (d: Date): string =>
  `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** Relógio "1:23" (ou "1:02:05" a partir de 1 h). Inválido/negativo → "0:00". */
export function fmtClock(sec: number): string {
  const s = ok(sec) && sec > 0 ? Math.floor(sec) : 0;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = pad(s % 60);
  return h > 0 ? `${h}:${pad(m)}:${r}` : `${m}:${r}`;
}
