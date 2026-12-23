import { parseNumberPt, t } from '../i18n/pt';
import { buildMission } from '../mission/build';
import { ALTURA_MINIMA_RECOMENDADA_M, recomendar, type Detalhe, type Objetivo, type Recomendacao, type Situacao, type Terreno } from '../mission/recommend';
import type { MissionStore } from './state';

const fmt1 = (n: number): string => new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(n);

/**
 * Assistente de levantamento (aba Parâmetros): pergunta a situação do lote, mostra a recomendação com os motivos
 * e, só quando o usuário toca em Aplicar, troca o modo e os parâmetros da missão.
 */
export function renderRecommendPanel(el: HTMLElement, store: MissionStore): void {
  el.className = 'assistente';
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'secundario';
  toggle.dataset.action = 'abrir-assistente';
  toggle.textContent = t.recTitulo;
  toggle.setAttribute('aria-expanded', 'false');

  const body = document.createElement('div');
  body.hidden = true;
  toggle.addEventListener('click', () => {
    body.hidden = !body.hidden;
    toggle.setAttribute('aria-expanded', String(!body.hidden));
  });

  const intro = document.createElement('p');
  intro.textContent = t.recIntro;

  const sit: Omit<Situacao, 'obstaculoM'> = { objetivo: 'planta', terreno: 'plano', detalhe: 'normal' };

  function group<K extends keyof typeof sit>(key: K, title: string, options: Record<string, string>): HTMLElement {
    const box = document.createElement('fieldset');
    box.className = 'assistente-grupo';
    box.dataset.grupo = key;
    const legend = document.createElement('legend');
    legend.textContent = title;
    box.append(legend);
    const buttons: HTMLButtonElement[] = [];
    const paint = () => buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.valor === sit[key])));
    for (const [value, label] of Object.entries(options)) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'secundario';
      b.dataset.valor = value;
      b.textContent = label;
      b.addEventListener('click', () => {
        sit[key] = value as (typeof sit)[K];
        paint();
        clearResult();
      });
      buttons.push(b);
      box.append(b);
    }
    paint();
    return box;
  }

  const obstLabel = document.createElement('label');
  obstLabel.className = 'campo';
  const obstSpan = document.createElement('span');
  obstSpan.textContent = t.recObstaculo;
  const obstInput = document.createElement('input');
  obstInput.type = 'text';
  obstInput.inputMode = 'decimal';
  obstInput.autocomplete = 'off';
  obstInput.dataset.field = 'obstaculoM';
  obstInput.value = ''; // obrigatório: o piloto precisa pensar no obstáculo mais alto
  obstInput.addEventListener('input', () => clearResult());
  obstLabel.append(obstSpan, obstInput);

  const ver = document.createElement('button');
  ver.type = 'button';
  ver.className = 'primary';
  ver.dataset.action = 'ver-recomendacao';
  ver.textContent = t.recVer;

  const msg = document.createElement('p');
  msg.className = 'msg';
  msg.setAttribute('role', 'status');

  const result = document.createElement('div');
  result.className = 'assistente-resultado';
  result.hidden = true;

  const aplicar = document.createElement('button');
  aplicar.type = 'button';
  aplicar.className = 'primary';
  aplicar.dataset.action = 'aplicar-recomendacao';
  aplicar.textContent = t.recAplicar;
  aplicar.hidden = true;

  let rec: Recomendacao | null = null;

  /**
   * Com área já desenhada: a rota exige área maior que uma foto. Se a altura recomendada não couber, baixa a altura
   * (sem passar da folga segura) até a rota montar; não cabendo, a recomendação sai sem Aplicar.
   */
  function fitToArea(s: Situacao): Recomendacao {
    const first = recomendar(s);
    const m = store.get();
    if (!m.polygon || !first.podeAplicar) return first;
    const fits = (r: Recomendacao): boolean => {
      const b = buildMission({ ...m, mode: r.mode, params: { ...m.params, ...r.params } });
      return b.ok || b.error !== t.erroPoligonoPequeno; // outros erros (ex.: área cruzada) aparecem no painel normal
    };
    if (fits(first)) return first;
    for (let cap = first.params.altitudeM - 1; cap >= ALTURA_MINIMA_RECOMENDADA_M; cap--) {
      const r = recomendar(s, { maxAltitudeM: cap });
      if (!r.podeAplicar) return r;
      if (fits(r)) return r;
    }
    return recomendar(s, { maxAltitudeM: ALTURA_MINIMA_RECOMENDADA_M - 1 });
  }

  function clearResult(): void {
    rec = null;
    result.hidden = true;
    result.textContent = '';
    aplicar.hidden = true;
    msg.textContent = '';
    msg.classList.remove('error');
  }

  ver.addEventListener('click', () => {
    clearResult();
    const obst = parseNumberPt(obstInput.value);
    if (obstInput.value.trim() === '' || obst === null || obst < 0) {
      msg.textContent = t.recErroObstaculo;
      msg.classList.add('error');
      return;
    }
    rec = fitToArea({ ...sit, obstaculoM: obst });
    const p = rec.params;
    const resumo = document.createElement('p');
    resumo.className = 'assistente-resumo';
    resumo.textContent = t.recResumo(
      rec.mode === 'gradeDupla' ? t.recModoGradeDupla : t.recModoArea,
      p.altitudeM,
      fmt1(rec.gsdCm),
      p.frontOverlapPct,
      p.sideOverlapPct,
      p.gimbalPitchDeg,
      fmt1(p.speedMs),
    );
    const motivos = document.createElement('ul');
    for (const m of rec.motivos) {
      const li = document.createElement('li');
      li.textContent = m;
      motivos.append(li);
    }
    // sem folga segura: só os avisos (nada de altura para o piloto copiar à mão)
    if (rec.podeAplicar) result.append(resumo, motivos);
    if (rec.avisos.length > 0) {
      const avisos = document.createElement('ul');
      avisos.className = 'assistente-avisos';
      for (const a of rec.avisos) {
        const li = document.createElement('li');
        li.textContent = a;
        avisos.append(li);
      }
      result.append(avisos);
    }
    result.hidden = false;
    aplicar.hidden = !rec.podeAplicar;
  });

  aplicar.addEventListener('click', () => {
    if (!rec) return;
    const r = rec;
    if (!r.podeAplicar) return;
    store.update((m) => ({ ...m, mode: r.mode, params: { ...m.params, ...r.params } }));
    clearResult();
    msg.textContent = store.get().polygon ? t.recAplicado : t.recAplicadoDesenhe;
  });

  body.append(
    intro,
    group('objetivo', t.recObjetivo, t.recObjetivos as Record<Objetivo, string>),
    group('terreno', t.recTerreno, t.recTerrenos as Record<Terreno, string>),
    obstLabel,
    group('detalhe', t.recDetalhe, t.recDetalhes as Record<Detalhe, string>),
    ver,
    result,
    aplicar,
    msg,
  );
  el.append(toggle, body);
  // missão mudou (intervalo, área, outra missão aberta): a recomendação antiga não vale mais
  store.onMissionChange(() => clearResult());
}
