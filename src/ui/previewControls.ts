import { t } from '../i18n/pt';
import { createPlaybackClock, warningText, type PreviewWarning } from '../map/previewMath';
import type { FlightPath, LngLat } from '../mission/types';
import { deriveView, type FlightLimits } from './derive';
import { groundSignature, type GroundCheck } from './groundCheck';
import { flightLimits, onFlightSettingsChange } from './settings';
import { button, para } from './fields';
import { fmtClock } from './format';
import type { MissionStore } from './state';

/** O que a prévia precisa do mapa (implementado em src/map/preview3d.ts; aqui sem mapbox). */
export interface PreviewPlayback {
  speedMs: number;
  /** Velocidade vertical (m/s) do modelo de tempo (limites de voo); padrão MINI5PRO.climbMs. */
  climbMs?: number;
  timeSec(): number;
  isPlaying(): boolean;
}
export interface PreviewBackend {
  /**
   * Desenha (ou redesenha) a rota 3D. Não mexe no tempo. `onLateError`: chamada com o texto pt se a camada
   * falhar depois (estilo do mapa ainda carregando na hora do show).
   */
  show(
    parts: FlightPath[],
    takeoff: LngLat,
    playback: PreviewPlayback,
    onLateError?: (text: string) => void,
  ): { durationSec: number; warnings: PreviewWarning[]; terrainKey: string; error?: string };
  /** Assinatura atual das cotas do terreno (para saber se o relevo carregou/mudou). */
  terrainKey(parts: FlightPath[], takeoff: LngLat): string;
  hide(): void;
  /** Pede um quadro novo (posição do drone mudou com o relógio parado). */
  repaint(): void;
  /** true = de cima (pitch 0); false = 3D (pitch 60). A direção (bearing) é mantida. */
  setTopView(top: boolean): void;
  /** Mapa parado (relevo pode ter carregado). Devolve a função para cancelar. */
  onIdle(cb: () => void): () => void;
}

export interface PreviewControlsDeps {
  /** null enquanto o mapa não existe (sem token). */
  getBackend(): PreviewBackend | null;
  now?: () => number;
  debounceMs?: number;
  /** Limites de voo (bateria das Configurações); padrão = flightLimits(). */
  getLimits?: () => FlightLimits;
  /** Onde publicar os avisos de altura (painel de números mostra "conferida/não conferida"). */
  groundCheck?: GroundCheck;
}

const SPEEDS = [1, 2, 5, 10] as const;
const TICK_MS = 250;

/**
 * Botão "Prévia 3D" e, quando ligada: avisos de altura (lista role=status), Play/Pausa,
 * velocidades 1× 2× 5× 10×, "Ver de cima / Ver em 3D" e o tempo "1:23 / 4:10".
 */
export function renderPreviewControls(el: HTMLElement, store: MissionStore, deps: PreviewControlsDeps): void {
  const clock = createPlaybackClock(deps.now);
  const debounceMs = deps.debounceMs ?? 300;
  const getLimits = deps.getLimits ?? flightLimits;

  el.classList.add('previa');
  const toggle = button(t.botaoPrevia3d, () => setOn(!on), 'secundario previa-toggle');
  toggle.setAttribute('aria-pressed', 'false');

  const painel = document.createElement('div');
  painel.className = 'previa-painel';
  const erro = para('erro previa-erro');
  erro.setAttribute('role', 'alert');
  const avisosBox = document.createElement('div');
  avisosBox.className = 'previa-avisos';
  avisosBox.setAttribute('role', 'status');
  const avisos = document.createElement('ul');
  avisosBox.append(avisos);

  const controles = document.createElement('div');
  controles.className = 'previa-controles';
  const play = button(t.botaoPlay, () => togglePlay(), 'primary');
  play.dataset.acao = 'play';
  const speeds = document.createElement('div');
  speeds.className = 'previa-velocidades';
  speeds.setAttribute('role', 'group');
  speeds.setAttribute('aria-label', t.rotuloVelocidadePrevia);
  const speedBtns = SPEEDS.map((n) => {
    const b = button(t.velocidadeN(n), () => setSpeed(n), 'secundario');
    b.dataset.velocidade = String(n);
    speeds.append(b);
    return b;
  });
  const vista = button(t.verDeCima, () => setTopView(!topView), 'secundario');
  vista.dataset.acao = 'vista';
  const tempo = document.createElement('span');
  tempo.className = 'previa-tempo';
  tempo.setAttribute('aria-label', t.rotuloTempoPrevia);
  controles.append(play, speeds, vista, tempo);

  const nota = para('dica previa-nota', t.notaIdaVolta);
  painel.append(erro, avisosBox, nota, controles);
  el.append(toggle, painel);

  let on = false;
  let topView = false;
  let ticker: ReturnType<typeof setInterval> | null = null;
  let debounce: ReturnType<typeof setTimeout> | null = null;
  let offIdle: (() => void) | null = null;
  let terrainKey: string | null = null;
  /** Conta os desenhos: erro tardio de um desenho já substituído é ignorado. */
  let buildId = 0;

  const backend = (): PreviewBackend | null => (on ? deps.getBackend() : null);

  function refreshTime(): void {
    tempo.textContent = `${fmtClock(clock.timeSec())} / ${fmtClock(clock.duration())}`;
    play.textContent = clock.isPlaying() ? t.botaoPausa : t.botaoPlay;
  }
  function stopTicker(): void {
    if (ticker) clearInterval(ticker);
    ticker = null;
  }
  function startTicker(): void {
    stopTicker();
    ticker = setInterval(() => {
      if (!clock.isPlaying()) {
        stopTicker();
        backend()?.repaint(); // último quadro, com o drone no fim
      }
      refreshTime();
    }, TICK_MS);
  }

  function togglePlay(): void {
    if (clock.isPlaying()) {
      clock.pause();
      stopTicker();
    } else {
      clock.play();
      startTicker();
    }
    backend()?.repaint();
    refreshTime();
  }
  function setSpeed(n: number): void {
    clock.setSpeed(n);
    for (const b of speedBtns) b.setAttribute('aria-pressed', String(Number(b.dataset.velocidade) === n));
  }
  function setTopView(top: boolean): void {
    topView = top;
    vista.textContent = topView ? t.verEm3d : t.verDeCima;
    backend()?.setTopView(topView);
  }

  function resetClock(): void {
    clock.reset();
    stopTicker();
    refreshTime();
  }

  /** Sem desenho, os avisos não estão à vista: a conferência volta a "não conferida" (todos os caminhos de erro). */
  function showError(text: string): void {
    deps.groundCheck?.clear();
    erro.textContent = text;
    erro.hidden = false;
    controles.hidden = true;
    nota.hidden = true;
    avisos.textContent = '';
    terrainKey = null;
    clock.setDuration(0);
    resetClock();
  }

  /** Monta a prévia a partir da missão atual. `keepTime`: só redesenha (relevo carregou). */
  function rebuild(keepTime: boolean): void {
    const be = backend();
    if (!be) {
      showError(t.previaSemMapa);
      return;
    }
    const m = store.get();
    const limits = getLimits();
    const v = deriveView(m, limits);
    if (!v.ok) {
      be.hide();
      showError(v.error);
      return;
    }
    if (!m.takeoff) {
      be.hide();
      showError(t.previaSemDecolagem);
      return;
    }
    const id = ++buildId;
    const onLateError = (text: string): void => {
      if (id !== buildId || !on) return;
      be.hide();
      showError(text);
    };
    const r = be.show(v.parts, m.takeoff, { speedMs: m.params.speedMs, climbMs: limits.climbMs, timeSec: () => clock.timeSec(), isPlaying: () => clock.isPlaying() }, onLateError);
    if (r.error) {
      be.hide();
      showError(r.error);
      return;
    }
    terrainKey = r.terrainKey;
    deps.groundCheck?.publish(groundSignature(v.parts, m.takeoff), r.warnings.length);
    clock.setDuration(r.durationSec);
    if (!keepTime) resetClock();
    avisos.textContent = '';
    for (const w of r.warnings) {
      const li = document.createElement('li');
      li.textContent = warningText(w);
      avisos.append(li);
    }
    erro.hidden = true;
    erro.textContent = '';
    controles.hidden = false;
    nota.hidden = false;
    refreshTime();
    be.repaint();
  }

  function onIdle(): void {
    if (!on || debounce || terrainKey === null) return;
    const be = backend();
    const m = store.get();
    const v = deriveView(m, getLimits());
    if (!be || !v.ok || !m.takeoff) return;
    if (be.terrainKey(v.parts, m.takeoff) !== terrainKey) rebuild(true);
  }

  function setOn(v: boolean): void {
    on = v;
    toggle.setAttribute('aria-pressed', String(on));
    painel.hidden = !on;
    if (debounce) clearTimeout(debounce);
    debounce = null;
    if (on) {
      const be = deps.getBackend();
      offIdle = be ? be.onIdle(onIdle) : null;
      setTopView(false);
      rebuild(false);
    } else {
      buildId++;
      offIdle?.();
      offIdle = null;
      terrainKey = null;
      resetClock();
      const be = deps.getBackend();
      be?.hide();
      be?.setTopView(true);
    }
  }

  /** A rota (ou a divisão em partes) mudou: zera o tempo e reconstrói depois de `debounceMs`. */
  function scheduleRebuild(): void {
    if (!on) return;
    // a rota mudou: o drone não pode continuar voando a rota velha
    resetClock();
    backend()?.repaint();
    if (debounce) clearTimeout(debounce);
    debounce = setTimeout(() => {
      debounce = null;
      rebuild(false);
    }, debounceMs);
  }
  store.onMissionChange(scheduleRebuild);
  // tempo de bateria mudou em Configurações: a divisão em partes pode ter mudado
  onFlightSettingsChange(scheduleRebuild);

  setSpeed(1);
  painel.hidden = true;
  erro.hidden = true;
  refreshTime();
}
