import { gsdCmPerPx } from '../calc/photogrammetry';
import { MINI5PRO } from '../drone/mini5pro';
import { t } from '../i18n/pt';
import { PHOTO_INTERVAL_OPTIONS_S, cameraIntervalS, photoSpeedLimitText } from '../mission/photoInterval';
import type { Mission, MissionMode, MissionParams } from '../mission/types';
import { deriveView, type FlightLimits } from './derive';
import { fmtGsd, fmtInt, fmtMinutes } from './format';
import { groundSignature, groundStatus, type GroundCheck } from './groundCheck';
import { MODES, changeMode } from './modePanel';
import { flightLimits, onFlightSettingsChange } from './settings';
import type { MissionStore } from './state';

/**
 * Tela de voo no estilo do Map Pilot Pro: faixa escura no alto com os ajustes (ícone + valor; tocar abre só a régua
 * daquele ajuste, com − e +), botões dos lados e uma faixa embaixo com tempo, baterias, fotos, avisos, Salvar e
 * Compartilhar. Os limites de segurança continuam os mesmos (altura até 120 m na régua, velocidade até 10 m/s, aviso
 * das fotos); o resto (decolagem, lista de pontos, assistente, números completos) fica em "Ajustes".
 */
export interface FlightBarDeps {
  save?: (m: Mission) => Promise<void>;
  /** Compartilhar o arquivo do drone: leva à conferência de segurança (aba Exportar). */
  onShareKmz?: () => void;
  /** Compartilhar a missão (JSON) para abrir em outro aparelho. */
  shareMission?: (m: Mission) => Promise<void>;
  /** Abre o painel de ajustes completos (aba indicada). */
  openMore?: (tab: 'modo' | 'parametros' | 'numeros') => void;
  /** Monta os controles da Prévia 3D no lado direito. */
  mountPreview?: (el: HTMLElement) => void;
  groundCheck?: GroundCheck;
  getLimits?: () => FlightLimits;
  confirm?: (text: string) => boolean;
}

type Key = 'tipo' | 'altura' | 'camera' | 'rotacao' | 'sobreposicao' | 'velocidade' | 'fotos' | 'margem' | 'raio' | 'pontos';

const AREA: MissionMode[] = ['area', 'gradeDupla'];
const ALL: MissionMode[] = ['area', 'gradeDupla', 'orbita', 'waypoints'];

const SVG = (d: string, size = 18): string =>
  `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
/** Ícones de traço das ações (mesmo desenho e espessura dos ajustes, sem emoji). */
const UI = {
  salvar: SVG('<path d="M5 3h11l3 3v15H5z"/><path d="M8 3v5h7V3M8 21v-7h8v7"/>', 16),
  compartilhar: SVG('<path d="M12 15V3M8 7l4-4 4 4"/><path d="M5 12v8h14v-8"/>', 16),
  ajustes: SVG('<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>', 16),
  assistente: SVG('<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9V16h7v-2.1A6 6 0 0 0 12 3z"/>', 16),
  redesenhar: SVG('<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13 7l4 4"/>', 16),
  alerta: SVG('<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17v.5"/>', 14),
  ok: SVG('<circle cx="12" cy="12" r="8"/><path d="M8.5 12l2.5 2.5 4.5-5"/>', 14),
  menos: SVG('<path d="M6 12h12"/>', 18),
  mais: SVG('<path d="M12 6v12M6 12h12"/>', 18),
};
const ICONS: Record<Key, string> = {
  tipo: SVG('<path d="M5 20V5l4 3 4-3v15M13 5l4 3 2-1.5V20"/>'),
  altura: SVG('<path d="M12 3v18M8 7l4-4 4 4M8 17l4 4 4-4"/>'),
  camera: SVG('<rect x="3" y="7" width="18" height="12" rx="2"/><circle cx="12" cy="13" r="3.5"/><path d="M8 7l1.5-3h5L16 7"/>'),
  rotacao: SVG('<path d="M20 12a8 8 0 1 1-2.3-5.6M20 4v4h-4"/>'),
  sobreposicao: SVG('<rect x="3" y="3" width="12" height="12" rx="1"/><rect x="9" y="9" width="12" height="12" rx="1"/>'),
  velocidade: SVG('<path d="M4 18a8 8 0 1 1 16 0"/><path d="M12 18l4-6"/>'),
  fotos: SVG('<circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/>'),
  margem: SVG('<rect x="6" y="6" width="12" height="12"/><path d="M2 2h20v20H2z" stroke-dasharray="2 2"/>'),
  raio: SVG('<circle cx="12" cy="12" r="8"/><path d="M12 12h8"/>'),
  pontos: SVG('<circle cx="12" cy="4" r="1.6"/><circle cx="20" cy="12" r="1.6"/><circle cx="12" cy="20" r="1.6"/><circle cx="4" cy="12" r="1.6"/>'),
};

const nf = (max: number) => new Intl.NumberFormat('pt-BR', { maximumFractionDigits: max });
const n0 = nf(0);
const n1 = nf(1);
const deg = (v: number): string => `${n0.format(v)}°`;
const m = (v: number): string => `${n0.format(v)} m`;
const ms = (v: number): string => `${n1.format(v)} m/s`;

/** Uma régua numérica de um parâmetro. */
interface Slider {
  label?: string;
  min: number;
  max: number;
  step: number;
  get: (mi: Mission) => number | null;
  set: (store: MissionStore, v: number) => void;
}

const param = (key: Exclude<keyof MissionParams, 'photoIntervalS'>) => ({
  get: (mi: Mission) => mi.params[key],
  set: (store: MissionStore, v: number) => store.update((mi) => ({ ...mi, params: { ...mi.params, [key]: v } })),
});
const orbit = (key: 'radiusM' | 'points') => ({
  get: (mi: Mission) => mi.orbit?.[key] ?? null,
  set: (store: MissionStore, v: number) => store.update((mi) => (mi.orbit ? { ...mi, orbit: { ...mi.orbit, [key]: v } } : mi)),
});

interface Def {
  key: Key;
  label: string;
  modes: MissionMode[];
  value: (mi: Mission) => string;
  sliders?: Slider[];
  phrase?: (mi: Mission) => string;
}

const DEFS: Def[] = [
  { key: 'tipo', label: t.ajTipo, modes: ALL, value: (mi) => MODES.find((x) => x.mode === mi.mode)?.label ?? '' },
  {
    key: 'altura',
    label: t.ajAltura,
    modes: ALL,
    value: (mi) => m(mi.params.altitudeM),
    sliders: [{ min: 5, max: MINI5PRO.maxAltitudeM, step: 1, ...param('altitudeM') }],
    phrase: (mi) => {
      let gsd = '—';
      try {
        gsd = fmtGsd(gsdCmPerPx(mi.params.altitudeM));
      } catch {
        /* altura inválida: sem detalhe */
      }
      return t.ajFraseAltura(m(mi.params.altitudeM), gsd) + (mi.params.altitudeM > MINI5PRO.maxAltitudeM ? ` — ${t.avisoAcima120}` : '');
    },
  },
  {
    key: 'camera',
    label: t.ajCamera,
    modes: ALL,
    value: (mi) => deg(mi.params.gimbalPitchDeg),
    sliders: [{ min: -90, max: 0, step: 5, ...param('gimbalPitchDeg') }],
    phrase: (mi) => t.ajFraseCamera(deg(mi.params.gimbalPitchDeg)),
  },
  {
    key: 'rotacao',
    label: t.ajRotacao,
    modes: AREA,
    value: (mi) => deg(mi.params.angleDeg),
    sliders: [{ min: 0, max: 355, step: 5, ...param('angleDeg') }],
    phrase: (mi) => t.ajFraseRotacao(deg(mi.params.angleDeg)),
  },
  {
    key: 'sobreposicao',
    label: t.ajSobreposicao,
    modes: AREA,
    value: (mi) => `${n0.format(mi.params.frontOverlapPct)}/${n0.format(mi.params.sideOverlapPct)}`,
    sliders: [
      { label: t.ajFrontal, min: 50, max: 90, step: 1, ...param('frontOverlapPct') },
      { label: t.ajLateral, min: 50, max: 90, step: 1, ...param('sideOverlapPct') },
    ],
    phrase: () => t.ajFraseSobreposicao,
  },
  {
    key: 'velocidade',
    label: t.ajVelocidade,
    modes: ALL,
    value: (mi) => ms(mi.params.speedMs),
    sliders: [{ min: 0.5, max: MINI5PRO.missionMaxSpeedMs, step: 0.1, ...param('speedMs') }],
    phrase: (mi) => t.ajFraseVelocidade(ms(mi.params.speedMs)),
  },
  { key: 'fotos', label: t.ajFotos, modes: AREA, value: (mi) => `${cameraIntervalS(mi.params)} s`, phrase: () => t.ajFraseFotos },
  {
    key: 'margem',
    label: t.ajMargem,
    modes: AREA,
    value: (mi) => m(mi.params.marginM),
    sliders: [{ min: 0, max: 100, step: 1, ...param('marginM') }],
    phrase: (mi) => t.ajFraseMargem(m(mi.params.marginM)),
  },
  {
    key: 'raio',
    label: t.ajRaio,
    modes: ['orbita'],
    value: (mi) => (mi.orbit ? m(mi.orbit.radiusM) : '—'),
    sliders: [{ min: 5, max: 500, step: 1, ...orbit('radiusM') }],
    phrase: (mi) => (mi.orbit ? t.ajFraseRaio(m(mi.orbit.radiusM)) : t.ajSemCentro),
  },
  {
    key: 'pontos',
    label: t.ajPontos,
    modes: ['orbita'],
    value: (mi) => (mi.orbit ? n0.format(mi.orbit.points) : '—'),
    sliders: [{ min: 3, max: 72, step: 1, ...orbit('points') }],
    phrase: (mi) => (mi.orbit ? t.ajFrasePontos(n0.format(mi.orbit.points)) : t.ajSemCentro),
  },
];

/** Arredonda ao passo da régua e prende nos limites (evita 3,0000000004 m/s). */
export function snap(v: number, s: Pick<Slider, 'min' | 'max' | 'step'>): number {
  const r = Math.round((v - s.min) / s.step) * s.step + s.min;
  const decimals = (String(s.step).split('.')[1] ?? '').length;
  return Number(Math.min(s.max, Math.max(s.min, r)).toFixed(decimals));
}

function btn(text: string, onClick: () => void, cls = '', icon = ''): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  if (cls) b.className = cls;
  if (icon) {
    b.innerHTML = icon;
    const span = document.createElement('span');
    span.textContent = text;
    b.append(span);
  } else b.textContent = text;
  b.addEventListener('click', onClick);
  return b;
}

export function renderFlightBar(container: HTMLElement, store: MissionStore, deps: FlightBarDeps = {}): void {
  const getLimits = deps.getLimits ?? flightLimits;

  // ——— faixa de cima ———
  const top = document.createElement('div');
  top.className = 'barra-voo';
  const strip = document.createElement('div');
  strip.className = 'barra-ajustes';
  strip.setAttribute('role', 'toolbar');
  const editor = document.createElement('div');
  editor.className = 'ajuste-editor';
  editor.hidden = true;
  top.append(strip, editor);

  let openKey: Key | null = null;
  const buttons = new Map<Key, { b: HTMLButtonElement; val: HTMLElement }>();
  for (const d of DEFS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'ajuste';
    b.dataset.ajuste = d.key;
    b.setAttribute('aria-expanded', 'false');
    const ic = document.createElement('span');
    ic.className = 'ajuste-icone';
    ic.innerHTML = ICONS[d.key];
    const lab = document.createElement('span');
    lab.className = 'ajuste-nome';
    lab.textContent = d.label;
    const val = document.createElement('span');
    val.className = 'ajuste-valor';
    b.append(ic, lab, val);
    b.addEventListener('click', () => {
      openKey = openKey === d.key ? null : d.key;
      buildEditor();
      refresh();
    });
    strip.append(b);
    buttons.set(d.key, { b, val });
  }

  /** Atualizadores da régua aberta (rodam a cada mudança da missão). */
  let editorRefresh: (() => void)[] = [];

  function buildEditor(): void {
    editor.textContent = '';
    editorRefresh = [];
    const d = DEFS.find((x) => x.key === openKey);
    editor.hidden = !d;
    if (!d) return;
    const phrase = document.createElement('p');
    phrase.className = 'ajuste-frase';
    phrase.setAttribute('aria-live', 'polite');
    const warn = document.createElement('p');
    warn.className = 'ajuste-aviso';
    warn.setAttribute('role', 'alert');
    // leitura grande do valor, como num instrumento
    const leitura = document.createElement('p');
    leitura.className = 'ajuste-leitura';
    editor.append(leitura, phrase);
    editorRefresh.push(() => {
      leitura.textContent = d.value(store.get());
    });

    if (d.key === 'tipo') {
      const grid = document.createElement('div');
      grid.className = 'ajuste-opcoes';
      const opts = MODES.map(({ mode, label }) => {
        const o = btn(label, () => changeMode(store, mode));
        o.dataset.mode = mode;
        grid.append(o);
        return o;
      });
      editor.append(grid);
      editorRefresh.push(() => {
        for (const o of opts) o.setAttribute('aria-pressed', String(o.dataset.mode === store.get().mode));
      });
    } else if (d.key === 'fotos') {
      const grid = document.createElement('div');
      grid.className = 'ajuste-opcoes';
      const opts = PHOTO_INTERVAL_OPTIONS_S.map((s) => {
        const o = btn(t.opcaoIntervaloFotos(s), () => store.update((mi) => ({ ...mi, params: { ...mi.params, photoIntervalS: s } })));
        o.dataset.intervalo = String(s);
        grid.append(o);
        return o;
      });
      editor.append(grid);
      editorRefresh.push(() => {
        const cur = cameraIntervalS(store.get().params);
        for (const o of opts) o.setAttribute('aria-pressed', String(Number(o.dataset.intervalo) === cur));
      });
    }

    for (const s of d.sliders ?? []) {
      const row = document.createElement('div');
      row.className = 'ajuste-regua';
      if (s.label) {
        const l = document.createElement('span');
        l.className = 'ajuste-regua-nome';
        l.textContent = s.label;
        row.append(l);
      }
      const range = document.createElement('input');
      range.type = 'range';
      range.min = String(s.min);
      range.max = String(s.max);
      range.step = String(s.step);
      range.setAttribute('aria-label', s.label ?? d.label);
      const nudge = (dir: number): void => {
        const cur = s.get(store.get());
        if (cur === null) return;
        if ((dir > 0 && cur >= s.max) || (dir < 0 && cur <= s.min)) return; // nunca anda ao contrário do botão
        const next = cur + dir * s.step;
        // valor fora da régua (vindo dos campos completos): só se aproxima dela, sem pular
        if (next > s.max || next < s.min) s.set(store, Number(next.toFixed(6)));
        else s.set(store, snap(next, s));
      };
      const minus = btn('', () => nudge(-1), 'ajuste-menos');
      minus.innerHTML = UI.menos;
      minus.setAttribute('aria-label', t.ajMenos);
      const plus = btn('', () => nudge(1), 'ajuste-mais');
      plus.innerHTML = UI.mais;
      plus.setAttribute('aria-label', t.ajMais);
      range.addEventListener('input', () => s.set(store, snap(Number(range.value), s)));
      row.append(minus, range, plus);
      editor.append(row);
      editorRefresh.push(() => {
        const cur = s.get(store.get());
        const off = cur === null;
        range.disabled = minus.disabled = plus.disabled = off;
        if (!off && document.activeElement !== range) range.value = String(cur);
      });
    }
    editor.append(warn);

    editorRefresh.push(() => {
      const mi = store.get();
      phrase.textContent = d.phrase?.(mi) ?? '';
      // velocidade acima do que as fotos permitem: o mesmo texto do bloqueio da exportação
      let w: string | null = null;
      if (d.key === 'velocidade' || d.key === 'fotos' || d.key === 'altura' || d.key === 'sobreposicao') {
        const v = deriveView(mi, getLimits());
        if (v.ok && v.photoIntervalS !== null)
          w = photoSpeedLimitText(v.photoIntervalS * mi.params.speedMs, cameraIntervalS(mi.params), mi.params.speedMs);
      }
      warn.textContent = w ?? '';
      warn.hidden = !w;
    });
  }

  // ——— lados ———
  const left = document.createElement('div');
  left.className = 'lado lado-esquerdo';
  const assist = btn(t.barraAssistente, () => deps.openMore?.('parametros'), 'lado-botao', UI.assistente);
  assist.dataset.action = 'assistente';
  const ask = deps.confirm ?? ((text: string) => window.confirm(text));
  const redraw = btn(t.barraRedesenhar, () => {
    if (ask(t.barraConfirmaRedesenhar)) store.update((mi) => ({ ...mi, polygon: null }));
  }, 'lado-botao', UI.redesenhar);
  redraw.dataset.action = 'redesenhar-barra';
  left.append(assist, redraw);

  const right = document.createElement('div');
  right.className = 'lado lado-direito';
  if (deps.mountPreview) {
    const prev = document.createElement('div');
    deps.mountPreview(prev);
    right.append(prev);
  }

  // ——— faixa de baixo ———
  const bottom = document.createElement('div');
  bottom.className = 'barra-resumo';
  const info = document.createElement('div');
  info.className = 'resumo-info';
  info.setAttribute('aria-live', 'polite');
  const avisos = btn('', () => deps.openMore?.('numeros'), 'resumo-avisos');
  avisos.dataset.action = 'avisos';
  const actions = document.createElement('div');
  actions.className = 'resumo-acoes';
  const msg = document.createElement('span');
  msg.className = 'resumo-msg';
  msg.setAttribute('role', 'status');
  let msgTimer: ReturnType<typeof setTimeout> | null = null;
  const flash = (text: string, error = false): void => {
    msg.textContent = text;
    msg.classList.toggle('erro', error);
    if (msgTimer) clearTimeout(msgTimer);
    msgTimer = setTimeout(() => (msg.textContent = ''), 4000);
  };
  const save = btn(t.barraSalvar, () => {
    const fn = deps.save;
    if (!fn) return;
    fn(store.get()).then(
      () => flash(t.barraSalvo),
      () => flash(t.barraErroSalvar, true),
    );
  }, 'resumo-botao', UI.salvar);
  save.dataset.action = 'salvar-missao';

  const menu = document.createElement('div');
  menu.className = 'compartilhar-menu';
  menu.hidden = true;
  menu.setAttribute('role', 'menu');
  const item = (title: string, hint: string, action: string, fn: () => void): HTMLButtonElement => {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('role', 'menuitem');
    b.dataset.action = action;
    const strong = document.createElement('strong');
    strong.textContent = title;
    const small = document.createElement('small');
    small.textContent = hint;
    b.append(strong, small);
    b.addEventListener('click', () => {
      setMenu(false);
      fn();
    });
    return b;
  };
  menu.append(
    item(t.barraCompartilharKmz, t.barraCompartilharKmzDica, 'compartilhar-kmz', () => deps.onShareKmz?.()),
    item(t.barraCompartilharMissao, t.barraCompartilharMissaoDica, 'compartilhar-missao', () => {
      deps.shareMission?.(store.get()).catch(() => {
        /* o usuário fechou a janela de compartilhar */
      });
    }),
  );
  const setMenu = (open: boolean): void => {
    menu.hidden = !open;
    share.setAttribute('aria-expanded', String(open));
    // menu aberto: a faixa de baixo fica por cima de tudo (Prévia 3D, botões dos lados)
    bottom.classList.toggle('menu-aberto', open);
  };
  const share = btn(t.barraCompartilhar, () => setMenu(Boolean(menu.hidden)), 'resumo-botao principal', UI.compartilhar);
  // tocar fora do menu fecha
  document.addEventListener('pointerdown', (e) => {
    if (!menu.hidden && !actions.contains(e.target as Node)) setMenu(false);
  });
  share.dataset.action = 'compartilhar';
  share.setAttribute('aria-haspopup', 'menu');
  share.setAttribute('aria-expanded', 'false');
  const more = btn(t.barraMais, () => deps.openMore?.('parametros'), 'resumo-botao', UI.ajustes);
  more.dataset.action = 'mais';
  actions.append(save, share, more, menu);
  bottom.append(info, avisos, msg, actions);

  container.append(top, left, right, bottom);

  // ——— atualização ———
  function refresh(): void {
    const mi = store.get();
    for (const d of DEFS) {
      const x = buttons.get(d.key)!;
      x.b.hidden = !d.modes.includes(mi.mode);
      x.val.textContent = d.value(mi);
      x.b.setAttribute('aria-expanded', String(openKey === d.key));
    }
    // a régua aberta some se o ajuste não vale para o novo tipo
    const open = DEFS.find((x) => x.key === openKey);
    if (open && !open.modes.includes(mi.mode)) {
      openKey = null;
      buildEditor();
      buttons.get(open.key)!.b.setAttribute('aria-expanded', 'false');
    }
    for (const f of editorRefresh) f();
    redraw.hidden = !(AREA.includes(mi.mode) && mi.polygon);

    info.textContent = '';
    const v = deriveView(mi, getLimits());
    if (!v.ok) {
      const p = document.createElement('span');
      const hint =
        AREA.includes(mi.mode) && !mi.polygon
          ? t.dicaArea
          : mi.mode === 'orbita' && !mi.orbit
            ? t.dicaOrbitaSemCentro
            : mi.mode === 'waypoints' && mi.waypoints.length < 2
              ? t.dicaWaypoints
              : null;
      // falta desenhar: dica; geometria pronta mas rota inválida: o erro em vermelho
      p.className = hint ? 'resumo-dica' : 'resumo-erro';
      if (!hint) p.setAttribute('role', 'alert');
      p.textContent = hint ?? v.error;
      info.append(p);
      avisos.hidden = true;
      return;
    }
    const chips: [string, string][] = [
      ['tempo', fmtMinutes(v.stats.minutes)],
      ['baterias', t.barraBateriasN(fmtInt(v.batteries))],
      ['fotos', t.barraFotosN(fmtInt(v.stats.photos))],
      ['gsd', fmtGsd(v.stats.gsdCm)],
    ];
    for (const [k, text] of chips) {
      const c = document.createElement('span');
      c.className = 'resumo-chip';
      c.dataset.resumo = k;
      c.textContent = text;
      info.append(c);
    }
    // avisos: os mesmos dos Números (bateria, decolagem longe, fotos, altura sobre o chão, acima de 120 m)
    const ground = groundStatus(deps.groundCheck?.get() ?? null, groundSignature(v.parts, mi.takeoff));
    const photo = v.photoIntervalS !== null ? photoSpeedLimitText(v.photoIntervalS * mi.params.speedMs, cameraIntervalS(mi.params), mi.params.speedMs) : null;
    const highest = Math.max(mi.params.altitudeM, ...(mi.mode === 'orbita' && mi.orbit ? mi.orbit.extraRingAltitudesM : []));
    const n =
      v.budgetWarnings.length +
      (v.takeoffFarM !== null ? 1 : 0) +
      (photo ? 1 : 0) +
      (ground.kind === 'avisos' ? 1 : 0) +
      (highest > MINI5PRO.maxAltitudeM ? 1 : 0);
    avisos.hidden = false;
    // "sem avisos" só depois de conferir a altura sobre o chão (Prévia 3D)
    const pendente = n === 0 && ground.kind !== 'ok';
    avisos.innerHTML = n > 0 || pendente ? UI.alerta : UI.ok;
    const avText = document.createElement('span');
    avText.textContent = n > 0 ? t.barraAvisos(n) : pendente ? t.barraTerrenoPendente : t.barraSemAvisos;
    avisos.append(avText);
    avisos.classList.toggle('perigo', n > 0);
    avisos.classList.toggle('pendente', pendente);
  }
  refresh();
  store.onMissionChange(refresh);
  onFlightSettingsChange(refresh);
  deps.groundCheck?.onChange(refresh);
}
